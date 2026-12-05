import { uuidPattern } from './links.js'

export function createWikiLinkPicker(dialog, resetError) {
  const tabs = [...dialog.querySelectorAll('[role=tab]')]
  const panels = tabs.map(tab => dialog.querySelector('#' + tab.getAttribute('aria-controls')))
  const query = dialog.querySelector('[name=articleQuery]')
  const status = dialog.querySelector('[data-wiki-link-status]')
  const results = dialog.querySelector('.editor-wiki-results')
  const template = dialog.querySelector('[data-wiki-link-result]')
  let selection
  let searched
  let delay
  let request

  function showSelection() {
    status.textContent = selection ? `Selected ${selection.title} · ${selection.scope}` : ''
  }

  function stopSearch() {
    clearTimeout(delay)
    request?.abort()
  }

  async function search(params = new URLSearchParams({ q: query.value.trim() })) {
    stopSearch()
    searched = true
    const controller = new AbortController()
    request = controller
    results.replaceChildren()
    status.textContent = 'Searching…'
    try {
      const response = await fetch('/wiki/articles/link-targets?' + params, { signal: controller.signal, redirect: 'error' })
      if (!response.ok) throw new Error('Wiki search failed')
      const items = await response.json()
      if (controller.signal.aborted) return
      if (params.has('current')) selection = items[0]
      for (const item of items) {
        const row = template.content.firstElementChild.cloneNode(true)
        const button = row.querySelector('button')
        button.querySelector('span').textContent = item.title
        button.querySelector('small').textContent = item.scope
        button.setAttribute('aria-pressed', String(selection?.href === item.href))
        button.addEventListener('click', () => {
          selection = item
          for (const result of results.querySelectorAll('button')) result.setAttribute('aria-pressed', String(result === button))
          resetError()
          showSelection()
        })
        results.append(row)
      }
      if (selection) showSelection()
      else if (items.length) status.textContent = items.length === 1 ? '1 article found.' : `${items.length} articles found.`
      else status.textContent = params.has('current') ? 'This article is unavailable. Search for another article.' : 'No matching articles.'
      if (selection && !items.length) status.textContent += '. No matches for this search.'
    } catch {
      if (!controller.signal.aborted) status.textContent = 'Wiki search is unavailable. Try again.'
    }
  }

  function activate(index) {
    for (const [i, tab] of tabs.entries()) {
      tab.setAttribute('aria-selected', String(i === index))
      tab.tabIndex = i === index ? 0 : -1
      panels[i].hidden = i !== index
    }
    resetError()
  }

  for (const [index, tab] of tabs.entries()) {
    function chooseTab(target) {
      activate(target)
      tabs[target].focus()
      if (target === 1 && !searched) void search()
    }
    tab.addEventListener('click', () => chooseTab(index))
    tab.addEventListener('keydown', event => {
      const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key]
      if (next === undefined) return
      event.preventDefault()
      chooseTab(next)
    })
  }
  query.addEventListener('input', () => {
    stopSearch()
    results.replaceChildren()
    resetError()
    delay = setTimeout(search, 200)
  })
  query.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    void search()
  })

  return {
    reset(href) {
      searched = false
      selection = undefined
      query.value = ''
      results.replaceChildren()
      status.textContent = ''
      const id = href.startsWith('/article/') ? href.slice('/article/'.length) : ''
      const isWiki = uuidPattern.test(id)
      activate(isWiki ? 1 : 0)
      if (isWiki) void search(new URLSearchParams({ current: id }))
      return isWiki ? query : null
    },
    get active() { return !panels[1].hidden },
    get selection() { return selection },
    query,
    stopSearch,
  }
}
