import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite } from './policy.js'

export const CURRENCY_NAME = 'Inoran Marks'
export const CURRENCY_SINGULAR = 'Inoran Mark'
export const CURRENCY_CODE = 'IM'
export const CURRENCY_SYMBOL = 'ᵻᴍ' // U+1D7B U+1D0D
export const MILLI_PER_MARK = 1000n
export const FOUNDING_SUPPLY_MILLI = 1000000000000n

const integerFormatter = new Intl.NumberFormat('en-US')

export function toBigInt(value) {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') return BigInt(Math.trunc(value))
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim())
  return 0n
}

export function formatMarks(milliInput, { withCode = true, style = 'symbol', signed = false } = {}) {
  const value = toBigInt(milliInput)
  const negative = value < 0n
  const abs = negative ? -value : value
  const whole = abs / MILLI_PER_MARK
  const frac = (abs % MILLI_PER_MARK).toString().padStart(3, '0')
  const sign = negative ? '−' : (signed && value > 0n ? '+' : '')
  const number = `${integerFormatter.format(whole)}.${frac}`
  if (!withCode || style === 'plain') return `${sign}${number}`
  if (style === 'code') return `${sign}${number} ${CURRENCY_CODE}`
  return `${sign}${CURRENCY_SYMBOL}\u00A0${number}`
}

export function formatMarksCode(milliInput, opts = {}) {
  return formatMarks(milliInput, { ...opts, style: 'code' })
}

export function formatMarksRange(loMilli, hiMilli, { signed = false, style = 'symbol' } = {}) {
  const lo = toBigInt(loMilli)
  const hi = toBigInt(hiMilli)
  if (hi <= lo) return formatMarks(lo, { signed, style })
  const loPlain = formatMarks(lo, { withCode: false })
  const hiPlain = formatMarks(hi, { withCode: false })
  const prefix = signed && lo > 0n ? '+' : ''
  if (style === 'code') return `${prefix}${loPlain}–${hiPlain} ${CURRENCY_CODE}`
  return `${prefix}${CURRENCY_SYMBOL}\u00A0${loPlain}–${hiPlain}`
}

export function formatMarksInput(milliInput) {
  const value = toBigInt(milliInput)
  const abs = value < 0n ? -value : value
  const whole = abs / MILLI_PER_MARK
  const frac = (abs % MILLI_PER_MARK).toString().padStart(3, '0')
  return `${whole}.${frac}`
}

export function parseMarksInput(raw, { allowZero = false, maxMilli = FOUNDING_SUPPLY_MILLI, field = 'amount' } = {}) {
  const cleaned = inputText(raw)
    .replace(/,/g, '')
    .replace(/^(?:ᵻᴍ|im)\s*/i, '')
    .replace(/\s+(?:ᵻᴍ|im|marks?)$/i, '')
    .trim()
  if (!cleaned || !/^\d+(?:\.\d{1,3})?$/.test(cleaned)) {
    throw fail(400, 'Enter an amount in Inoran Marks with up to 3 decimal places (e.g. 1.250).', field)
  }
  const [wholePart, fracPart = ''] = cleaned.split('.')
  const milli = BigInt(wholePart) * MILLI_PER_MARK + BigInt(fracPart.padEnd(3, '0'))
  if (!allowZero && milli <= 0n) {
    throw fail(400, 'Enter an amount greater than 0.000 IM.', field)
  }
  if (milli > maxMilli) {
    throw fail(400, `Amount exceeds the maximum allowed (${formatMarksCode(maxMilli)}).`, field)
  }
  return milli
}

export async function ensureMemberBankAccount(client, accountId) {
  await client.query(`INSERT INTO iveki.bank_accounts (kind, owner_account_id, balance_milli)
    VALUES ('member', $1, 0)
    ON CONFLICT (owner_account_id) DO NOTHING`, [accountId])
  const { rows: [account] } = await client.query(`SELECT id, kind, owner_account_id, balance_milli, civic_payouts_paused, created_at
    FROM iveki.bank_accounts WHERE owner_account_id = $1`, [accountId])
  return account
}

async function getSystemBankAccount(client, systemCode) {
  const { rows: [account] } = await client.query(`SELECT id, kind, system_code, balance_milli
    FROM iveki.bank_accounts WHERE system_code = $1`, [systemCode])
  if (!account) throw new Error(`Missing system bank account: ${systemCode}`)
  return account
}

export async function postDoubleEntry(client, {
  kind,
  memo = '',
  actorId = null,
  referenceType = null,
  referenceId = null,
  metadata = {},
  legs,
}) {
  if (!Array.isArray(legs) || legs.length < 2) {
    throw new Error('Double-entry transaction requires at least two legs.')
  }
  const normalized = legs.map(leg => ({
    bankAccountId: leg.bankAccountId,
    amountMilli: toBigInt(leg.amountMilli),
  }))
  if (normalized.some(leg => !leg.bankAccountId || leg.amountMilli === 0n)) {
    throw new Error('Every ledger leg requires a bank account and non-zero amount.')
  }
  const net = normalized.reduce((acc, leg) => acc + leg.amountMilli, 0n)
  if (net !== 0n) {
    throw new Error(`Unbalanced ledger transaction (net=${net.toString()}).`)
  }

  // Lock all involved accounts in deterministic ID order to eliminate deadlocks.
  const uniqueIds = [...new Set(normalized.map(leg => leg.bankAccountId))].sort()
  const { rows: lockedRows } = await client.query(`SELECT id, kind, system_code, balance_milli
    FROM iveki.bank_accounts
    WHERE id = ANY($1::uuid[])
    ORDER BY id ASC
    FOR UPDATE`, [uniqueIds])
  if (lockedRows.length !== uniqueIds.length) {
    throw fail(404, 'One or more ledger accounts could not be found.')
  }
  const byId = new Map(lockedRows.map(row => [row.id, { ...row, balance: toBigInt(row.balance_milli) }]))

  const deltas = new Map()
  for (const leg of normalized) {
    deltas.set(leg.bankAccountId, (deltas.get(leg.bankAccountId) ?? 0n) + leg.amountMilli)
  }
  for (const [id, delta] of deltas.entries()) {
    const acct = byId.get(id)
    const nextBalance = acct.balance + delta
    if (acct.system_code !== 'mint' && nextBalance < 0n) {
      throw fail(400, acct.system_code === 'treasury'
        ? 'The National Treasury does not have enough reserves for this disbursement.'
        : 'Insufficient Inoran Marks balance.', 'amount')
    }
  }

  const cleanMemo = inputText(memo).slice(0, 280)
  const { rows: [tx] } = await client.query(`INSERT INTO iveki.bank_transactions
      (kind, memo, actor_account_id, reference_type, reference_id, metadata)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id, created_at`,
  [kind, cleanMemo, actorId, referenceType, referenceId, JSON.stringify(metadata ?? {})])

  const finalBalances = new Map()
  for (const leg of normalized) {
    const acct = byId.get(leg.bankAccountId)
    acct.balance += leg.amountMilli
    finalBalances.set(acct.id, acct.balance)
    await client.query(`INSERT INTO iveki.bank_entries
        (transaction_id, bank_account_id, amount_milli, balance_after_milli, created_at)
      VALUES ($1, $2, $3, $4, $5)`,
    [tx.id, acct.id, leg.amountMilli.toString(), acct.balance.toString(), tx.created_at])
  }
  for (const [id, balance] of finalBalances.entries()) {
    await client.query('UPDATE iveki.bank_accounts SET balance_milli = $2 WHERE id = $1', [id, balance.toString()])
  }

  return { transactionId: tx.id, createdAt: tx.created_at, balances: finalBalances }
}

export async function payCivicWork(client, { accountId, contributionId, mode, points, memo = '', metadata = {} }) {
  const workType = mode === 'infobox' || mode === 'trivia' || mode === 'invite_signup' || mode === 'invite_activation' || mode === 'flag_review'
    || mode === 'rabbit_fact' || mode === 'rabbit_source_own' || mode === 'rabbit_source_other'
    || mode === 'portal_create' || mode === 'blog_post' || mode === 'notebook_item'
    ? mode
    : mode === 'intro'
      ? (Number(points) >= 10 ? 'intro_long' : 'intro')
      : mode === 'section'
        ? (Number(points) >= 20 ? 'section_200' : Number(points) >= 10 ? 'section_100' : 'section')
        : null
  if (!workType) return { paidMilli: 0n, flagged: false }

  const { rows: [rate] } = await client.query(`SELECT work_type, label, amount_milli, enabled
    FROM iveki.civic_work_rates WHERE work_type = $1`, [workType])
  const amountMilli = rate?.enabled ? toBigInt(rate.amount_milli) : 0n
  if (amountMilli <= 0n) return { paidMilli: 0n, flagged: false }

  const memberBank = await ensureMemberBankAccount(client, accountId)
  if (memberBank.civic_payouts_paused) {
    return { paidMilli: 0n, paused: true, flagged: false }
  }
  const treasury = await getSystemBankAccount(client, 'treasury')
  if (toBigInt(treasury.balance_milli) < amountMilli) {
    return { paidMilli: 0n, treasuryEmpty: true, flagged: false }
  }

  await postDoubleEntry(client, {
    kind: 'civic_work',
    memo: memo || rate.label,
    actorId: accountId,
    referenceType: mode === 'portal_create' ? 'portal' : mode === 'blog_post' ? 'blog_post' : mode === 'notebook_item' ? 'notebook_item' : mode === 'rabbit_fact' ? 'rabbit_fact' : mode.startsWith('rabbit_source') ? 'rabbit_source' : mode === 'trivia' ? 'trivia_question' : (mode === 'invite_activation' || mode === 'invite_signup') ? 'invitation' : mode === 'flag_review' ? 'flag_review' : 'wiki_contribution',
    referenceId: contributionId,
    metadata: { ...metadata, workType, mode },
    legs: [
      { bankAccountId: treasury.id, amountMilli: -amountMilli },
      { bankAccountId: memberBank.id, amountMilli },
    ],
  })

  // Evaluate velocity/daily thresholds for human review without blocking honest work.
  let flagged = false
  const { rows: [policy] } = await client.query('SELECT hourly_flag_milli, daily_flag_milli FROM iveki.economy_policy WHERE id = true')
  if (policy) {
    const hourlyLimit = toBigInt(policy.hourly_flag_milli)
    const dailyLimit = toBigInt(policy.daily_flag_milli)
    if (hourlyLimit > 0n || dailyLimit > 0n) {
      const { rows: [totals] } = await client.query(`SELECT
          COALESCE(sum(e.amount_milli) FILTER (WHERE e.created_at >= now() - interval '1 hour'), 0) AS hourly_milli,
          COALESCE(sum(e.amount_milli) FILTER (WHERE e.created_at >= now() - interval '24 hours'), 0) AS daily_milli
        FROM iveki.bank_entries e
        JOIN iveki.bank_transactions t ON t.id = e.transaction_id
        WHERE e.bank_account_id = $1 AND t.kind = 'civic_work' AND e.amount_milli > 0`, [memberBank.id])
      const hourlyEarned = toBigInt(totals?.hourly_milli)
      const dailyEarned = toBigInt(totals?.daily_milli)
      let reason = ''
      let windowAmount = 0n
      if (hourlyLimit > 0n && hourlyEarned >= hourlyLimit) {
        reason = `Earned ${formatMarksCode(hourlyEarned)} from civic work in the past hour (threshold: ${formatMarksCode(hourlyLimit)}).`
        windowAmount = hourlyEarned
      } else if (dailyLimit > 0n && dailyEarned >= dailyLimit) {
        reason = `Earned ${formatMarksCode(dailyEarned)} from civic work in the past 24 hours (threshold: ${formatMarksCode(dailyLimit)}).`
        windowAmount = dailyEarned
      }
      if (reason) {
        flagged = true
        await client.query(`INSERT INTO iveki.economy_review_flags (account_id, reason, window_amount_milli, status)
          VALUES ($1, $2, $3, 'open')
          ON CONFLICT (account_id) WHERE status = 'open'
          DO UPDATE SET reason = excluded.reason, window_amount_milli = excluded.window_amount_milli`,
        [accountId, reason, windowAmount.toString()])
      }
    }
  }

  return { paidMilli: amountMilli, flagged }
}

export function transferMarks(db, actor, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const rawRecipient = inputText(input.recipient).replace(/^(?:@|u\/)/i, '').trim()
    if (!rawRecipient) throw fail(400, 'Enter the recipient’s username.', 'recipient')
    const { rows: [recipient] } = await client.query(`SELECT a.id, p.display_name, u.username
      FROM iveki.usernames u
      JOIN iveki.accounts a ON a.id = u.account_id
      JOIN iveki.profiles p ON p.account_id = a.id
      WHERE u.is_current AND lower(u.username) = lower($1)`, [rawRecipient])
    if (!recipient) throw fail(404, `No member found with username @${rawRecipient}.`, 'recipient')
    if (recipient.id === actor.id) throw fail(400, 'You cannot transfer Inoran Marks to yourself.', 'recipient')

    const amountMilli = parseMarksInput(input.amount, { field: 'amount' })
    const memo = inputText(input.memo)
    if (memo.length > 280) throw fail(400, 'Keep the memo to 280 characters or fewer.', 'memo')

    const senderBank = await ensureMemberBankAccount(client, actor.id)
    const recipientBank = await ensureMemberBankAccount(client, recipient.id)

    const posted = await postDoubleEntry(client, {
      kind: 'transfer',
      memo: memo || `Transfer to @${recipient.username}`,
      actorId: actor.id,
      metadata: {
        fromAccountId: actor.id,
        toAccountId: recipient.id,
        toUsername: recipient.username,
      },
      legs: [
        { bankAccountId: senderBank.id, amountMilli: -amountMilli },
        { bankAccountId: recipientBank.id, amountMilli },
      ],
    })

    return {
      transactionId: posted.transactionId,
      amountMilli,
      recipient,
      senderBalanceMilli: posted.balances.get(senderBank.id) ?? 0n,
    }
  })
}

export async function memberMarksBalance(db, accountId) {
  if (!accountId) return 0n
  const { rows: [row] } = await db.query('SELECT balance_milli FROM iveki.bank_accounts WHERE owner_account_id = $1', [accountId])
  return toBigInt(row?.balance_milli)
}

export async function listCivicWorkRates(db) {
  const { rows } = await db.query(`SELECT work_type, label, description, amount_milli, enabled, updated_at
    FROM iveki.civic_work_rates
    ORDER BY CASE work_type
      WHEN 'infobox' THEN 1
      WHEN 'intro' THEN 2
      WHEN 'intro_long' THEN 3
      WHEN 'section' THEN 4
      WHEN 'section_100' THEN 5
      WHEN 'section_200' THEN 6
      ELSE 7 END, work_type`)
  return rows.map(row => ({ ...row, amountMilli: toBigInt(row.amount_milli) }))
}

export async function memberBankOverview(db, accountId, { filter = 'all' } = {}) {
  const cleanFilter = ['all', 'civic', 'transfers'].includes(filter) ? filter : 'all'
  const rates = await listCivicWorkRates(db)
  if (!accountId) {
    return {
      balanceMilli: 0n,
      civicEarnedMilli: 0n,
      transfersInMilli: 0n,
      transfersOutMilli: 0n,
      civicCount: 0,
      civicPayoutsPaused: false,
      statement: [],
      rates,
    }
  }

  const { rows: [bank] } = await db.query(`SELECT id, balance_milli, civic_payouts_paused
    FROM iveki.bank_accounts WHERE owner_account_id = $1`, [accountId])

  if (!bank) {
    return {
      balanceMilli: 0n,
      civicEarnedMilli: 0n,
      transfersInMilli: 0n,
      transfersOutMilli: 0n,
      civicCount: 0,
      civicPayoutsPaused: false,
      statement: [],
      rates,
    }
  }

  const [{ rows: [summary] }, { rows: rawEntries }] = await Promise.all([
    db.query(`SELECT
        COALESCE(sum(e.amount_milli) FILTER (WHERE t.kind = 'civic_work' AND e.amount_milli > 0), 0) AS civic_earned,
        count(*) FILTER (WHERE t.kind = 'civic_work' AND e.amount_milli > 0)::int AS civic_count,
        COALESCE(sum(e.amount_milli) FILTER (WHERE t.kind = 'transfer' AND e.amount_milli > 0), 0) AS transfers_in,
        COALESCE(sum(-e.amount_milli) FILTER (WHERE t.kind = 'transfer' AND e.amount_milli < 0), 0) AS transfers_out
      FROM iveki.bank_entries e
      JOIN iveki.bank_transactions t ON t.id = e.transaction_id
      WHERE e.bank_account_id = $1`, [bank.id]),
    db.query(`SELECT
        e.id AS entry_id,
        e.transaction_id,
        e.amount_milli,
        e.balance_after_milli,
        e.created_at,
        t.kind,
        t.memo,
        t.metadata,
        counter.kind AS counter_kind,
        counter.system_code AS counter_system,
        cp.display_name AS counter_name,
        cu.username AS counter_username
      FROM iveki.bank_entries e
      JOIN iveki.bank_transactions t ON t.id = e.transaction_id
      LEFT JOIN LATERAL (
        SELECT ba.kind, ba.system_code, ba.owner_account_id
        FROM iveki.bank_entries oe
        JOIN iveki.bank_accounts ba ON ba.id = oe.bank_account_id
        WHERE oe.transaction_id = e.transaction_id AND oe.bank_account_id <> e.bank_account_id
        LIMIT 1
      ) counter ON true
      LEFT JOIN iveki.profiles cp ON cp.account_id = counter.owner_account_id
      LEFT JOIN iveki.usernames cu ON cu.account_id = counter.owner_account_id AND cu.is_current
      WHERE e.bank_account_id = $1
        AND ($2 = 'all'
          OR ($2 = 'civic' AND t.kind = 'civic_work')
          OR ($2 = 'transfers' AND t.kind IN ('transfer', 'clawback', 'adjustment')))
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT 400`, [bank.id, cleanFilter]),
  ])

  // Roll up civic_work entries by calendar day (UTC) while keeping transfers & adjustments individual.
  const statement = []
  const civicDays = new Map()
  for (const row of rawEntries) {
    const amountMilli = toBigInt(row.amount_milli)
    const balanceAfterMilli = toBigInt(row.balance_after_milli)
    const createdAt = new Date(row.created_at)
    if (row.kind === 'civic_work') {
      const dayKey = createdAt.toISOString().slice(0, 10)
      let bucket = civicDays.get(dayKey)
      if (!bucket) {
        bucket = {
          kind: 'civic_work_day',
          id: `civic-${dayKey}`,
          day: dayKey,
          createdAt,
          amountMilli: 0n,
          balanceAfterMilli,
          count: 0,
          infoboxCount: 0,
          introCount: 0,
          sectionCount: 0,
          triviaCount: 0,
          inviteCount: 0,
          items: [],
        }
        civicDays.set(dayKey, bucket)
        statement.push(bucket)
      }
      bucket.amountMilli += amountMilli
      bucket.count += 1
      const mode = row.metadata?.mode
      if (mode === 'intro') bucket.introCount += 1
      else if (mode === 'section') bucket.sectionCount += 1
      else if (mode === 'trivia') bucket.triviaCount += 1
      else if (mode === 'invite_signup' || mode === 'invite_activation') bucket.inviteCount += 1
      else bucket.infoboxCount += 1
      if (bucket.items.length < 30) {
        bucket.items.push({
          id: row.transaction_id,
          memo: row.memo,
          articleTitle: row.metadata?.articleTitle || row.metadata?.question || '',
          fieldLabel: row.metadata?.fieldLabel || row.metadata?.targetKey || (mode === 'trivia' ? 'Trivia question' : ''),
          mode: mode || 'infobox',
          amountMilli,
          createdAt,
        })
      }
    } else {
      statement.push({
        kind: row.kind,
        id: row.transaction_id,
        createdAt,
        amountMilli,
        balanceAfterMilli,
        memo: row.memo,
        counterparty: row.counter_kind === 'member'
          ? { name: row.counter_name || 'Member', username: row.counter_username || null }
          : { name: row.counter_system === 'treasury' ? 'National Treasury' : 'Bank of Inora', username: null },
      })
    }
  }

  return {
    balanceMilli: toBigInt(bank.balance_milli),
    civicEarnedMilli: toBigInt(summary?.civic_earned),
    civicCount: summary?.civic_count ?? 0,
    transfersInMilli: toBigInt(summary?.transfers_in),
    transfersOutMilli: toBigInt(summary?.transfers_out),
    civicPayoutsPaused: Boolean(bank.civic_payouts_paused),
    statement: statement.slice(0, 60),
    rates,
  }
}

export async function treasuryDashboard(db) {
  const [
    { rows: accountSummary },
    { rows: [activity] },
    { rows: dailyRows },
    { rows: [policy] },
    { rows: [flagCount] },
    rates,
  ] = await Promise.all([
    db.query(`SELECT
        COALESCE(sum(-balance_milli) FILTER (WHERE system_code = 'mint'), 0) AS authorized_supply,
        COALESCE(sum(balance_milli) FILTER (WHERE system_code = 'treasury'), 0) AS treasury_reserves,
        COALESCE(sum(balance_milli) FILTER (WHERE kind = 'member'), 0) AS circulation,
        count(*) FILTER (WHERE kind = 'member' AND balance_milli > 0)::int AS active_holders,
        count(*) FILTER (WHERE kind = 'member')::int AS total_accounts
      FROM iveki.bank_accounts`),
    db.query(`SELECT
        COALESCE(sum(e.amount_milli) FILTER (WHERE t.kind = 'civic_work' AND e.amount_milli > 0), 0) AS civic_paid,
        count(*) FILTER (WHERE t.kind = 'civic_work' AND e.amount_milli > 0)::int AS civic_payments,
        COALESCE(sum(e.amount_milli) FILTER (WHERE t.kind = 'transfer' AND e.amount_milli > 0), 0) AS transfer_volume,
        count(*) FILTER (WHERE t.kind = 'transfer' AND e.amount_milli > 0)::int AS transfer_count,
        COALESCE(sum(e.amount_milli) FILTER (WHERE t.kind = 'clawback' AND e.amount_milli > 0), 0) AS clawback_total
      FROM iveki.bank_entries e
      JOIN iveki.bank_transactions t ON t.id = e.transaction_id`),
    db.query(`SELECT
        to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
        count(*)::int AS payments,
        COALESCE(sum(e.amount_milli), 0) AS total_milli
      FROM iveki.bank_entries e
      JOIN iveki.bank_transactions t ON t.id = e.transaction_id
      JOIN iveki.bank_accounts ba ON ba.id = e.bank_account_id
      WHERE t.kind = 'civic_work' AND ba.kind = 'member' AND e.amount_milli > 0
      GROUP BY 1
      ORDER BY 1 DESC
      LIMIT 14`),
    db.query('SELECT hourly_flag_milli, daily_flag_milli, updated_at FROM iveki.economy_policy WHERE id = true'),
    db.query("SELECT count(*)::int AS open_flags FROM iveki.economy_review_flags WHERE status = 'open'"),
    listCivicWorkRates(db),
  ])

  const totals = accountSummary[0] ?? {}
  const authorizedSupplyMilli = toBigInt(totals.authorized_supply)
  const treasuryReservesMilli = toBigInt(totals.treasury_reserves)
  const circulationMilli = toBigInt(totals.circulation)

  return {
    authorizedSupplyMilli,
    treasuryReservesMilli,
    circulationMilli,
    ledgerBalanced: treasuryReservesMilli + circulationMilli === authorizedSupplyMilli,
    activeHolders: totals.active_holders ?? 0,
    totalAccounts: totals.total_accounts ?? 0,
    civicPaidMilli: toBigInt(activity?.civic_paid),
    civicPayments: activity?.civic_payments ?? 0,
    transferVolumeMilli: toBigInt(activity?.transfer_volume),
    transferCount: activity?.transfer_count ?? 0,
    clawbackTotalMilli: toBigInt(activity?.clawback_total),
    openFlags: flagCount?.open_flags ?? 0,
    dailyOutflows: dailyRows.map(row => ({
      day: row.day,
      payments: row.payments,
      totalMilli: toBigInt(row.total_milli),
    })),
    rates,
    policy: {
      hourlyFlagMilli: toBigInt(policy?.hourly_flag_milli ?? 1000),
      dailyFlagMilli: toBigInt(policy?.daily_flag_milli ?? 5000),
    },
  }
}

export async function listEconomyReviewFlags(db) {
  const { rows } = await db.query(`SELECT
      f.id, f.account_id, f.reason, f.window_amount_milli, f.status, f.resolution_note, f.created_at, f.resolved_at,
      p.display_name, u.username,
      COALESCE(ba.balance_milli, 0) AS balance_milli,
      COALESCE(ba.civic_payouts_paused, false) AS civic_payouts_paused
    FROM iveki.economy_review_flags f
    JOIN iveki.profiles p ON p.account_id = f.account_id
    LEFT JOIN iveki.usernames u ON u.account_id = f.account_id AND u.is_current
    LEFT JOIN iveki.bank_accounts ba ON ba.owner_account_id = f.account_id
    ORDER BY (f.status = 'open') DESC, f.created_at DESC
    LIMIT 50`)
  return rows.map(row => ({
    ...row,
    windowAmountMilli: toBigInt(row.window_amount_milli),
    balanceMilli: toBigInt(row.balance_milli),
  }))
}

export function updateEconomyPolicy(db, actor, input) {
  return transaction(db, async client => {
    if (!actor?.isSiteAdmin) throw fail(403, 'Only site administrators can update monetary policy.')
    const workTypes = ['infobox', 'intro', 'intro_long', 'section', 'section_100', 'section_200', 'trivia']
    for (const workType of workTypes) {
      if (input[`rate_${workType}`] === undefined) continue
      const amountMilli = parseMarksInput(input[`rate_${workType}`], {
        allowZero: true,
        maxMilli: 1000000000n,
        field: `rate_${workType}`,
      })
      const enabled = input[`enabled_${workType}`] === 'yes'
      await client.query(`UPDATE iveki.civic_work_rates
        SET amount_milli = $2, enabled = $3, updated_at = now(), updated_by = $4
        WHERE work_type = $1`, [workType, amountMilli.toString(), enabled, actor.id])
    }
    const hourlyFlagMilli = parseMarksInput(input.hourlyFlag, { allowZero: true, maxMilli: 100000000000n, field: 'hourlyFlag' })
    const dailyFlagMilli = parseMarksInput(input.dailyFlag, { allowZero: true, maxMilli: 100000000000n, field: 'dailyFlag' })
    await client.query(`UPDATE iveki.economy_policy
      SET hourly_flag_milli = $1, daily_flag_milli = $2, updated_at = now(), updated_by = $3
      WHERE id = true`, [hourlyFlagMilli.toString(), dailyFlagMilli.toString(), actor.id])
  })
}

export function resolveEconomyReviewFlag(db, actor, flagId, input) {
  return transaction(db, async client => {
    if (!actor?.isSiteAdmin) throw fail(403, 'Only site administrators can review economy flags.')
    if (!uuidPattern.test(flagId)) throw fail(404, 'That review flag could not be found.')
    const { rows: [flag] } = await client.query(`SELECT id, account_id, status
      FROM iveki.economy_review_flags WHERE id = $1 FOR UPDATE`, [flagId])
    if (!flag) throw fail(404, 'That review flag could not be found.')

    const decision = inputText(input.decision)
    const note = inputText(input.note).slice(0, 500)
    const memberBank = await ensureMemberBankAccount(client, flag.account_id)

    if (decision === 'clear') {
      await client.query(`UPDATE iveki.economy_review_flags
        SET status = 'cleared', resolution_note = $2, resolved_by = $3, resolved_at = now()
        WHERE id = $1`, [flag.id, note || 'Activity reviewed and cleared.', actor.id])
      return { action: 'cleared' }
    }

    if (decision === 'pause') {
      await client.query('UPDATE iveki.bank_accounts SET civic_payouts_paused = true WHERE id = $1', [memberBank.id])
      await client.query(`UPDATE iveki.economy_review_flags
        SET status = 'actioned', resolution_note = $2, resolved_by = $3, resolved_at = now()
        WHERE id = $1`, [flag.id, note || 'Civic work payouts paused.', actor.id])
      return { action: 'paused' }
    }

    if (decision === 'resume') {
      await client.query('UPDATE iveki.bank_accounts SET civic_payouts_paused = false WHERE id = $1', [memberBank.id])
      return { action: 'resumed' }
    }

    if (decision === 'clawback') {
      const amountMilli = parseMarksInput(input.clawbackAmount, { field: 'clawbackAmount' })
      const treasury = await getSystemBankAccount(client, 'treasury')
      await postDoubleEntry(client, {
        kind: 'clawback',
        memo: note || 'Treasury clawback following activity review.',
        actorId: actor.id,
        referenceType: 'economy_review_flag',
        referenceId: flag.id,
        metadata: { targetAccountId: flag.account_id },
        legs: [
          { bankAccountId: memberBank.id, amountMilli: -amountMilli },
          { bankAccountId: treasury.id, amountMilli },
        ],
      })
      await client.query('UPDATE iveki.bank_accounts SET civic_payouts_paused = true WHERE id = $1', [memberBank.id])
      await client.query(`UPDATE iveki.economy_review_flags
        SET status = 'actioned', resolution_note = $2, resolved_by = $3, resolved_at = now()
        WHERE id = $1`, [flag.id, note || `Clawed back ${formatMarksCode(amountMilli)} and paused civic payouts.`, actor.id])
      return { action: 'clawback', amountMilli }
    }

    throw fail(400, 'Choose a valid review action.')
  })
}


// ---- Paying for earlier activity ----
// Portals, blog posts and notebook items that earned points before Marks were paid for them. Each is paid once: a payment is
// recorded against the item, so anything with a payment is left out, and new activity is paid when it happens.
const retroactiveKinds = [
  { mode: 'portal_create', type: 'portal', points: 'creation_points', memo: row => `Portal created: ${row.title}`,
    sql: `SELECT p.id, p.owner_id AS account_id, p.name AS title, p.creation_points AS points FROM iveki.portals p
      WHERE p.creation_points > 0 AND NOT p.is_official` },
  { mode: 'blog_post', type: 'blog_post', memo: row => `Blog post: ${row.title}`,
    sql: `SELECT c.id, c.author_id AS account_id, b.title, c.participation_points AS points FROM iveki.content c
      JOIN iveki.blog_posts b ON b.content_id = c.id WHERE c.kind = 'blog' AND c.publication = 'published' AND c.participation_points > 0` },
  { mode: 'notebook_item', type: 'notebook_item', memo: row => `Notebook item: ${row.title}`,
    sql: `SELECT i.id, i.added_by AS account_id, i.title, i.participation_points AS points FROM iveki.notebook_items i
      WHERE i.participation_points > 0` },
]

async function unpaidActivity(client, kind, onlyId = null) {
  const { rows } = await client.query(`SELECT * FROM (${kind.sql}) found WHERE ($2::uuid IS NULL OR found.id = $2) AND NOT EXISTS (
      SELECT 1 FROM iveki.bank_transactions t WHERE t.kind = 'civic_work' AND t.reference_type = $1 AND t.reference_id = found.id)`, [kind.type, onlyId])
  return rows
}

export async function previewRetroactivePay(db) {
  const { rows: rates } = await db.query("SELECT work_type, amount_milli, enabled FROM iveki.civic_work_rates WHERE work_type IN ('portal_create', 'blog_post', 'notebook_item')")
  const rateOf = Object.fromEntries(rates.map(rate => [rate.work_type, rate.enabled ? toBigInt(rate.amount_milli) : 0n]))
  const counts = {}
  const accounts = new Set()
  let totalMilli = 0n
  for (const kind of retroactiveKinds) {
    const rows = await unpaidActivity(db, kind)
    counts[kind.mode] = rows.length
    for (const row of rows) accounts.add(row.account_id)
    totalMilli += BigInt(rows.length) * (rateOf[kind.mode] ?? 0n)
  }
  const treasury = await getSystemBankAccount(db, 'treasury')
  return { counts, people: accounts.size, totalMilli, treasuryMilli: toBigInt(treasury.balance_milli) }
}

export async function payRetroactive(db, actor) {
  if (!actor?.isSiteAdmin) throw fail(403, 'Only site administrators can pay for earlier activity.')
  const result = { paid: 0, paidMilli: 0n, left: 0 }
  let stopped = false
  for (const kind of retroactiveKinds) {
    for (const row of await unpaidActivity(db, kind)) {
      if (stopped) { result.left += 1; continue }
      await transaction(db, async client => {
        // Two administrators pressing the button together must not pay the same item twice.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('retroactive-civic-pay'))")
        const [still] = await unpaidActivity(client, kind, row.id)
        if (!still) return
        const payout = await payCivicWork(client, { accountId: row.account_id, contributionId: row.id, mode: kind.mode, points: row.points,
          memo: `${kind.memo(row)} (earlier activity)`, metadata: { retroactive: true } })
        if (payout.paidMilli > 0n) { result.paid += 1; result.paidMilli += payout.paidMilli }
        else { result.left += 1; if (payout.treasuryEmpty) stopped = true }
      })
    }
  }
  return result
}
