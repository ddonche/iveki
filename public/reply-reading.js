import { jumpToUnreadReply } from './replies.js'

const selector = '[data-unread-reply] .reply-author'
const timers = new Map()
const batches = new Map()
const saved = new Set()

function updateThread(path, ids) {
  for (const thread of document.querySelectorAll('[data-read-replies]')) {
    if (thread.dataset.readReplies !== path) continue
    let read = 0
    for (const row of thread.querySelectorAll('[data-unread-reply]')) {
      if (!ids.has(row.dataset.unreadReply)) continue
      row.removeAttribute('data-unread-reply')
      read++
    }
    const remaining = Number(thread.dataset.unreadCount || 0) - read
    thread.dataset.unreadCount = Math.max(0, remaining)
    if (remaining <= 0) thread.querySelector('[data-jump-unread]')?.setAttribute('hidden', '')
  }
}

function flush(path, batch) {
  if (batch.sending) return batch.sending
  if (!batch.pending.size) return
  const ids = new Set([...batch.pending].slice(0, 100))
  for (const id of ids) batch.pending.delete(id)
  const body = new URLSearchParams([...ids].map(id => ['reply', id]))
  batch.sending = fetch(path, { method: 'POST', body, keepalive: true, signal: AbortSignal.timeout(3500) })
    .then(response => {
      if (response.status === 204) {
        for (const id of ids) saved.add(id)
        updateThread(path, ids)
      } else if (response.status >= 500) {
        for (const id of ids) batch.pending.add(id)
      }
    })
    .catch(() => { for (const id of ids) batch.pending.add(id) })
    .finally(() => {
      batch.sending = null
      if (batch.pending.size) schedule(path, batch)
    })
  return batch.sending
}

function schedule(path, batch) {
  clearTimeout(batch.timer)
  batch.timer = setTimeout(() => flush(path, batch), 300)
}

const screen = new IntersectionObserver(entries => {
  for (const { target, intersectionRatio } of entries) {
    clearTimeout(timers.get(target))
    timers.delete(target)
    if (intersectionRatio < .6 || document.hidden) continue
    timers.set(target, setTimeout(() => {
      timers.delete(target)
      const row = target.closest('[data-unread-reply]')
      const thread = row?.closest('[data-read-replies]')
      if (document.hidden || !target.isConnected || !target.getClientRects().length || !thread) return
      screen.unobserve(target)
      const path = thread.dataset.readReplies
      const batch = batches.get(path) ?? { pending: new Set() }
      batches.set(path, batch)
      batch.pending.add(row.dataset.unreadReply)
      schedule(path, batch)
    }, 500))
  }
}, { threshold: .6, rootMargin: '-104px 0px 0px' })

function observe(root) {
  const targets = [...root.querySelectorAll(selector)]
  if (root instanceof Element && root.matches(selector)) targets.push(root)
  for (const target of targets) {
    const row = target.closest('[data-unread-reply]')
    if (!saved.has(row.dataset.unreadReply)) screen.observe(target)
  }
}

observe(document)
new MutationObserver(records => {
  for (const record of records) {
    for (const node of record.addedNodes) if (node instanceof Element) observe(node)
    for (const node of record.removedNodes) if (node instanceof Element) {
      const targets = node.matches(selector) ? [node] : node.querySelectorAll(selector)
      for (const target of targets) {
        if (target.isConnected) continue
        screen.unobserve(target)
        clearTimeout(timers.get(target))
        timers.delete(target)
      }
    }
  }
}).observe(document.querySelector('main'), { childList: true, subtree: true })

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    return
  }
  for (const target of document.querySelectorAll(selector)) screen.unobserve(target)
  observe(document)
})

document.addEventListener('click', async event => {
  const link = event.target.closest('[data-jump-unread]')
  if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const thread = link.closest('[data-read-replies]')
  const path = thread.dataset.readReplies
  const batch = batches.get(path)
  event.preventDefault()
  try {
    if (batch) await flush(path, batch)
    const response = await fetch(link.href, { headers: { Accept: 'application/json' } })
    if (!response.ok) throw new Error('Unable to find unread replies')
    const { id, href } = await response.json()
    if (id) jumpToUnreadReply(thread.closest('[data-replies-url]'), id, href)
    else {
      const heading = thread.querySelector('.reply-thread-header')
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
      link.hidden = true
    }
  } catch {
    location.assign(link.href)
  }
})
