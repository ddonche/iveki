import React from 'react'
import { memberReferral } from './referral.js'
import { inputText } from './accounts.js'
import { listAccountAchievements, setFeaturedBadge, setTrackedAchievement } from './achievements.js'
import { listCivicWorkRates } from './economy.js'
import { sendAccessApprovedEmail, sendInvitationEmail } from './email.js'
import {
  adminGrowthDashboard,
  createInvitation,
  deleteInvitation,
  markInvitationEmailed,
  memberInvitationsOverview,
  reviewInvitationRequest,
  revokeInvitation,
  submitInvitationRequest,
  updateGrowthPolicy,
} from './invitations.js'
import { GrowthAdminPage } from './growth-views.jsx'
import { page } from './views.jsx'
import { contributorStats } from './wiki-contribute.js'
import { WikiContributePage } from './wiki-contribute-views.jsx'

export function registerGrowthRoutes(app, { db, member, siteAdmin, origin }) {
  function questsPage(res, title, content, status = 200) {
    res.locals.wikiStyles = true
    return page(res, title, res.locals.actor, content, status)
  }

  app.get('/achievements', async (req, res) => {
    const actor = res.locals.actor
    const [achievementsData, stats, civicRates] = await Promise.all([
      listAccountAchievements(db, actor?.id ?? null),
      contributorStats(db, actor?.id),
      listCivicWorkRates(db),
    ])
    const tracked = inputText(req.query.tracked)
    const featured = inputText(req.query.featured)
    const growthNotice = featured
      ? 'Updated the featured badge displayed on your profile.'
      : tracked
        ? 'Pinned to your Home progress card.'
        : null
    return questsPage(res, 'Achievements · Quests',
      <WikiContributePage actor={actor} mode="achievements" stats={stats} civicRates={civicRates}
        achievementsData={achievementsData} growthNotice={growthNotice} />)
  })

  function safeAchievementsReturn(raw, param) {
    const value = inputText(raw)
    if (value === '/') return '/'
    if (/^\/u\/[a-z0-9_-]+\/achievements$/i.test(value)) return `${value}?${param}`
    return `/achievements?${param}`
  }

  app.post('/achievements/track', member, async (req, res) => {
    const def = await setTrackedAchievement(db, res.locals.actor.id, req.body?.slug)
    return res.redirect(303, safeAchievementsReturn(req.body?.returnTo, `tracked=${encodeURIComponent(def.slug)}`))
  })

  app.post('/achievements/feature', member, async (req, res) => {
    const badge = await setFeaturedBadge(db, res.locals.actor.id, req.body?.slug)
    return res.redirect(303, safeAchievementsReturn(req.body?.returnTo, `featured=${encodeURIComponent(badge.slug)}`))
  })

  async function renderInvitations(req, res, { error = null, draft = null } = {}) {
    const actor = res.locals.actor
    const [overview, stats, civicRates] = await Promise.all([
      actor ? memberInvitationsOverview(db, actor.id).then(async result => ({ ...result, referral: await memberReferral(db, actor.id, origin.origin) })) : null,
      contributorStats(db, actor?.id),
      listCivicWorkRates(db),
    ])
    const saved = inputText(req.query.saved)
    const createdCode = inputText(req.query.code).slice(0, 32)
    const emailedTo = inputText(req.query.email).slice(0, 120)
    const growthNotice = saved === 'emailed'
      ? `Invitation ${createdCode} created and emailed to ${emailedTo}.`
      : saved === 'created_email_failed'
        ? `Invitation link created (${createdCode}), but the email couldn’t be delivered right now. You can copy and share the link below.`
        : saved === 'created'
          ? `Invitation link created (${createdCode}). Copy and share it with a friend.`
          : saved === 'revoked'
            ? 'Invitation revoked.'
            : saved === 'deleted_refunded'
              ? 'Invitation deleted.'
              : saved === 'deleted'
                ? 'Invitation deleted.'
                : null
    return questsPage(res, 'Invitations · Quests',
      <WikiContributePage actor={actor} mode="invites" stats={stats} civicRates={civicRates}
        invitationsOverview={overview} siteOrigin={origin.origin}
        growthNotice={growthNotice} error={error} draft={draft} />,
      error?.status ?? 200)
  }

  app.get('/invitations', (req, res) => renderInvitations(req, res))

  app.post('/invitations', member, async (req, res) => {
    try {
      const actor = res.locals.actor
      const created = await createInvitation(db, actor, req.body ?? {})
      if (created.recipient_email) {
        try {
          const result = await sendInvitationEmail({
            to: created.recipient_email,
            inviterName: actor.display_name,
            inviterUsername: actor.username,
            code: created.code,
            personalNote: created.note,
          })
          if (result.sent) {
            await markInvitationEmailed(db, created.id, created.recipient_email)
            return res.redirect(303, `/invitations?saved=emailed&code=${encodeURIComponent(created.code)}&email=${encodeURIComponent(created.recipient_email)}`)
          }
        } catch (emailErr) {
          console.error('Invitation email failed:', emailErr?.message ?? emailErr)
          return res.redirect(303, `/invitations?saved=created_email_failed&code=${encodeURIComponent(created.code)}`)
        }
      }
      return res.redirect(303, `/invitations?saved=created&code=${encodeURIComponent(created.code)}`)
    } catch (failure) {
      if (failure.status && failure.status < 500) {
        return renderInvitations(req, res, { error: failure, draft: req.body ?? {} })
      }
      throw failure
    }
  })

  app.post('/invitations/:id/revoke', member, async (req, res) => {
    await revokeInvitation(db, res.locals.actor, req.params.id)
    return res.redirect(303, '/invitations?saved=revoked')
  })

  app.post('/invitations/:id/delete', member, async (req, res) => {
    const result = await deleteInvitation(db, res.locals.actor, req.params.id)
    return res.redirect(303, result.refunded ? '/invitations?saved=deleted_refunded' : '/invitations?saved=deleted')
  })

  app.post('/invitations/request', async (req, res) => {
    try {
      await submitInvitationRequest(db, req.body ?? {})
      return res.redirect(303, '/register?requested=1')
    } catch (failure) {
      if (failure.status && failure.status < 500) {
        const params = new URLSearchParams({ requestError: failure.message })
        return res.redirect(303, `/register?${params}`)
      }
      throw failure
    }
  })

  async function renderAdmin(req, res, { error = null } = {}) {
    const data = await adminGrowthDashboard(db)
    const saved = inputText(req.query.saved)
    const code = inputText(req.query.code).slice(0, 32)
    const emailed = req.query.emailed === '1'
    const notice = saved === 'policy'
      ? 'Registration and beta policy saved.'
      : saved === 'approved'
        ? emailed
          ? `Access request approved and invitation (${code}) emailed.`
          : `Access request approved. Generated invitation code: ${code}`
        : saved === 'declined'
          ? 'Access request declined.'
          : null
    return page(res, 'Invitations & Growth Admin', res.locals.actor,
      <GrowthAdminPage data={data} notice={notice} error={error} />,
      error?.status ?? 200)
  }

  app.get('/invitations/admin', member, siteAdmin, (req, res) => renderAdmin(req, res))

  app.post('/invitations/admin/policy', member, siteAdmin, async (req, res) => {
    try {
      await updateGrowthPolicy(db, res.locals.actor, req.body ?? {})
      return res.redirect(303, '/invitations/admin?saved=policy')
    } catch (failure) {
      if (failure.status && failure.status < 500) {
        return renderAdmin(req, res, { error: failure })
      }
      throw failure
    }
  })

  app.post('/invitations/admin/requests/:id', member, siteAdmin, async (req, res) => {
    const decision = inputText(req.body?.decision) === 'decline' ? 'decline' : 'approve'
    const result = await reviewInvitationRequest(db, res.locals.actor, req.params.id, decision)
    if (result.status === 'approved' && result.code) {
      let emailed = false
      if (result.email) {
        try {
          const sent = await sendAccessApprovedEmail({
            to: result.email,
            name: result.name,
            code: result.code,
          })
          if (sent.sent) {
            emailed = true
            if (result.invitationId) await markInvitationEmailed(db, result.invitationId, result.email)
          }
        } catch (emailErr) {
          console.error('Access request approval email failed:', emailErr?.message ?? emailErr)
        }
      }
      return res.redirect(303, `/invitations/admin?saved=approved&code=${encodeURIComponent(result.code)}${emailed ? '&emailed=1' : ''}`)
    }
    return res.redirect(303, `/invitations/admin?saved=${encodeURIComponent(result.status)}`)
  })
}
