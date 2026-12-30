const pending = new WeakSet()
const loading = new WeakMap()
const pendingFollow = new Set()
const pendingInteractions = new Set()
const replyStates = new WeakMap()
let activeThreadFocus
let parentJump

if (!CSS.supports('field-sizing: content')) {
  const growable = 'form:has(> .ui-editor-actions) textarea[name="body"]'
  function fitDraft(field) {
    if (!field.matches(growable) || !field.getClientRects().length) return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`
  }
  for (const event of ['input', 'focusin']) document.addEventListener(event, e => fitDraft(e.target))
  const fitVisibleDrafts = () => document.querySelectorAll(growable).forEach(fitDraft)
  window.addEventListener('resize', fitVisibleDrafts)
  fitVisibleDrafts()
}

function writingField(form) {
  return form.querySelector('[data-forum-writer], textarea[name="body"]:not(:disabled)')
}

function focusComposer(form) {
  writingField(form)?.focus({ preventScroll: true })
  requestAnimationFrame(() => {
    if (form.contains(document.activeElement)) form.scrollIntoView({ block: 'nearest' })
  })
}

function showStatus(panel, message = '', confirmation = false) {
  const status = panel.querySelector('[data-reply-status]')
  status.toggleAttribute('data-confirmation', confirmation)
  status.textContent = message
}

function threadTrigger(panel, selector) {
  return document.querySelector(`${selector}[aria-controls="${panel.id}"]`)
}

function replyState(panel) {
  if (!replyStates.has(panel)) replyStates.set(panel, { folded: new Set(), continued: new Set() })
  return replyStates.get(panel)
}

function setThreadFocusRole(item, role) {
  if (role) item.dataset.threadFocusRole = role
  else item.removeAttribute('data-thread-focus-role')
}

function focusIn(panel) {
  return activeThreadFocus?.panel === panel ? activeThreadFocus : undefined
}

// A reply's element id is its number in the discussion (reply-3), so addresses read #reply-3. Its id stays in data-reply-id.
// A key is a number or, from older links, an id.
function replyElement(key, root = document) {
  const text = String(key)
  return /^\d+$/.test(text) ? root.querySelector(`#reply-${text}`) : root.querySelector(`[data-reply-node][data-reply-id="${CSS.escape(text.toLowerCase())}"]`)
}

function replyParentId(reply) {
  return reply.dataset.parentReply ?? reply.querySelector('.reply-parent-link').hash.slice(1)
}

function expandedBranchIds(panel, id) {
  const expanded = new Set([id])
  for (const reply of panel.querySelectorAll('[data-reply-node]')) {
    if (expanded.has(replyParentId(reply))) expanded.add(reply.id)
  }
  return expanded
}

function updateThreadFocus(panel) {
  const selected = focusIn(panel)?.id
  const rootControl = threadTrigger(panel, '[data-thread-focus]')
  const root = rootControl?.closest('.ui-content-card')
  let selectedVisible = root?.id === selected
  if (root) {
    setThreadFocusRole(root, selected ? (selectedVisible ? 'selected' : 'muted') : '')
    rootControl.setAttribute('aria-pressed', String(selectedVisible))
    if (selectedVisible) {
      const label = root.querySelector('[data-root-focus-count]')
      const count = panel.querySelector('.reply-thread')?.dataset.rootDirectReplies
      if (label) label.textContent = count === undefined ? '' : `\u00a0· ${count} direct ${count === '1' ? 'reply' : 'replies'}`
    }
  }
  for (const reply of panel.querySelectorAll('[data-reply-node]')) {
    const control = reply.querySelector('[data-thread-focus]')
    control.hidden = false
    const active = reply.id === selected
    let role = ''
    if (selected) {
      const direct = replyParentId(reply) === selected
      role = active ? 'selected' : direct ? 'direct' : 'muted'
    }
    control.setAttribute('aria-pressed', String(active))
    setThreadFocusRole(reply, role)
    if (reply.hasAttribute('data-continuation')) {
      setThreadFocusRole(reply.previousElementSibling, role === 'muted' || reply.hidden ? role : '')
    }
    selectedVisible ||= active && !reply.hidden
  }
  for (const marker of panel.querySelectorAll('[data-section-parent]')) {
    const parent = marker.dataset.sectionParent
    const role = selected ? (parent === selected ? 'direct' : 'muted') : ''
    setThreadFocusRole(marker, role)
  }
  const clear = panel.querySelector('[data-clear-thread-focus]')
  if (clear) clear.hidden = !selected || selectedVisible
}

function clearThreadFocus() {
  if (!activeThreadFocus) return
  const { panel, loading } = activeThreadFocus
  activeThreadFocus = undefined
  if (loading) showStatus(panel)
  updateThreadFocus(panel)
}

function openFocusedBranch(panel, expanded) {
  const { folded, continued } = replyState(panel)
  for (const id of expanded) folded.delete(id)
  for (const reply of panel.querySelectorAll('[data-reply-node][data-continuation]')) {
    if (expanded.has(reply.id)) continued.add(reply.id)
  }
}

async function toggleThreadFocus(control) {
  const reply = control.closest('[data-reply-node]')
  const panel = reply?.closest('[data-replies-url]') ?? document.getElementById(control.dataset.threadFocus)
  if (!panel) return
  const selected = (reply ?? control.closest('.ui-content-card')).id
  const turnOff = focusIn(panel)?.id === selected
  clearThreadFocus()
  if (turnOff) return
  const selection = { panel, id: selected, expand: reply ? reply.id.slice('reply-'.length) : 'all' }
  activeThreadFocus = selection
  panel.hidden = false
  threadTrigger(panel, '[data-open-replies]')?.setAttribute('aria-expanded', 'true')
  const expanded = expandedBranchIds(panel, selected)
  openFocusedBranch(panel, expanded)
  updateReplyVisibility(panel)

  const thread = panel.querySelector('.reply-thread')
  const previousSection = thread?.dataset.replyFocus ?? ''
  const section = reply ? previousSection : ''
  const missing = [...panel.querySelectorAll('[data-section-parent]')].some(marker => expanded.has(marker.dataset.sectionParent))
  if (thread && !missing && previousSection === section) return

  selection.loading = true
  showStatus(panel, 'Loading replies…')
  try {
    await loading.get(panel)
    if (activeThreadFocus !== selection) return
    await refreshThread(panel, thread?.dataset.replyOrder, section, selection)
    if (activeThreadFocus !== selection) return
    if (previousSection && !section && panel.id === 'replies') {
      const href = new URL(location.href)
      href.searchParams.delete('reply')
      href.hash = 'replies'
      history.pushState(null, '', href)
    }
    showStatus(panel)
  } catch {
    if (activeThreadFocus !== selection) return
    clearThreadFocus()
    showStatus(panel, 'Couldn’t expand the replies. Try Focus again.')
  } finally {
    selection.loading = false
  }
}

function updateReplyVisibility(panel) {
  const { folded, continued } = replyState(panel)
  const visible = new Set()
  let previousVisible
  for (const reply of panel.querySelectorAll('[data-reply-node]')) {
    const { id } = reply
    const parent = reply.dataset.parentReply
    const reachable = !parent || (visible.has(parent) && !folded.has(parent))
    const isContinuation = reply.hasAttribute('data-continuation')
    const open = continued.has(id)
    if (isContinuation) {
      const marker = reply.previousElementSibling
      marker.hidden = !reachable
      marker.querySelector('button').setAttribute('aria-expanded', String(open))
      const btn = marker.querySelector('button')
      marker.querySelector('[data-continuation-label]').textContent = open
        ? (btn?.dataset.labelHide || 'Hide continuation')
        : (btn?.dataset.labelContinue || 'Continue thread')
    }
    reply.hidden = !reachable || (isContinuation && !open)
    if (!reply.hidden) {
      visible.add(id)
      const reminder = reply.querySelector('.reply-parent-reminder')
      if (reminder) reminder.hidden = reply.dataset.tier !== '0' && previousVisible === parent
      previousVisible = id
    }

    const count = Number(reply.dataset.descendants)
    const isFolded = count > 0 && folded.has(id)
    const chevron = reply.querySelector('[data-fold-reply]')
    const reveal = reply.querySelector('[data-unfold-reply]')
    chevron.hidden = count === 0
    chevron.setAttribute('aria-expanded', String(!isFolded))
    chevron.title = isFolded ? 'Expand replies' : 'Fold replies'
    chevron.setAttribute('aria-label', chevron.title)
    reveal.hidden = !isFolded
    if (isFolded) reveal.textContent = `Show ${count} ${count === 1 ? 'reply' : 'replies'}`
  }
  for (const section of panel.querySelectorAll('[data-section-parent]')) {
    const parent = section.dataset.sectionParent
    section.hidden = !visible.has(parent) || folded.has(parent)
  }
  updateThreadFocus(panel)
}

function revealReply(reply) {
  const panel = reply.closest('[data-replies-url]')
  const { folded, continued } = replyState(panel)
  for (let row = reply; row; row = document.getElementById(row.dataset.parentReply ?? '')) {
    if (row !== reply) folded.delete(row.id)
    if (row.hasAttribute('data-continuation')) continued.add(row.id)
  }
  updateReplyVisibility(panel)
}

function revealHashReply() {
  clearThreadFocus()
  clearParentHighlight()
  document.documentElement.removeAttribute('data-reply-target-dismissed')
  const id = location.hash.match(/^#reply-(\d{1,6}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i)?.[1].toLowerCase()
  const full = document.getElementById('replies')
  const requested = new URLSearchParams(location.search).get('reply') ?? ''
  if (full && requested && requested !== (full.querySelector('.reply-thread')?.dataset.replyFocus ?? '')) {
    openReplySection(full, requested.toLowerCase())
  } else if (id) {
    const reply = replyElement(id)
    if (reply?.hasAttribute('data-reply-node')) {
      if (!/^\d+$/.test(id)) history.replaceState(null, '', `${location.pathname}${location.search}#${reply.id}`)
      focusReply(reply)
    } else if (full) openReplySection(full, id)
  } else if (full?.querySelector('.reply-thread')?.dataset.replyFocus && !requested) {
    openReplySection(full, '')
  }
}

function focusReply(reply) {
  const panel = reply.closest('[data-replies-url]')
  panel.hidden = false
  threadTrigger(panel, '[data-open-replies]')?.setAttribute('aria-expanded', 'true')
  revealReply(reply)
  reply.focus({ preventScroll: true })
  reply.scrollIntoView({ block: 'nearest' })
}

async function openReplySection(panel, id, href, { target = id, state } = {}) {
  if (pending.has(panel)) return
  const thread = panel.querySelector('.reply-thread')
  const order = thread?.dataset.replyOrder
  pending.add(panel)
  try {
    await refreshThread(panel, order, id)
    if (state) replyStates.set(panel, state)
    if (href && panel.id === 'replies') history.pushState(null, '', href)
    const reply = target && replyElement(target, panel)
    if (reply) focusReply(reply)
    else {
      panel.tabIndex = -1
      panel.focus({ preventScroll: true })
      panel.scrollIntoView({ block: 'nearest' })
    }
    showStatus(panel)
    return reply
  } catch {
    showStatus(panel, 'Couldn’t load this section. Try opening the reply again.')
  } finally {
    pending.delete(panel)
  }
}

function highlightParentPair(panel) {
  if (parentJump?.panel !== panel) return
  for (const id of [parentJump.sourceId, parentJump.parentId]) {
    document.getElementById(id)?.setAttribute('data-reply-parent-highlight', '')
  }
}

function clearParentHighlight() {
  if (!parentJump) return
  for (const id of [parentJump.sourceId, parentJump.parentId]) {
    document.getElementById(id)?.removeAttribute('data-reply-parent-highlight')
  }
  parentJump = undefined
}

async function showReplyParent(panel, link) {
  const source = link.closest('[data-reply-node]')
  const section = link.dataset.replySection
  if (section && pending.has(panel)) return
  clearParentHighlight()
  const jump = { panel, sourceId: source.id, parentId: link.hash.slice(1) }
  parentJump = jump
  document.documentElement.setAttribute('data-reply-target-dismissed', '')
  highlightParentPair(panel)

  const sourceFocus = panel.querySelector('.reply-thread').dataset.replyFocus ?? ''
  const sourceState = replyState(panel)
  const sourceUrl = new URL(location.href)
  sourceUrl.hash = source.id
  const parent = section ? await openReplySection(panel, section, link.href) : document.getElementById(jump.parentId)
  if (parentJump !== jump) return
  if (!parent) {
    clearParentHighlight()
    return
  }
  panel.querySelector('[data-return-to-reply]')?.remove()
  if (!parent.hasAttribute('data-reply-node')) {
    parent.tabIndex = -1
    parent.focus({ preventScroll: true })
    parent.scrollIntoView({ block: 'nearest' })
    return
  }

  const back = document.createElement('button')
  back.type = 'button'
  back.className = 'reply-action reply-return'
  back.dataset.returnToReply = ''
  back.textContent = link.dataset.labelBack || 'Back to reply'
  const menu = parent.querySelector('.discussion-options')
  menu.querySelector('.content-options-panel').append(back)
  menu.open = false
  focusReply(parent)
  back.addEventListener('click', async () => {
    const loaded = panel.querySelector(`#${source.id}`)
    const reply = loaded ?? await openReplySection(panel, sourceFocus, sourceUrl, {
      target: source.id.slice('reply-'.length), state: sourceState,
    })
    if (!reply) return
    menu.open = false
    back.remove()
    if (loaded) focusReply(reply)
    const returnLink = link.matches('.reply-parent-reminder') ? '.reply-parent-reminder:not([hidden])' : '.discussion-options > summary'
    reply.querySelector(returnLink)?.focus({ preventScroll: true })
  })
}

export function jumpToUnreadReply(panel, id, href) {
  const reply = replyElement(id, panel)
  if (!reply) return openReplySection(panel, id, href)
  if (panel.id === 'replies') history.pushState(null, '', href)
  focusReply(reply)
}

function syncChildren(current, incoming, key, update) {
  const existing = new Map([...current.children].map(child => [key(child), child]))
  let cursor = current.firstElementChild
  for (const next of [...incoming.children]) {
    const id = key(next)
    const previous = existing.get(id)
    const child = previous ? update?.(previous, next) ?? previous : next
    if (previous && child !== previous) {
      previous.replaceWith(child)
      if (cursor === previous) cursor = child
    }
    if (child === cursor) cursor = cursor.nextElementSibling
    else current.insertBefore(child, cursor)
    existing.delete(id)
  }
  for (const child of existing.values()) child.remove()
}

function updateReplyRow(row, next) {
  if (row.hasAttribute('data-branch-summary') && row.outerHTML !== next.outerHTML) return next
  if (row.hasAttribute('data-window-link') && row.outerHTML !== next.outerHTML) return next
  if (!row.hasAttribute('data-reply-node')) return
  row.toggleAttribute('data-unread-reply', next.hasAttribute('data-unread-reply'))
  if (next.hasAttribute('data-unread-reply')) row.dataset.unreadReply = next.dataset.unreadReply
  row.dataset.descendants = next.dataset.descendants
  if (row.dataset.contentVersion !== next.dataset.contentVersion) {
    const draft = row.querySelector('.reply-composer[open]')
    if (draft) next.querySelector('.reply-composer')?.replaceWith(draft)
    row.dataset.contentVersion = next.dataset.contentVersion
    row.replaceChildren(...next.childNodes)
    return
  }
  for (const selector of ['.post-body', '.reply-context', '.reply-parent-reminder', '.reply-parent-link', '[data-direct-reply-count]', '[data-reply-answer]',
    '[data-interaction-type="like"]', '[data-interaction-type="award"]', '.notebook-save-trigger']) {
    const current = row.querySelector(selector)
    const replacement = next.querySelector(selector)
    if (!current || !replacement) continue
    if (selector === '.reply-parent-reminder') replacement.hidden = current.hidden
    if (current.outerHTML !== replacement.outerHTML) current.replaceWith(replacement)
  }
  const currentSources = row.querySelector('[data-content-sources]')
  const nextSources = next.querySelector('[data-content-sources]')
  if (currentSources && nextSources) {
    if (currentSources.outerHTML !== nextSources.outerHTML) {
      nextSources.open = currentSources.open
      currentSources.replaceWith(nextSources)
    }
  } else if (currentSources && !nextSources) {
    currentSources.remove()
  } else if (!currentSources && nextSources) {
    row.querySelector('.reply-actions')?.before(nextSources)
  }
}

async function refreshThread(panel, order = '', focus, expansion) {
  const content = panel.querySelector('[data-reply-content]')
  const current = content.querySelector('.reply-thread')
  focus ??= current?.dataset.replyFocus ?? ''
  const url = new URL(panel.dataset.repliesUrl, location.origin)
  if (order) url.searchParams.set('order', order)
  if (focus) url.searchParams.set('reply', focus)
  const selection = expansion ?? focusIn(panel)
  if (selection) url.searchParams.set('expand', selection.expand)
  const response = await fetch(url, { redirect: 'error' })
  if (!response.ok) throw new Error('Unable to load replies')
  const template = document.createElement('template')
  template.innerHTML = await response.text()
  const next = template.content.querySelector('.reply-thread')
  if (!next) throw new Error('Missing reply thread')
  if (expansion && activeThreadFocus !== expansion) return
  if (current && (current.dataset.replyFocus ?? '') !== focus) {
    const draft = current.querySelector('[data-root-composer]:not([hidden])')
    if (draft) next.querySelector('[data-root-composer]')?.replaceWith(draft)
    current.replaceWith(next)
    replyStates.delete(panel)
  } else if (current) {
    current.querySelector('.reply-thread-header').replaceWith(next.querySelector('.reply-thread-header'))
    current.querySelector('.reply-empty').replaceWith(next.querySelector('.reply-empty'))
    syncChildren(current.querySelector('[data-reply-branches]'), next.querySelector('[data-reply-branches]'),
      branch => branch.dataset.branchId,
      (branch, nextBranch) => syncChildren(branch, nextBranch, row => row.id, updateReplyRow))
    if (order) for (const input of current.querySelectorAll('input[name="order"]')) input.value = order
    current.dataset.replyCount = next.dataset.replyCount
    current.dataset.rootDirectReplies = next.dataset.rootDirectReplies
    current.dataset.replyOrder = next.dataset.replyOrder
    current.dataset.unreadCount = next.dataset.unreadCount ?? 0
    current.toggleAttribute('data-discussion-answered', next.hasAttribute('data-discussion-answered'))
    current.toggleAttribute('data-viewer-replied', next.hasAttribute('data-viewer-replied'))
  } else content.append(next)
  if (selection && activeThreadFocus === selection) {
    openFocusedBranch(panel, expandedBranchIds(panel, selection.id))
  }
  updateReplyVisibility(panel)
  highlightParentPair(panel)
  for (const preview of document.querySelectorAll('[data-portal-reply]')) {
    const reply = replyElement(preview.dataset.portalReply)
    if (!reply || !panel.contains(reply)) continue
    const count = reply.querySelector('[data-direct-reply-count]')
    if (count) preview.querySelector('[data-portal-reply-count]').textContent = count.dataset.directReplyCount
  }
  const total = Number(next.dataset.replyCount)
  const trigger = threadTrigger(panel, '[data-open-replies]')
  if (trigger) {
    const label = `${total} ${total === 1 ? 'reply' : 'replies'}`
    trigger.querySelector('[data-reply-count]').textContent = total
    trigger.querySelector('[data-reply-count-label]').textContent = label
    trigger.title = label
  }
  const card = trigger?.closest('article')
  const oldStack = card?.querySelector('[data-discussion-participant-stack]')
  const newStack = template.content.querySelector('[data-discussion-participants]')?.content.firstElementChild
  if (oldStack && newStack && oldStack.outerHTML !== newStack.outerHTML) oldStack.replaceWith(newStack)
}

for (const panel of document.querySelectorAll('[data-replies-url]')) {
  if (panel.hidden) continue
  const draft = panel.querySelector('.reply-composer[open]')
  if (draft) revealReply(draft.closest('[data-reply-node]'))
  else updateReplyVisibility(panel)
}
revealHashReply()
window.addEventListener('hashchange', revealHashReply)
window.addEventListener('popstate', revealHashReply)

function loadThread(panel) {
  if (panel.querySelector('.reply-thread')) return Promise.resolve()
  if (!loading.has(panel)) {
    showStatus(panel, 'Loading replies…')
    loading.set(panel, refreshThread(panel).then(() => showStatus(panel)).catch(() => {
      showStatus(panel, 'Couldn’t load replies. Try opening the thread again.')
    }).finally(() => loading.delete(panel)))
  }
  return loading.get(panel)
}

function setupDiscussionControls(root) {
  for (const control of root.querySelectorAll('[data-thread-focus][aria-controls]')) control.hidden = false
  for (const trigger of root.querySelectorAll('[data-open-replies], [data-compose-reply]')) {
    const panel = document.getElementById(trigger.getAttribute('aria-controls'))
    if (!panel) continue
    const reading = trigger.hasAttribute('data-open-replies')
    if (reading) trigger.setAttribute('aria-expanded', String(!panel.hidden))
    trigger.addEventListener('click', async event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      panel.hidden = reading && !panel.hidden
      threadTrigger(panel, '[data-open-replies]')?.setAttribute('aria-expanded', String(!panel.hidden))
      if (panel.hidden) {
        if (focusIn(panel)) clearThreadFocus()
        return
      }
      await loadThread(panel)
      if (reading || panel.hidden) return
      const form = panel.querySelector('[data-root-composer]')
      if (form) {
        form.hidden = false
        focusComposer(form)
      }
    })
  }
}

setupDiscussionControls(document)
document.addEventListener('iveki:portal-activity', event => setupDiscussionControls(event.detail))

document.addEventListener('toggle', event => {
  const composer = event.target
  if (event.newState === 'open' && composer.matches('.reply-composer') && document.activeElement === composer.querySelector('summary')) {
    focusComposer(composer.querySelector('form'))
  }
}, true)

function closeComposer(form, panel) {
  const disclosure = form.closest('details')
  if (disclosure) {
    disclosure.open = false
    disclosure.querySelector('summary').focus({ preventScroll: true })
  } else {
    form.hidden = true
    threadTrigger(panel, '[data-compose-reply]')?.focus({ preventScroll: true })
  }
}

document.addEventListener('click', event => {
  for (const menu of document.querySelectorAll('.content-options[open]')) {
    if (!menu.contains(event.target)) menu.open = false
  }
  const plainClick = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  const showParent = event.target.closest('a.reply-parent-link, a.reply-parent-reminder')
  if (showParent && plainClick) {
    event.preventDefault()
    clearThreadFocus()
    const menu = showParent.closest('.discussion-options')
    if (menu) menu.open = false
    showReplyParent(showParent.closest('[data-replies-url]'), showParent)
    return
  }
  if (parentJump && !event.target.closest('[data-reply-parent-highlight]')) clearParentHighlight()
  const focus = event.target.closest('button[data-thread-focus]')
  if (focus) {
    const menu = focus.closest('.discussion-options')
    if (menu) {
      menu.open = false
      menu.querySelector('summary').focus({ preventScroll: true })
    }
    toggleThreadFocus(focus)
    return
  }
  const clear = event.target.closest('[data-clear-thread-focus]')
  if (clear) {
    const panel = clear.closest('[data-replies-url]')
    clearThreadFocus()
    threadTrigger(panel, '[data-thread-focus]')?.closest('.discussion-options').querySelector('summary').focus({ preventScroll: true })
    return
  }
  if (activeThreadFocus) {
    const item = event.target.closest('[data-reply-node], .ui-content-card')
    const panel = event.target.closest('[data-replies-url]')
    if (item ? item.id !== activeThreadFocus.id : panel !== activeThreadFocus.panel) clearThreadFocus()
  }
  const sectionLink = event.target.closest('a[data-reply-section]')
  if (sectionLink && plainClick) {
    const panel = sectionLink.closest('[data-replies-url]')
    if (panel) {
      event.preventDefault()
      openReplySection(panel, sectionLink.dataset.replySection, sectionLink.href)
      return
    }
  }
  const cancel = event.target.closest('[data-cancel-reply]')
  if (cancel) closeComposer(cancel.form, cancel.closest('[data-replies-url]'))

  const fold = event.target.closest('[data-fold-reply], [data-unfold-reply]')
  if (fold) {
    const panel = fold.closest('[data-replies-url]')
    const reply = fold.closest('[data-reply-node]')
    const { folded } = replyState(panel)
    if (folded.has(reply.id)) folded.delete(reply.id)
    else folded.add(reply.id)
    updateReplyVisibility(panel)
    if (fold.hasAttribute('data-unfold-reply')) reply.querySelector('[data-fold-reply]').focus({ preventScroll: true })
    return
  }

  const marker = event.target.closest('[data-reply-continuation] button')?.parentElement
  if (marker) {
    const panel = marker.closest('[data-replies-url]')
    const target = document.getElementById(marker.dataset.replyContinuation)
    const { continued } = replyState(panel)
    if (continued.delete(target.id)) updateReplyVisibility(panel)
    else {
      revealReply(target)
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'nearest' })
    }
    return
  }

  const parentLink = event.target.closest('a[href^="#reply-"]')
  if (parentLink && plainClick) {
    const reply = document.getElementById(parentLink.hash.slice(1))
    if (reply) revealReply(reply)
  }
})

function showPostAction(post, message, url, linkText) {
  const status = post.querySelector('[data-post-action-status]')
  status.textContent = message
  if (url) {
    const link = document.createElement('a')
    link.href = url
    link.textContent = linkText
    status.append(' ', link)
  }
}

function updateRepostCard(share, active) {
  const post = share.closest('[data-post-url]')
  const timeline = post.closest('[data-own-posts]')
  if (active) {
    showPostAction(post, 'Reposted.', timeline ? null : share.dataset.repostProfile, 'View on your profile')
    return
  }
  showPostAction(post, 'Repost removed.')
  const attribution = post.querySelector('.repost-byline')
  if (!timeline || !attribution) return
  if (post.dataset.postAuthor === timeline.dataset.ownPosts) {
    attribution.remove()
    return
  }
  const wrapper = post.closest('.post-with-replies')
  const next = wrapper.nextElementSibling?.querySelector('.share-post summary') ??
    wrapper.previousElementSibling?.querySelector('.share-post summary')
  wrapper.remove()
  const count = document.querySelector('[data-profile-post-count] strong')
  const remaining = Math.max(0, Number(count.textContent) - 1)
  count.textContent = remaining
  const empty = timeline.querySelector('[data-posts-empty]')
  empty.hidden = Boolean(timeline.querySelector('[data-activity-list] > *'))
  if (!empty.hidden && remaining) empty.textContent = 'No activity on this page.'
  const target = next ?? document.getElementById('profile-timeline-title')
  if (target.matches('h2')) target.tabIndex = -1
  target.focus({ preventScroll: true })
}

async function submitInteraction(form) {
  const { interactionId, interactionType } = form.dataset
  const key = `${interactionId}/${interactionType}`
  if (pendingInteractions.has(key)) return
  pendingInteractions.add(key)
  const button = form.querySelector('button')
  const status = form.querySelector('[data-interaction-status]')
  status.textContent = ''
  button.setAttribute('aria-disabled', 'true')
  try {
    const response = await fetch(form.action, {
      method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(new FormData(form)), redirect: 'error',
    })
    if (!response.ok) {
      const problem = await response.json().catch(() => null)
      throw new Error(problem?.message || `Couldn’t update the ${interactionType}.`)
    }
    const { active, allowed, count, remainingBudget, dailyLimit } = await response.json()
    if (interactionType === 'like') {
      const preview = document.querySelector(`[data-portal-reply="${interactionId}"] [data-portal-reply-likes]`)
      if (preview) preview.textContent = `${count} ${count === 1 ? 'like' : 'likes'}`
    }
    const controls = document.querySelectorAll(`[data-interaction-id="${interactionId}"][data-interaction-type="${interactionType}"]`)
    for (const control of controls) {
      const toggle = control.querySelector('button')
      const action = control.elements.namedItem('active')
      action.value = active ? '0' : '1'
      toggle.setAttribute('aria-pressed', String(active))
      toggle.disabled = !allowed
      if (interactionType === 'like') {
        toggle.title = active ? 'Unlike' : 'Like'
        control.querySelector('[data-like-count]').textContent = count
        control.querySelector('[data-like-description]').textContent = `${count} ${count === 1 ? 'like' : 'likes'}`
      } else if (interactionType === 'award') {
        toggle.toggleAttribute('data-awarded-rep', count > 0)
        control.querySelector('[data-award-count]').textContent = count
        control.querySelector('[data-award-description]').textContent = `${count} reputation ${count === 1 ? 'award' : 'awards'}`
        toggle.title = active ? 'Remove +1 rep award'
          : remainingBudget === null ? 'Award +1 rep'
            : remainingBudget > 0 ? `Award +1 rep (${remainingBudget} of ${dailyLimit} left today)`
              : `Daily rep budget used (${dailyLimit}/${dailyLimit} today)`
      } else if (interactionType === 'bookmark') {
        toggle.title = active ? 'Remove bookmark' : 'Bookmark'
      } else if (interactionType === 'answer') {
        toggle.title = active ? 'Remove your answer mark' : 'Mark as correct (+1 rep)'
        toggle.toggleAttribute('data-marked-answer', count > 0)
        control.querySelector('[data-answer-count]').textContent = count
        control.querySelector('[data-answer-description]').textContent =
          `${count} ${count === 1 ? 'person marked' : 'people marked'} this answer correct`
      } else {
        const share = control.closest('.share-post')
        share.dataset.reposted = String(active)
        const total = share.querySelector('[data-repost-count]')
        if (total) total.textContent = count
        toggle.querySelector('[data-repost-label]').textContent = active ? 'Undo repost' : 'Repost'
        share.open = false
        share.querySelector('summary').focus({ preventScroll: true })
        updateRepostCard(share, active)
      }
    }
    if (interactionType === 'award' && remainingBudget !== undefined) {
      for (const other of document.querySelectorAll('[data-interaction-type="award"] button')) {
        if (other.getAttribute('aria-pressed') === 'true') continue
        other.title = remainingBudget === null ? 'Award +1 rep'
          : remainingBudget > 0 ? `Award +1 rep (${remainingBudget} of ${dailyLimit} left today)`
            : `Daily rep budget used (${dailyLimit}/${dailyLimit} today)`
      }
    }
    const savedItem = form.closest('[data-saved-item]')
    if (savedItem && !active) {
      const list = savedItem.parentElement
      const focus = (savedItem.nextElementSibling ?? savedItem.previousElementSibling)?.querySelector('button')
      savedItem.remove()
      if (!list.children.length) {
        list.hidden = true
        const empty = document.querySelector('[data-saved-empty]')
        empty.hidden = false
        empty.tabIndex = -1
        empty.focus({ preventScroll: true })
      } else focus?.focus({ preventScroll: true })
    }
  } catch (error) {
    status.textContent = error?.message || `Couldn’t update the ${interactionType}.`
  } finally {
    pendingInteractions.delete(key)
    button.removeAttribute('aria-disabled')
  }
}

const contentDialog = document.querySelector('[data-content-dialog]')
if (contentDialog) {
  let source
  let opener
  let busy = false

  async function fetchSection(url, selector) {
    const response = await fetch(url, { redirect: 'error' })
    if (!response.ok) throw new Error('Content unavailable')
    const markup = new DOMParser().parseFromString(await response.text(), 'text/html')
    const section = markup.querySelector(selector)
    if (!section) throw new Error('Content unavailable')
    return section
  }

  document.addEventListener('click', async event => {
    const link = event.target.closest('[data-content-action-link]')
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (busy) return
    const menu = link.closest('details')
    const status = menu.querySelector('[data-content-action-load-status]')
    status.textContent = ''
    busy = true
    try {
      const section = await fetchSection(link.href, '[data-content-action]')
      source = link.closest('article')
      opener = menu.querySelector('summary')
      menu.open = false
      contentDialog.replaceChildren(section)
      contentDialog.showModal()
      const field = contentDialog.querySelector('input[name="title"]') ?? writingField(contentDialog)
        ?? contentDialog.querySelector('[data-content-cancel]')
      field?.focus()
    } catch {
      status.textContent = 'Couldn’t open this form. Try again.'
    } finally {
      busy = false
    }
  })

  contentDialog.addEventListener('click', event => {
    if (!event.target.closest('[data-content-cancel]')) return
    event.preventDefault()
    if (!busy) contentDialog.close()
  })
  contentDialog.addEventListener('cancel', event => {
    if (busy) event.preventDefault()
  })
  contentDialog.addEventListener('close', () => opener?.focus({ preventScroll: true }))

  contentDialog.addEventListener('submit', async event => {
    event.preventDefault()
    if (busy) return
    const form = event.target
    const button = event.submitter
    const error = form.querySelector('[data-content-action-error]')
    const panel = source.closest('[data-replies-url]')
    if (panel && pending.has(panel)) {
      error.textContent = 'Wait for the current reply action to finish and try again.'
      return
    }
    if (panel) pending.add(panel)
    error.textContent = ''
    busy = true
    if (button) button.disabled = true
    let saved = false
    try {
      const response = await fetch(form.action, {
        method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(new FormData(form)), redirect: 'error',
      })
      if (!response.ok) {
        error.textContent = response.status === 400 ? (await response.json()).message : 'This content is unavailable or you no longer have permission.'
        return
      }
      saved = true
      const operation = form.dataset.contentOperation
      if (operation === 'quote') {
        const { url } = await response.json()
        showPostAction(source, 'Quote posted.', url, 'View quote')
        contentDialog.close()
        return
      }
      if (panel) {
        if (operation === 'delete') {
          for (const preview of document.querySelectorAll(`[data-portal-reply="${source.dataset.replyId}"]`)) {
            const entry = preview.closest('[data-portal-feed-event]') ?? preview.closest('.forum-topic-entry')
            entry?.remove()
          }
        }
        const order = panel.querySelector('.reply-sort select, input[name="order"]')?.value
        const focusedLeaf = operation === 'delete' && source.dataset.descendants === '0'
          && panel.querySelector('.reply-thread').dataset.replyFocus === source.id.slice(6)
        await refreshThread(panel, order, focusedLeaf ? '' : undefined)
        if (focusedLeaf && panel.id === 'replies') {
          const url = new URL(location.href)
          url.searchParams.delete('reply')
          url.hash = 'replies'
          history.replaceState(null, '', url)
        }
        const updated = document.getElementById(source.id)
        opener = updated?.querySelector('.content-options-header summary') ?? updated ?? threadTrigger(panel, '[data-open-replies]')
      } else if (source.hasAttribute('data-forum-topic') || source.hasAttribute('data-content-reload')) {
        location.reload()
      } else if (operation === 'delete') {
        if (location.pathname.toLowerCase().replace(/\/$/, '') === source.dataset.postUrl) {
          location.assign(source.dataset.deleteReturn ?? '/')
          return
        }
        source.closest('.post-with-replies').remove()
      } else {
        const questionBadge = '[data-designation="question"]'
        const wasQuestion = Boolean(source.querySelector(questionBadge))
        const updated = await fetchSection(source.dataset.postUrl, '[data-post-url]')
        for (const part of ['.feed-card-title-row', '.feed-card-meta-row', '.feed-card-body']) {
          source.querySelector(part).replaceWith(updated.querySelector(part))
        }
        const thread = source.closest('.post-with-replies').querySelector('[data-replies-url]')
        if (thread && !thread.hidden && wasQuestion !== Boolean(source.querySelector(questionBadge))) {
          await refreshThread(thread, thread.querySelector('.reply-sort select, input[name="order"]')?.value)
        }
        const titleSelector = '.forum-topic-title'
        const title = updated.ownerDocument.querySelector(titleSelector)
        const currentTitle = document.querySelector(titleSelector)
        if (title && currentTitle) {
          currentTitle.replaceWith(title)
          document.title = `${title.textContent} · Iveki`
        }
      }
      contentDialog.close()
    } catch {
      error.textContent = saved ? 'Change saved. Reload to see it.' : 'Couldn’t confirm the change. Reload before trying again.'
    } finally {
      busy = false
      if (button) button.disabled = false
      if (panel) pending.delete(panel)
    }
  })
}

async function submitFollow(form) {
  const account = form.dataset.followAccount
  const portal = form.dataset.followPortal
  const key = portal ? `portal/${portal}` : `account/${account}`
  if (pendingFollow.has(key)) return
  pendingFollow.add(key)
  const button = form.querySelector('button')
  const status = form.querySelector('[data-follow-status]')
  status.textContent = ''
  button.setAttribute('aria-disabled', 'true')
  try {
    const response = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' }, redirect: 'error' })
    if (!response.ok) throw new Error('Unable to update follow')
    const { following, allowed, followers, followsCreator, members, joinedPortals } = await response.json()
    const selector = portal ? `[data-follow-portal="${portal}"]` : `[data-follow-account="${account}"]`
    const [enter, leave] = portal ? ['Join', 'Leave'] : ['Follow', 'Unfollow']
    for (const control of document.querySelectorAll(selector)) {
      const toggle = control.querySelector('button')
      const label = `${following ? leave : enter} ${control.dataset.followName}`
      control.action = `${control.dataset.followPath}/${following ? 'unfollow' : 'follow'}`
      toggle.setAttribute('aria-pressed', String(following))
      toggle.setAttribute('aria-label', label)
      toggle.title = portal && following ? `Joined ${control.dataset.followName} · Leave portal` : label
      toggle.hidden = !allowed && !(portal && following)
      if (portal) toggle.disabled = !allowed
      const text = toggle.querySelector('[data-follow-label]')
      if (text) text.textContent = portal ? (following ? 'Joined' : 'Join') : (following ? 'Following' : 'Follow')
    }
    if (portal) {
      const preview = document.querySelector(`[data-preview-portal="${portal}"]`)
      if (preview) {
        preview.querySelector('[data-preview-member-count]').textContent = members
        preview.querySelector('[data-preview-member-label]').textContent = members === 1 ? 'member' : 'members'
      }
      const sidebarMembers = document.querySelector(`[data-home-portal-members="${portal}"]`)
      if (sidebarMembers) {
        const count = members.toLocaleString('en-US')
        sidebarMembers.querySelector('[data-home-portal-member-count]').textContent = count
        sidebarMembers.querySelector('[data-home-portal-member-label]').textContent = count + (members === 1 ? ' member' : ' members')
      }
      const joined = document.querySelector('[data-joined-portal-count]')
      if (joined && Number.isInteger(joinedPortals)) joined.textContent = joinedPortals.toLocaleString('en-US') + ' joined'
    } else {
      for (const topic of document.querySelectorAll(`[data-topic-author="${account}"]`)) {
        topic.toggleAttribute('data-followed-topic-author', following)
      }
      for (const preview of document.querySelectorAll(`[data-preview-account="${account}"]`)) {
        preview.querySelector('[data-preview-follower-count]').textContent = followers
        preview.querySelector('[data-preview-follower-label]').textContent = followers === 1 ? 'follower' : 'followers'
      }
    }
    const [entered, left] = portal ? ['Joined', 'Left'] : ['Now following', 'Unfollowed']
    const message = `${following ? entered : left} ${form.dataset.followName}.`
    const current = location.pathname.replace(/\/$/, '').toLowerCase()
    if (!portal && !following && document.querySelector('[data-members-following]')) {
      location.reload()
      return
    }
    const remove = portal && !following && (current === '/following/portals' || current === '/following')
    if (remove) {
      const feed = document.querySelector('.feed')
      const keepFollowed = current === '/following'
      const portalCards = `[data-portal-activity="${portal}"], [data-topic-portal="${portal}"]`
      const cards = feed.querySelectorAll(keepFollowed ? portalCards : `${portalCards}, [data-portal-trivia="${portal}"]`)
      for (const card of cards) {
        if (keepFollowed && (card.hasAttribute('data-topic-portal') ? card.hasAttribute('data-followed-topic-author') : followsCreator)) continue
        if (card.contains(document.activeElement)) feed.querySelector('.ui-tabs [aria-current]')?.focus({ preventScroll: true })
        card.remove()
      }
      const empty = feed.querySelector('[data-posts-empty]')
      empty.hidden = Boolean(feed.querySelector('[data-activity-list] > *'))
      if (!empty.hidden && feed.querySelector('.more')) empty.textContent = 'No activity on this page.'
      feed.querySelector('[data-portal-follow-status]').textContent = message
    } else status.textContent = message
    if (portal) document.dispatchEvent(new CustomEvent('iveki:portal-membership', { detail: { portal, following, message } }))
  } catch {
    status.textContent = portal ? 'Couldn’t update your portal membership. Try again.' : 'Couldn’t update your follow. Try again.'
  } finally {
    pendingFollow.delete(key)
    button.removeAttribute('aria-disabled')
  }
}

document.addEventListener('submit', async event => {
  const form = event.target
  if (form.matches('.engagement-form')) {
    event.preventDefault()
    await submitInteraction(form)
    return
  }
  if (form.matches('.inline-follow')) {
    event.preventDefault()
    await submitFollow(form)
    return
  }
  if (form.matches('[data-quick-reply-form]')) {
    event.preventDefault()
    const input = form.querySelector('input[name="body"]')
    const button = form.querySelector('button[type="submit"]')
    const status = form.querySelector('[data-quick-reply-status]')
    const panelId = form.dataset.quickReplyPanel
    const panel = panelId ? document.getElementById(panelId) : null
    const text = input?.value?.trim() || ''
    if (!text) return
    if (input) input.readOnly = true
    if (button) button.disabled = true
    if (status) status.textContent = ''
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form)),
        redirect: 'error',
      })
      if (response.status === 400) {
        if (status) status.textContent = (await response.json()).message
        input?.focus()
        return
      }
      if (response.status === 401 || response.status === 403) {
        if (status) status.textContent = response.status === 401 ? 'Sign in again to post your reply.' : 'You can’t post a reply right now.'
        return
      }
      if (!response.ok) throw new Error('Unable to post reply')
      const { id } = await response.json()
      form.reset()
      if (panel) {
        panel.hidden = false
        await refreshThread(panel)
        const reply = replyElement(id)
        if (reply) focusReply(reply)
      }
    } catch {
      if (status) status.textContent = 'Couldn’t post your reply. Try again.'
    } finally {
      if (input) input.readOnly = false
      if (button) button.disabled = false
    }
    return
  }
  if (!form.matches('.reply-form, .reply-sort')) return
  const panel = form.closest('[data-replies-url]')
  if (!panel) return
  event.preventDefault()
  if (pending.has(panel)) return
  pending.add(panel)
  const data = new FormData(form)
  const order = data.get('order')
  const field = writingField(form)
  const formStatus = form.querySelector('[data-reply-form-status]')
  const button = event.submitter
  const textarea = field instanceof HTMLTextAreaElement
  if (textarea) field.readOnly = true
  if (button) button.disabled = true
  if (formStatus) formStatus.textContent = ''
  showStatus(panel)
  let saved = false
  try {
    if (!field) {
      await refreshThread(panel, order)
      panel.querySelector('.reply-sort select')?.focus({ preventScroll: true })
      return
    }
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams(data),
      redirect: 'error',
    })
    if (response.status === 400) {
      formStatus.textContent = (await response.json()).message
      field.focus()
      return
    }
    if (response.status === 401 || response.status === 403) {
      formStatus.textContent = response.status === 401 ? 'Sign in again to post your reply.' : 'You can’t post a reply right now.'
      return
    }
    if (response.status === 404) {
      formStatus.textContent = 'This post or parent reply is no longer available.'
      return
    }
    if (!response.ok) throw new Error('Unable to confirm reply')
    saved = true
    const { id } = await response.json()
    form.reset()
    closeComposer(form, panel)
    await refreshThread(panel, order)
    let reply = replyElement(id)
    if (!reply) {
      await refreshThread(panel, order, id)
      reply = replyElement(id)
      if (reply) focusReply(reply)
    }
    if (reply?.hidden) revealReply(reply)
    showStatus(panel, 'Reply posted.', true)
  } catch {
    if (saved) showStatus(panel, 'Reply posted. Reload to see it.')
    else if (formStatus) formStatus.textContent = 'Couldn’t confirm your reply was posted. Check the thread before trying again.'
    else showStatus(panel, 'Couldn’t load that reply order. Try again.')
  } finally {
    pending.delete(panel)
    if (textarea) field.readOnly = false
    if (button) button.disabled = false
  }
})

document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#c-"]')
  if (!link) return
  const targetId = link.getAttribute('href').slice(1)
  const target = document.getElementById(targetId)
  const drawer = target?.closest('details[data-content-sources]')
  if (drawer && !drawer.open) drawer.open = true
})

document.addEventListener('keydown', event => {
  const menu = event.target.closest('.content-options[open]')
  if (event.key !== 'Escape' || !menu) return
  event.preventDefault()
  menu.open = false
  menu.querySelector('summary').focus()
})
