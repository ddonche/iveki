import React from 'react'
import { inputText } from './accounts.js'
import {
  formatMarks,
  listEconomyReviewFlags,
  payRetroactive,
  previewRetroactivePay,
  memberBankOverview,
  resolveEconomyReviewFlag,
  transferMarks,
  treasuryDashboard,
  updateEconomyPolicy,
} from './economy.js'
import { BankPage, EconomyAdminPage, TreasuryPage } from './economy-views.jsx'
import { page } from './views.jsx'

export function registerEconomyRoutes(app, { db, member, siteAdmin }) {
  function economyPage(res, title, content, status = 200) {
    res.locals.economyStyles = true
    return page(res, title, res.locals.actor, content, status)
  }

  async function renderBank(req, res, { error = null, draft = null } = {}) {
    const actor = res.locals.actor
    const filter = inputText(req.query.filter) || 'all'
    const overview = await memberBankOverview(db, actor?.id ?? null, { filter })
    const sent = inputText(req.query.sent)
    const sentTo = inputText(req.query.to).slice(0, 64)
    const notice = sent && /^\d+$/.test(sent)
      ? `Transferred ${formatMarks(BigInt(sent))}${sentTo ? ` to @${sentTo}` : ''}.`
      : null
    return economyPage(res, 'Bank of Inora · Iveki',
      <BankPage actor={actor} overview={overview} filter={filter} notice={notice} error={error} draft={draft} />,
      error?.status ?? 200)
  }

  app.get('/bank', (req, res) => renderBank(req, res))

  app.post('/bank/transfer', member, async (req, res) => {
    try {
      const result = await transferMarks(db, res.locals.actor, req.body ?? {})
      const params = new URLSearchParams({
        sent: result.amountMilli.toString(),
        to: result.recipient.username,
      })
      return res.redirect(303, `/bank?${params}`)
    } catch (failure) {
      if (failure.status && failure.status < 500) {
        return renderBank(req, res, { error: failure, draft: req.body ?? {} })
      }
      throw failure
    }
  })

  app.get('/treasury', async (_req, res) => {
    const data = await treasuryDashboard(db)
    return economyPage(res, 'National Treasury of Inora · Iveki',
      <TreasuryPage actor={res.locals.actor} data={data} />)
  })

  async function renderAdmin(req, res, { error = null } = {}) {
    const [data, flags, retro] = await Promise.all([
      treasuryDashboard(db),
      listEconomyReviewFlags(db),
      previewRetroactivePay(db),
    ])
    const saved = inputText(req.query.saved)
    const notice = saved === 'policy'
      ? 'Monetary policy and civic work compensation rates updated.'
      : /^paid-\d{1,6}-\d{1,6}$/.test(saved)
        ? `Paid ${saved.split('-')[1]} earlier items.${Number(saved.split('-')[2]) ? ` ${saved.split('-')[2]} could not be paid and stay waiting (treasury empty or payouts paused).` : ''}`
        : saved === 'flag'
        ? 'Account review action recorded in the ledger.'
        : null
    return economyPage(res, 'Monetary Policy · Bank of Inora',
      <EconomyAdminPage actor={res.locals.actor} data={data} flags={flags} retro={retro} notice={notice} error={error} />,
      error?.status ?? 200)
  }

  app.get('/bank/admin', member, siteAdmin, (req, res) => renderAdmin(req, res))

  app.post('/bank/admin/policy', member, siteAdmin, async (req, res) => {
    try {
      await updateEconomyPolicy(db, res.locals.actor, req.body ?? {})
      return res.redirect(303, '/bank/admin?saved=policy')
    } catch (failure) {
      if (failure.status && failure.status < 500) {
        return renderAdmin(req, res, { error: failure })
      }
      throw failure
    }
  })

  app.post('/bank/admin/retroactive', member, siteAdmin, async (req, res) => {
    const result = await payRetroactive(db, res.locals.actor)
    return res.redirect(303, `/bank/admin?saved=paid-${result.paid}-${result.left}`)
  })

  app.post('/bank/admin/flags/:id', member, siteAdmin, async (req, res) => {
    try {
      await resolveEconomyReviewFlag(db, res.locals.actor, req.params.id, req.body ?? {})
      return res.redirect(303, '/bank/admin?saved=flag')
    } catch (failure) {
      if (failure.status && failure.status < 500) {
        return renderAdmin(req, res, { error: failure })
      }
      throw failure
    }
  })
}
