const menu = document.querySelector('[data-notification-menu]')
const bell = menu.querySelector('summary')
const count = menu.querySelector('[data-notification-count]')
const markRead = menu.querySelector('[data-mark-notifications-read]')
const results = menu.querySelector('[data-recent-notifications]')
const status = menu.querySelector('[data-notification-status]')
let pending = false

function showUnread(unread) {
  count.textContent = unread
  count.hidden = unread === 0
  bell.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications')
  if (!unread && markRead.contains(document.activeElement)) bell.focus({ preventScroll: true })
  markRead.hidden = unread === 0
}

async function updateInbox(marking = false) {
  if (pending) return
  pending = true
  status.textContent = !marking && !results.firstChild ? 'Loading notifications…' : ''
  const button = markRead.querySelector('button')
  button.setAttribute('aria-disabled', 'true')
  results.setAttribute('aria-busy', 'true')
  try {
    const response = await fetch(marking ? markRead.action : results.dataset.recentNotifications, {
      method: marking ? 'POST' : 'GET', headers: { Accept: 'application/json' }, redirect: 'error',
    })
    if (!response.ok) throw new Error()
    const { unread, markup } = await response.json()
    if (marking) {
      for (const row of document.querySelectorAll('.notification-item[data-unread]')) {
        row.removeAttribute('data-unread')
        row.querySelector('[data-notification-unread]')?.remove()
      }
      const fullInbox = document.querySelector('[data-clear-read-notifications]')
      if (fullInbox) {
        if (!unread) document.querySelector('#main [data-mark-notifications-read]').hidden = true
        if (document.querySelector('#main .notification-item')) fullInbox.hidden = false
      }
    } else {
      results.innerHTML = markup
    }
    status.textContent = ''
    showUnread(unread)
  } catch {
    status.textContent = marking ? 'Couldn’t mark notifications as read.' : 'Couldn’t load notifications. Close and reopen to retry.'
  } finally {
    results.removeAttribute('aria-busy')
    button.removeAttribute('aria-disabled')
    pending = false
  }
}

menu.addEventListener('toggle', () => {
  if (menu.open) void updateInbox()
})
markRead.addEventListener('submit', event => {
  event.preventDefault()
  void updateInbox(true)
})
