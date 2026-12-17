(() => {
  const dialog = document.querySelector('[data-flag-dialog]')
  const form = dialog?.querySelector('[data-flag-form]')
  const quoteField = form?.querySelector('[data-flag-quote-field]')
  const quoteInput = quoteField?.querySelector('textarea')
  const statusEl = form?.querySelector('[data-flag-status]')
  const submitBtn = form?.querySelector('[data-flag-submit]')

  function syncQuoteVisibility() {
    if (!form || !quoteField || !quoteInput) return
    const selected = form.querySelector('input[name="flagCode"]:checked')
    const needsQuote = selected?.dataset.requiresQuote === '1'
    quoteField.hidden = !needsQuote
    quoteInput.required = Boolean(needsQuote)
    if (!needsQuote) quoteInput.value = ''
  }

  function selectClassTab(classId) {
    if (!form) return
    const tabs = [...form.querySelectorAll('[data-flag-class-tab]')]
    const panels = [...form.querySelectorAll('[data-flag-class-panel]')]
    const targetId = classId || tabs[0]?.dataset.flagClassTab
    for (const tab of tabs) {
      const active = tab.dataset.flagClassTab === targetId
      tab.classList.toggle('is-active', active)
      tab.setAttribute('aria-selected', active ? 'true' : 'false')
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.flagClassPanel !== targetId
    }
    const checked = form.querySelector('input[name="flagCode"]:checked')
    if (checked && checked.closest('[data-flag-class-panel]')?.hidden) {
      checked.checked = false
      syncQuoteVisibility()
    }
  }

  function openFlagDialog(contentId) {
    if (!dialog || !form || !contentId) return
    form.reset()
    form.action = `/content/${encodeURIComponent(contentId)}/flags`
    if (statusEl) {
      statusEl.textContent = ''
      statusEl.removeAttribute('data-tone')
    }
    selectClassTab()
    syncQuoteVisibility()
    dialog.showModal()
  }

  if (form) {
    form.addEventListener('change', event => {
      if (event.target?.name === 'flagCode') syncQuoteVisibility()
    })

    form.addEventListener('submit', async event => {
      event.preventDefault()
      if (!form.action) return
      if (submitBtn) submitBtn.disabled = true
      if (statusEl) {
        statusEl.textContent = 'Submitting…'
        statusEl.removeAttribute('data-tone')
      }
      try {
        const body = new URLSearchParams(new FormData(form))
        const response = await fetch(form.action, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body,
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok || data.ok === false) {
          if (statusEl) {
            statusEl.textContent = data.error || 'Could not submit flag.'
            statusEl.dataset.tone = 'error'
          }
          return
        }
        if (data.duplicate) {
          if (statusEl) {
            statusEl.textContent = data.message || 'Already flagged (duplicates do not count).'
            statusEl.dataset.tone = 'info'
          }
          return
        }
        dialog.close()
        window.location.reload()
      } catch {
        if (statusEl) {
          statusEl.textContent = 'Network error. Please try again.'
          statusEl.dataset.tone = 'error'
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false
      }
    })
  }

  function closeFlagDrawers(exceptId = null) {
    for (const drawer of document.querySelectorAll('[data-flag-discussion-drawer]')) {
      if (drawer.hidden) continue
      const id = drawer.dataset.flagDiscussionDrawer
      if (exceptId && id === exceptId) continue
      drawer.hidden = true
      const toggle = document.querySelector(`[data-flag-discussion-toggle="${CSS.escape(id)}"]`)
      toggle?.setAttribute('aria-expanded', 'false')
    }
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeFlagDrawers()
  })

  document.addEventListener('click', async event => {
    const classTab = event.target.closest?.('[data-flag-class-tab]')
    if (classTab && form?.contains(classTab)) {
      event.preventDefault()
      selectClassTab(classTab.dataset.flagClassTab)
      return
    }

    const closeBtn = event.target.closest?.('[data-close-flag-dialog]')
    if (closeBtn && dialog?.open) {
      dialog.close()
      return
    }

    const closeDrawerBtn = event.target.closest?.('[data-close-flag-drawer]')
    if (closeDrawerBtn) {
      event.preventDefault()
      closeFlagDrawers()
      return
    }

    const trigger = event.target.closest?.('[data-flag-trigger]')
    if (trigger) {
      event.preventDefault()
      closeFlagDrawers()
      openFlagDialog(trigger.dataset.flagTrigger)
      return
    }

    const toggle = event.target.closest?.('[data-flag-discussion-toggle]')
    if (toggle) {
      event.preventDefault()
      const contentId = toggle.dataset.flagDiscussionToggle
      const url = toggle.dataset.flagDiscussionUrl || `/content/${encodeURIComponent(contentId)}/flags?partial=1`
      const drawer = document.querySelector(`[data-flag-discussion-drawer="${CSS.escape(contentId)}"]`)
      if (!drawer) return
      const opening = drawer.hidden
      if (opening) closeFlagDrawers(contentId)
      toggle.setAttribute('aria-expanded', opening ? 'true' : 'false')
      drawer.hidden = !opening
      if (opening && !drawer.dataset.loaded) {
        drawer.innerHTML = '<p class="muted flag-discussion-loading">Loading moderator discussion…</p>'
        try {
          const res = await fetch(url, { headers: { Accept: 'text/html' } })
          if (!res.ok) throw new Error('Could not load discussion.')
          drawer.innerHTML = await res.text()
          drawer.dataset.loaded = '1'
        } catch (err) {
          drawer.innerHTML = `<p class="form-error" role="alert">${err.message || 'Could not load discussion.'}</p>`
        }
      }
      return
    }

    // Click outside an open inline moderator discussion drawer closes it
    if (!event.target.closest?.('[data-flag-discussion-drawer]')) {
      closeFlagDrawers()
    }
  })

  document.addEventListener('submit', async event => {
    const panelForm = event.target.closest?.('[data-flag-panel-form]')
    if (!panelForm) return
    const drawer = panelForm.closest('[data-flag-discussion-drawer]')
    if (!drawer) return
    event.preventDefault()
    const submitter = panelForm.querySelector('button[type="submit"], button:not([type])')
    if (submitter) submitter.disabled = true
    try {
      const body = new URLSearchParams(new FormData(panelForm))
      const res = await fetch(panelForm.action, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'X-Flag-Partial': '1',
        },
        body,
      })
      const text = await res.text()
      if (!res.ok) {
        let errEl = panelForm.querySelector('.form-error')
        if (!errEl) {
          errEl = document.createElement('p')
          errEl.className = 'form-error'
          errEl.setAttribute('role', 'alert')
          panelForm.appendChild(errEl)
        }
        errEl.textContent = text || 'Action failed.'
        return
      }
      // If a dispute or review changed top-level flag count or Disputed badge, reload cleanly;
      // for plain discussion replies, swap inline immediately!
      if (/\/flags\/[^/]+\/(dispute|review|fix|concede)$/.test(panelForm.action)) {
        window.location.reload()
        return
      }
      drawer.innerHTML = text
      drawer.dataset.loaded = '1'
    } catch {
      // fall back to full page if network fails
    } finally {
      if (submitter) submitter.disabled = false
    }
  })
})()
