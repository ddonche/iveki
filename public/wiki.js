import './help.js'

const smallEdit = document.querySelector('[data-small-edit]')
if (smallEdit) {
  const key = 'iveki.wikiSmallEdit'
  try { smallEdit.checked = localStorage.getItem(key) === 'yes' } catch { /* Private windows can refuse. */ }
  smallEdit.addEventListener('change', () => { try { localStorage.setItem(key, smallEdit.checked ? 'yes' : 'no') } catch { /* As above. */ } })
}

for (const picker of document.querySelectorAll('[data-wiki-category-fields]')) {
  const main = picker.querySelector('[name="categoryId"]')
  const sub = picker.querySelector('[name="subcategoryId"]')
  const groups = [...sub.querySelectorAll('optgroup')]
  function filter() {
    for (const group of groups) group.hidden = group.disabled = group.dataset.rootId !== main.value
    if (sub.selectedOptions[0]?.closest('optgroup')?.disabled) sub.value = ''
    sub.disabled = groups.every(group => group.disabled)
  }
  main.addEventListener('change', filter)
  filter()
}

function setupArticlePattern(box, syncRows) {
  const prefix = 'pattern.' + box.dataset.slot + '.'
  const named = field => '[name="' + prefix + field + '"]'
  const remove = box.querySelector('[data-remove-pattern]')
  const facts = box.querySelector('[data-infobox-facts]')
  const addFact = box.querySelector('[data-infobox-add-fact]')
  const template = box.querySelector('[data-infobox-fact-template]')
  const imageId = box.querySelector(named('infoboxImageId'))
  const alt = box.querySelector(named('infoboxImageAlt'))
  const file = box.querySelector('[data-infobox-file]')
  const pickImage = box.querySelector('[data-infobox-pick-image]')
  const picker = box.querySelector(named('infoboxPattern'))
  const pickLabel = box.querySelector('[data-infobox-pick-label]')
  const removeImage = box.querySelector('[data-infobox-remove-image]')
  const imageFields = box.querySelector('[data-infobox-image-fields]')
  const preview = box.querySelector('[data-infobox-preview]')
  const status = box.querySelector('[data-infobox-status]')
  let uploading = false

  function syncFacts() {
    addFact.disabled = facts.childElementCount >= Number(box.dataset.maxFacts)
  }

  function setImage(url, text) {
    imageId.value = url.split('/').at(-1)
    alt.value = preview.alt = text
    imageFields.hidden = removeImage.hidden = !url
    if (url) preview.src = url
    else preview.removeAttribute('src')
    pickLabel.textContent = url ? 'Replace image' : 'Add image'
  }

  addFact.addEventListener('click', () => {
    const row = template.content.cloneNode(true)
    for (const field of row.querySelectorAll('[name]')) field.name = field.name.replace('pattern.slot.', prefix)
    facts.append(row)
    syncFacts()
    facts.lastElementChild.querySelector('input').focus()
  })
  facts.addEventListener('click', event => {
    const row = event.target.closest('[data-infobox-remove-fact]')?.closest('[data-infobox-fact]')
    if (!row) return
    const next = row.nextElementSibling ?? row.previousElementSibling
    row.remove()
    syncFacts()
    const nextField = next?.querySelector('input') ?? addFact
    nextField.focus()
  })
  pickImage.addEventListener('click', () => file.click())
  removeImage.addEventListener('click', () => {
    setImage('', '')
    status.textContent = ''
    pickImage.focus()
  })
  alt.addEventListener('input', () => { preview.alt = alt.value })
  file.addEventListener('change', async () => {
    const selected = file.files[0]
    file.value = ''
    if (!selected || uploading) return
    uploading = pickImage.disabled = removeImage.disabled = remove.disabled = picker.disabled = true
    box.dataset.uploading = ""
    status.textContent = ''
    try {
      const { prepareEditorImage, uploadEditorImage } = await import('./image-crop.js')
      const prepared = await prepareEditorImage(selected)
      if (!prepared) return
      status.textContent = 'Uploading image…'
      const url = await uploadEditorImage(prepared, box.dataset.uploadMode)
      setImage(url, selected.name.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').slice(0, alt.maxLength))
      status.textContent = 'Image added.'
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'Image upload failed. Try again.' : error.message || 'Image upload failed. Try again.'
    } finally {
      uploading = pickImage.disabled = removeImage.disabled = remove.disabled = picker.disabled = false
      delete box.dataset.uploading
    }
  })
  syncFacts()

  const search = box.querySelector('[data-pattern-search]')
  const disclosure = box.querySelector('[data-pattern-picker]')
  const summaryName = box.querySelector('[data-pattern-row-name]')
  const summaryPlacement = box.querySelector('[data-pattern-row-placement]')
  const pickerLabel = box.querySelector('[data-pattern-picker-label]')
  const searchStatus = box.querySelector('[data-pattern-search-status]')
  const patternValues = box.querySelector('[data-pattern-values]')
  const valueTemplate = box.closest('[data-article-patterns]').querySelector('[data-pattern-value-template]')
  const imageInputs = box.querySelector('[data-infobox-image-inputs]')
  const legacy = box.querySelector('[data-infobox-legacy]')
  const choices = new Map()
  let selected = picker.value
  let timer
  let pendingSearch
  let loaded = false

  if (selected && selected !== 'legacy') {
    choices.set(selected, {
      option: picker.selectedOptions[0],
      name: summaryName.textContent,
      placement: summaryPlacement.textContent,
      hasImage: picker.dataset.patternImage === 'yes',
      fields: [...patternValues.querySelectorAll('label')].map(label => label.textContent),
      fieldHelp: [...patternValues.querySelectorAll('[data-help-tooltip]')].map(help => help.textContent),
      values: [],
    })
  }

  async function searchPatterns() {
    pendingSearch?.abort()
    pendingSearch = new AbortController()
    const signal = pendingSearch.signal
    const params = new URLSearchParams({ portal: box.dataset.patternPortal, q: search.value })
    try {
      const response = await fetch(`/wiki/patterns/options?${params}`, { signal, headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error()
      const items = await response.json()
      if (signal.aborted) return
      const visibleOptions = [picker.options[0], ...Array.from(picker.options).filter(option => option.value === 'legacy')]
      const current = choices.get(selected)?.option
      if (current) visibleOptions.push(current)
      for (const { address, name, fields, fieldHelp, orientation, hasImage, portalName } of items) {
        if (!choices.has(address)) {
          const placement = orientation === 'horizontal' ? 'Below article' : 'Beside article'
          choices.set(address, { name, placement, option: new Option(`${name} · ${portalName}`, address), fields, fieldHelp, hasImage, values: [] })
        }
        if (address !== selected) visibleOptions.push(choices.get(address).option)
      }
      picker.replaceChildren(...visibleOptions)
      picker.value = selected
      loaded = true
      searchStatus.textContent = items.length ? '' : 'No matching patterns.'
    } catch {
      if (!signal.aborted) searchStatus.textContent = 'Could not load patterns.'
    } finally {
      if (pendingSearch?.signal === signal) pendingSearch = undefined
    }
  }

  picker.addEventListener('change', () => {
    const previous = choices.get(selected)
    if (previous) previous.values = [...patternValues.querySelectorAll('input')].map(field => field.value)
    const priorFacts = selected === 'legacy'
      ? [...facts.children].map(row => [row.querySelector(named('infoboxLabel')).value, row.querySelector(named('infoboxValue')).value])
      : previous?.fields.map((label, index) => [label, previous.values[index]]) ?? []
    const priorValues = new Map(priorFacts.map(([label, value]) => [label.trim().toLowerCase(), value]))
    selected = picker.value
    const next = choices.get(selected)
    summaryName.textContent = next?.name ?? 'Custom infobox'
    summaryPlacement.textContent = next?.placement ?? 'Beside article'
    pickerLabel.textContent = 'Change pattern'
    disclosure.open = false
    legacy.hidden = legacy.disabled = selected !== 'legacy'
    imageInputs.hidden = imageInputs.disabled = selected !== 'legacy' && !next?.hasImage
    patternValues.replaceChildren(...(next?.fields ?? []).map((text, index) => {
      const field = valueTemplate.content.firstElementChild.cloneNode(true)
      const label = field.querySelector('label')
      const input = field.querySelector('input')
      label.textContent = text
      input.id = label.htmlFor = prefix + 'value.' + index
      input.name = prefix + 'infoboxValue'
      input.value = next.values[index] ?? priorValues.get(text.toLowerCase()) ?? ''
      const help = next.fieldHelp?.[index]
      if (help) {
        const button = field.querySelector('[data-help-button]')
        const tooltip = field.querySelector('[data-help-tooltip]')
        tooltip.id = prefix + 'help.' + index
        tooltip.textContent = help
        button.hidden = false
        button.setAttribute('aria-label', 'Help for ' + text)
        button.setAttribute('aria-describedby', tooltip.id)
        input.setAttribute('aria-describedby', tooltip.id)
      }
      return field
    }))
    const nextField = patternValues.querySelector('input') ?? pickImage
    nextField.focus()
  })
  search.addEventListener('input', () => {
    clearTimeout(timer)
    pendingSearch?.abort()
    timer = setTimeout(searchPatterns, 200)
  })
  function loadChoices() {
    if (box.open && disclosure.open && !loaded && !pendingSearch) void searchPatterns()
  }
  box.addEventListener('toggle', loadChoices)
  disclosure.addEventListener('toggle', loadChoices)
  loadChoices()
  remove.addEventListener('click', () => {
    pendingSearch?.abort()
    clearTimeout(timer)
    const neighbor = box.nextElementSibling ?? box.previousElementSibling
    const focus = neighbor?.querySelector('summary') ?? box.closest('[data-article-patterns]').querySelector('[data-add-pattern]')
    box.remove()
    syncRows()
    focus.focus()
  })
  for (const button of box.querySelectorAll('[data-move-pattern]')) {
    button.addEventListener('click', () => {
      if (button.dataset.movePattern === 'up') box.previousElementSibling.before(box)
      else box.nextElementSibling.after(box)
      syncRows()
      box.querySelector('summary').focus()
    })
  }
}

for (const panel of document.querySelectorAll('[data-article-patterns]')) {
  const list = panel.querySelector('[data-pattern-list]')
  const add = panel.querySelector('[data-add-pattern]')
  const template = panel.querySelector('[data-article-pattern-template]')
  let nextSlot = Math.max(-1, ...Array.from(list.children, box => Number(box.dataset.slot))) + 1
  function syncRows() {
    add.disabled = list.childElementCount >= Number(panel.dataset.limit)
    for (const box of list.children) {
      box.querySelector('[data-move-pattern="up"]').disabled = !box.previousElementSibling
      box.querySelector('[data-move-pattern="down"]').disabled = !box.nextElementSibling
    }
  }

  for (const box of list.children) setupArticlePattern(box, syncRows)
  add.addEventListener('click', () => {
    const box = template.content.firstElementChild.cloneNode(true)
    const slot = String(nextSlot++)
    box.dataset.slot = slot
    for (const field of box.querySelectorAll('[name^="pattern.slot."]')) {
      field.name = field.name.replace('pattern.slot.', 'pattern.' + slot + '.')
    }
    box.querySelector('[name="articlePatternSlot"]').value = slot
    box.open = true
    list.append(box)
    setupArticlePattern(box, syncRows)
    syncRows()
    box.querySelector('[data-pattern-search]').focus()
  })
  panel.closest('form').addEventListener('submit', event => {
    const pending = list.querySelector('[data-uploading]')
    if (!pending) return
    event.preventDefault()
    pending.open = true
    pending.querySelector('[data-infobox-status]').textContent = 'Wait for the pattern image to finish uploading.'
  })
  syncRows()
}

function parseBulkPatternLines(raw) {
  const entries = []
  for (const rawLine of String(raw ?? '').split(/\r?\n/)) {
    let line = rawLine.trim()
    if (!line) continue
    if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(line)) continue
    let label = ''
    let help = ''
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line.slice(1, -1).split('|').map(cell => cell.trim())
      label = cells[0] ?? ''
      help = cells.slice(1).join(' | ').trim()
      if (/^(?:field|field name|field label|label|property|attribute)$/i.test(label)
        && /^(?:description|helper text|help|notes?|meaning|example)$/i.test(help)) continue
    } else if (line.includes('\t')) {
      const tab = line.indexOf('\t')
      label = line.slice(0, tab).trim()
      help = line.slice(tab + 1).replace(/\t+/g, ' ').trim()
      if (/^(?:field|field name|field label|label|property|attribute)$/i.test(label)
        && /^(?:description|helper text|help|notes?|meaning|example)$/i.test(help)) continue
    } else {
      line = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '')
      const colon = line.indexOf(':')
      if (colon > 0) {
        label = line.slice(0, colon).trim()
        help = line.slice(colon + 1).trim()
      } else {
        label = line
      }
    }
    label = label.replace(/^\*\*|\*\*$/g, '').trim()
    help = help.trim()
    if (label) entries.push([label, help])
  }
  return entries
}

export function setupPatternBuilders(root = document) {
  for (const form of root.querySelectorAll('[data-pattern-builder]')) {
    if (form.dataset.patternBuilderReady) continue
    form.dataset.patternBuilderReady = '1'
    const fields = form.querySelector('[data-pattern-fields]')
    const template = form.querySelector('[data-pattern-field-template]')
    const add = form.querySelector('[data-add-field]')
    const bulkInput = form.querySelector('[data-pattern-bulk-input]')
    const bulkApply = form.querySelector('[data-pattern-bulk-apply]')
    const bulkStatus = form.querySelector('[data-pattern-bulk-status]')
    const maxFields = Number(form.dataset.maxFields || 24)

    function syncFields() {
      const rows = [...fields.children]
      add.disabled = rows.length >= maxFields
      for (const [index, row] of rows.entries()) {
        row.querySelector('[data-move-field=up]').disabled = index === 0
        row.querySelector('[data-move-field=down]').disabled = index === rows.length - 1
        row.querySelector('[data-remove-field]').disabled = rows.length < 2
      }
    }

    function appendParsedFields(raw) {
      const parsed = parseBulkPatternLines(raw)
      if (!parsed.length) {
        if (bulkStatus) bulkStatus.textContent = 'Paste at least one line (e.g. Title: helper text or Tab-separated).'
        return 0
      }
      const existingRows = [...fields.children]
      const keptRows = existingRows.filter(row => {
        const label = row.querySelector('[name="fieldLabel"]')?.value.trim()
        const help = row.querySelector('[name="fieldHelp"]')?.value.trim()
        return Boolean(label || help)
      })
      const existingLabels = new Set(keptRows.map(row => row.querySelector('[name="fieldLabel"]')?.value.trim().toLowerCase()))
      const remaining = Math.max(0, maxFields - keptRows.length)
      const unique = []
      for (const [label, help] of parsed) {
        const key = label.toLowerCase()
        if (existingLabels.has(key)) continue
        existingLabels.add(key)
        unique.push([label, help])
      }
      const toAdd = unique.slice(0, remaining)
      if (!keptRows.length && toAdd.length) fields.replaceChildren()
      else {
        for (const row of existingRows) {
          if (!keptRows.includes(row)) row.remove()
        }
      }
      for (const [label, help] of toAdd) {
        const fragment = template.content.cloneNode(true)
        const labelInput = fragment.querySelector('[name="fieldLabel"]')
        const helpInput = fragment.querySelector('[name="fieldHelp"]')
        if (labelInput) labelInput.value = label.slice(0, Number(labelInput.maxLength) || 80)
        if (helpInput) helpInput.value = help.slice(0, Number(helpInput.maxLength) || 240)
        fields.append(fragment)
      }
      if (!fields.children.length) fields.append(template.content.cloneNode(true))
      syncFields()
      if (bulkStatus) {
        bulkStatus.textContent = unique.length > toAdd.length
          ? `Filled ${toAdd.length} fields (reached the ${maxFields}-field limit; ${unique.length - toAdd.length} skipped).`
          : `Filled ${toAdd.length} ${toAdd.length === 1 ? 'field' : 'fields'}.`
      }
      return toAdd.length
    }

    bulkApply?.addEventListener('click', () => {
      if (!bulkInput) return
      const added = appendParsedFields(bulkInput.value)
      if (added > 0) bulkInput.value = ''
    })

    add.addEventListener('click', () => {
      fields.append(template.content.cloneNode(true))
      syncFields()
      fields.lastElementChild.querySelector('input').focus()
    })
    fields.addEventListener('paste', event => {
      if (event.target?.name !== 'fieldLabel') return
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (!/[\r\n\t]/.test(text)) return
      event.preventDefault()
      appendParsedFields(text)
    })
    fields.addEventListener('click', event => {
      const button = event.target.closest('[data-move-field], [data-remove-field]')
      if (!button) return
      const row = button.closest('[data-pattern-field]')
      const before = row.previousElementSibling
      const after = row.nextElementSibling
      if (button.dataset.moveField === 'up' && before) before.before(row)
      else if (button.dataset.moveField === 'down' && after) after.after(row)
      else if (button.hasAttribute('data-remove-field')) row.remove()
      syncFields()
      const focusRow = row.isConnected ? row : after ?? before
      focusRow?.querySelector('input').focus()
    })
    syncFields()
  }
}

setupPatternBuilders()

for (const picker of document.querySelectorAll('[data-wiki-subject-picker]')) {
  const idField = picker.querySelector('[data-subject-id]')
  const selectedBox = picker.querySelector('[data-subject-selected]')
  const selectedName = picker.querySelector('[data-subject-selected-name]')
  const selectedDesc = picker.querySelector('[data-subject-selected-desc]')
  const clearButton = picker.querySelector('[data-subject-clear]')
  const searchWrap = picker.querySelector('[data-subject-search-wrap]')
  const input = picker.querySelector('[data-subject-input]')
  const useTitleButton = picker.querySelector('[data-subject-use-title]')
  const suggestions = picker.querySelector('[data-subject-suggestions]')
  const status = picker.querySelector('[data-subject-status]')
  const descWrap = picker.querySelector('[data-subject-description-wrap]')
  const descInput = picker.querySelector('[data-subject-description]')
  const form = picker.closest('form')
  let timer
  let pending

  function showSelected(subject) {
    idField.value = subject.id
    selectedName.textContent = subject.name
    selectedDesc.textContent = subject.description || ''
    selectedDesc.hidden = !subject.description
    selectedBox.hidden = false
    searchWrap.hidden = true
    input.value = ''
    if (descInput) descInput.value = ''
    descWrap.hidden = true
    suggestions.hidden = true
    suggestions.replaceChildren()
    status.textContent = ''
  }

  function clearSelected() {
    idField.value = ''
    selectedName.textContent = ''
    selectedDesc.textContent = ''
    selectedDesc.hidden = true
    selectedBox.hidden = true
    searchWrap.hidden = false
    descWrap.hidden = !input.value.trim()
    input.focus()
  }

  function renderSuggestions(items, term) {
    suggestions.replaceChildren()
    if (!items.length) {
      suggestions.hidden = true
      status.textContent = term ? `No existing subject matches “${term}”. Publishing will create a new subject.` : ''
      return
    }
    for (const item of items) {
      const li = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'wiki-subject-suggestion'
      const titleRow = document.createElement('span')
      titleRow.className = 'wiki-subject-suggestion-title'
      const strong = document.createElement('strong')
      strong.textContent = item.name
      titleRow.append(strong)
      if (item.matchedAlias && item.matchedAlias.toLowerCase() !== item.name.toLowerCase()) {
        const aka = document.createElement('span')
        aka.className = 'wiki-subject-aka'
        aka.textContent = `aka ${item.matchedAlias}`
        titleRow.append(aka)
      }
      const meta = document.createElement('small')
      meta.className = 'wiki-subject-suggestion-meta'
      const versions = `${item.versionCount} ${item.versionCount === 1 ? 'version' : 'versions'}`
      meta.textContent = item.description ? `${item.description} · ${versions}` : versions
      button.append(titleRow, meta)
      button.addEventListener('click', () => showSelected(item))
      li.append(button)
      suggestions.append(li)
    }
    suggestions.hidden = false
    status.textContent = 'Choose an existing subject or keep typing to create a new one.'
  }

  async function fetchSuggestions() {
    const term = input.value.trim()
    pending?.abort()
    if (!term) {
      suggestions.hidden = true
      suggestions.replaceChildren()
      status.textContent = ''
      return
    }
    pending = new AbortController()
    const signal = pending.signal
    const categoryId = form?.querySelector('[name="categoryId"]')?.value ?? ''
    const params = new URLSearchParams({ q: term, ...(categoryId && { categoryId }) })
    try {
      const response = await fetch(`/wiki/subjects/suggest?${params}`, { signal, headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error()
      const items = await response.json()
      if (signal.aborted) return
      renderSuggestions(items, term)
    } catch {
      if (!signal.aborted) status.textContent = ''
    } finally {
      if (pending?.signal === signal) pending = undefined
    }
  }

  input.addEventListener('input', () => {
    idField.value = ''
    descWrap.hidden = !input.value.trim()
    clearTimeout(timer)
    pending?.abort()
    timer = setTimeout(fetchSuggestions, 180)
  })

  clearButton?.addEventListener('click', clearSelected)

  useTitleButton?.addEventListener('click', () => {
    const titleInput = form?.querySelector('[name="title"]')
    const title = titleInput?.value.trim()
    if (!title) {
      titleInput?.focus()
      return
    }
    idField.value = ''
    input.value = title
    descWrap.hidden = false
    input.focus()
    void fetchSuggestions()
  })
}

function setupSeedBuilders(root = document) {
  for (const form of root.querySelectorAll('[data-wiki-seed-builder]')) {
    if (form.dataset.seedBuilderReady) continue
    form.dataset.seedBuilderReady = '1'
    const container = form.querySelector('[data-seed-groups]')
    const add = form.querySelector('[data-add-seed-group]')
    const clearBtn = form.querySelector('[data-clear-seed-form]')
    const template = form.querySelector('[data-seed-group-template]')
    const dialog = form.parentElement?.querySelector('[data-seed-pattern-dialog]')
    const patternForm = dialog?.querySelector('[data-seed-pattern-form]')
    const patternError = dialog?.querySelector('[data-seed-pattern-error]')
    const patternCancel = dialog?.querySelector('[data-cancel-seed-pattern]')
    const patternSubmit = dialog?.querySelector('[data-submit-seed-pattern]')
    let activePatternGroup = null

    function syncRemoveButtons() {
      const groups = [...container.querySelectorAll('[data-seed-group]')]
      for (const group of groups) {
        const btn = group.querySelector('[data-remove-seed-group]')
        if (btn) btn.hidden = groups.length <= 1
      }
    }

    function readGroupPatterns(group) {
      const hidden = group.querySelector('[data-seed-patterns-value]')
      return (hidden?.value ?? '').split(',').map(part => part.trim()).filter(Boolean)
    }

    function writeGroupPatterns(group, list) {
      const hidden = group.querySelector('[data-seed-patterns-value]')
      const chips = group.querySelector('[data-seed-pattern-chips]')
      if (hidden) hidden.value = list.join(',')
      if (chips) chips.hidden = list.length === 0
    }

    function attachPatternToGroup(group, address, label) {
      if (!group || !address) return
      const box = group.querySelector('[data-seed-patterns]')
      const limit = Number(box?.dataset.limit || 12)
      const list = readGroupPatterns(group)
      if (list.includes(address) || list.length >= limit) return
      list.push(address)
      const chips = group.querySelector('[data-seed-pattern-chips]')
      if (chips) {
        const chip = document.createElement('span')
        chip.className = 'wiki-seed-pattern-chip'
        chip.dataset.seedPatternChip = address
        const text = document.createElement('span')
        text.textContent = label
        const removeBtn = document.createElement('button')
        removeBtn.type = 'button'
        removeBtn.className = 'wiki-seed-pattern-remove'
        removeBtn.dataset.removeSeedPattern = address
        removeBtn.setAttribute('aria-label', `Remove pattern ${label}`)
        removeBtn.textContent = '×'
        chip.append(text, removeBtn)
        chips.append(chip)
      }
      writeGroupPatterns(group, list)
    }

    function addOptionToSelect(select, created) {
      if (!select) return
      const existing = [...select.options].find(opt => opt.value === created.address)
      if (existing) return
      const opt = document.createElement('option')
      opt.value = created.address
      opt.dataset.patternName = created.name
      const details = `${created.fieldCount} ${created.fieldCount === 1 ? 'field' : 'fields'}`
      const localGroup = select.querySelector('[data-seed-pattern-group="local"]')
      const sharedGroup = select.querySelector('[data-seed-pattern-group="shared"]')
      const isLocal = Boolean(localGroup && (!patternForm?.dataset.portalSlug || patternForm.dataset.portalSlug === created.portalSlug))
      opt.textContent = isLocal ? `${created.name} (${details})` : `${created.name} (${details}) · ${created.portalName}`
      if (isLocal && localGroup) localGroup.append(opt)
      else if (sharedGroup) sharedGroup.append(opt)
      else select.append(opt)
    }

    add?.addEventListener('click', () => {
      container.append(template.content.cloneNode(true))
      syncRemoveButtons()
      container.lastElementChild?.querySelector('input')?.focus()
    })

    clearBtn?.addEventListener('click', () => {
      if (!template) return
      container.replaceChildren(template.content.cloneNode(true))
      syncRemoveButtons()
      container.firstElementChild?.querySelector('input')?.focus()
    })

    container?.addEventListener('change', event => {
      const select = event.target.closest('[data-seed-pattern-select]')
      if (!select || !select.value) return
      const group = select.closest('[data-seed-group]')
      const option = select.selectedOptions[0]
      const label = option?.dataset.patternName || option?.textContent || select.value
      attachPatternToGroup(group, select.value, label)
      select.value = ''
    })

    container?.addEventListener('click', event => {
      const removePattern = event.target.closest('[data-remove-seed-pattern]')
      if (removePattern) {
        const group = removePattern.closest('[data-seed-group]')
        const address = removePattern.dataset.removeSeedPattern
        const list = readGroupPatterns(group).filter(item => item !== address)
        removePattern.closest('[data-seed-pattern-chip]')?.remove()
        writeGroupPatterns(group, list)
        return
      }
      const openDialog = event.target.closest('[data-open-seed-pattern-dialog]')
      if (openDialog && dialog && patternForm) {
        activePatternGroup = openDialog.closest('[data-seed-group]')
        if (patternError) {
          patternError.hidden = true
          patternError.textContent = ''
        }
        patternForm.reset()
        const bulkStatusEl = patternForm.querySelector('[data-pattern-bulk-status]')
        if (bulkStatusEl) bulkStatusEl.textContent = ''
        const fieldList = patternForm.querySelector('[data-pattern-fields]')
        const fieldTpl = patternForm.querySelector('[data-pattern-field-template]')
        if (fieldList && fieldTpl) {
          fieldList.replaceChildren(
            fieldTpl.content.cloneNode(true),
            fieldTpl.content.cloneNode(true),
            fieldTpl.content.cloneNode(true),
          )
          const rows = [...fieldList.children]
          for (const [index, row] of rows.entries()) {
            const up = row.querySelector('[data-move-field=up]')
            const down = row.querySelector('[data-move-field=down]')
            const rem = row.querySelector('[data-remove-field]')
            if (up) up.disabled = index === 0
            if (down) down.disabled = index === rows.length - 1
            if (rem) rem.disabled = rows.length < 2
          }
          const addBtn = patternForm.querySelector('[data-add-field]')
          if (addBtn) addBtn.disabled = false
        }
        dialog.showModal()
        patternForm.elements.name?.focus()
        return
      }
      const btn = event.target.closest('[data-remove-seed-group]')
      if (!btn) return
      const group = btn.closest('[data-seed-group]')
      if (!group || container.querySelectorAll('[data-seed-group]').length <= 1) return
      const next = group.nextElementSibling ?? group.previousElementSibling
      group.remove()
      syncRemoveButtons()
      next?.querySelector('input')?.focus()
    })

    if (dialog && patternForm && !dialog.dataset.seedPatternReady) {
      dialog.dataset.seedPatternReady = '1'
      patternCancel?.addEventListener('click', () => dialog.close())
      patternForm.addEventListener('submit', async event => {
        event.preventDefault()
        if (patternError) {
          patternError.hidden = true
          patternError.textContent = ''
        }
        const portalSlug = patternForm.dataset.portalSlug || patternForm.elements.portalSlug?.value
        if (!portalSlug) {
          if (patternError) {
            patternError.textContent = 'Choose a portal with Wiki enabled to own this pattern.'
            patternError.hidden = false
          }
          return
        }
        const params = new URLSearchParams()
        for (const [key, value] of new FormData(patternForm)) {
          if (key !== 'portalSlug') params.append(key, String(value))
        }
        if (patternSubmit) patternSubmit.disabled = true
        try {
          const response = await fetch(`/p/${encodeURIComponent(portalSlug)}/settings/wiki/patterns/new`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            },
            body: params,
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || !payload?.address) {
            throw new Error(payload?.message || 'Could not create pattern. Check the name and fields and try again.')
          }
          for (const select of container.querySelectorAll('[data-seed-pattern-select]')) {
            addOptionToSelect(select, payload)
          }
          addOptionToSelect(template?.content.querySelector('[data-seed-pattern-select]'), payload)
          attachPatternToGroup(activePatternGroup, payload.address, payload.name)
          dialog.close()
        } catch (err) {
          if (patternError) {
            patternError.textContent = err.message || 'Could not create pattern.'
            patternError.hidden = false
          }
        } finally {
          if (patternSubmit) patternSubmit.disabled = false
        }
      })
    }

    syncRemoveButtons()
  }
}

function setupAutoSubmitSelects(root = document) {
  for (const select of root.querySelectorAll('[data-auto-submit-select]')) {
    if (select.dataset.autoSubmitReady) continue
    select.dataset.autoSubmitReady = '1'
    select.addEventListener('change', () => {
      const form = select.form
      if (!form) return
      if ((form.method || 'get').toLowerCase() === 'get') {
        const params = new URLSearchParams()
        for (const [key, value] of new FormData(form).entries()) {
          if (typeof value === 'string' && value.trim()) params.append(key, value.trim())
        }
        const url = new URL(form.getAttribute('action') || window.location.pathname, window.location.origin)
        url.search = params.toString()
        window.location.assign(url.pathname + url.search)
        return
      }
      form.requestSubmit()
    })
  }
}

function setupContributeHelpers(root = document) {
  for (const wrap of root.querySelectorAll('[data-contrib-intro-wrap]')) {
    if (wrap.dataset.contribReady) continue
    wrap.dataset.contribReady = '1'
    const form = wrap.closest('form')
    const area = wrap.querySelector('textarea[name="body"]')
    const meter = wrap.querySelector('[data-contrib-word-meter]')
    const basePts = Number(wrap.dataset.basePoints) || 5
    const midPts = Number(wrap.dataset.midPoints) || 0
    const midThreshold = Number(wrap.dataset.midWords) || 0
    const longPts = Number(wrap.dataset.longPoints) || 10
    const threshold = Number(wrap.dataset.longWords) || 100
    const sync = () => {
      if (!meter) return
      const writer = wrap.querySelector('[data-forum-writer]')
      const raw = writer ? (writer.textContent || '') : (area?.value || '')
      const clean = raw.trim()
      const words = clean ? clean.split(/\s+/).length : 0
      let earned = basePts
      let hint
      if (words >= threshold) {
        earned = longPts
        hint = `+${earned} pts`
      } else if (midPts && midThreshold && words >= midThreshold) {
        earned = midPts
        hint = `+${earned} pts (${threshold - words} more words for +${longPts} pts)`
      } else if (midPts && midThreshold) {
        hint = `+${earned} pts (${midThreshold - words} more words for +${midPts} pts)`
      } else {
        hint = `+${earned} pts (${threshold - words} more words for +${longPts} pts)`
      }
      meter.textContent = `${words} ${words === 1 ? 'word' : 'words'} · ${hint}`
    }
    wrap.addEventListener('input', sync)
    wrap.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && form) {
        event.preventDefault()
        const submitBtn = form.querySelector('button[name="contributionAction"][value="submit"]')
        if (submitBtn) form.requestSubmit(submitBtn)
        else form.requestSubmit()
      }
    })
    sync()
  }

  for (const form of root.querySelectorAll('.wiki-contrib-form')) {
    if (form.dataset.contribReuseReady) continue
    form.dataset.contribReuseReady = '1'
    const urlInput = form.querySelector('input[name="sourceUrl"]')
    const idInput = form.querySelector('[data-contrib-existing-source-id]')
    const chips = [...form.querySelectorAll('[data-contrib-source-id]')]
    if (!chips.length) continue

    const syncChips = () => {
      const currentUrl = (urlInput?.value ?? '').trim()
      const currentId = (idInput?.value ?? '').trim()
      for (const chip of chips) {
        const chipUrl = chip.dataset.contribSourceUrl || ''
        const chipId = chip.dataset.contribSourceId || ''
        const active = chipUrl ? (currentUrl === chipUrl) : (Boolean(currentId) && currentId === chipId)
        chip.setAttribute('aria-pressed', active ? 'true' : 'false')
      }
    }

    for (const chip of chips) {
      chip.addEventListener('click', () => {
        const chipUrl = chip.dataset.contribSourceUrl || ''
        const chipId = chip.dataset.contribSourceId || ''
        const alreadyActive = chip.getAttribute('aria-pressed') === 'true'
        if (chipUrl) {
          if (urlInput) urlInput.value = alreadyActive ? '' : chipUrl
          if (idInput) idInput.value = ''
        } else {
          if (urlInput) urlInput.value = ''
          if (idInput) idInput.value = alreadyActive ? '' : chipId
        }
        syncChips()
      })
    }
    urlInput?.addEventListener('input', () => {
      if (idInput) idInput.value = ''
      syncChips()
    })
    syncChips()
  }
  setupQuestResearch(root)
}

function setupQuestResearch(root = document) {
  for (const panel of root.querySelectorAll('[data-quest-research]')) {
    if (panel.dataset.researchReady) continue
    panel.dataset.researchReady = '1'

    const collector = panel.closest('.ui-quest-collector') || document
    const endpoint = panel.dataset.endpoint || '/quests'
    const topicTitle = panel.dataset.title || ''
    const topicCanonical = panel.dataset.canonical || ''
    const topicContext = panel.dataset.context || ''
    const topicField = panel.dataset.field || ''
    const queryInput = panel.querySelector('#quest-research-query')
    const goBtn = panel.querySelector('[data-quest-research-go]')
    const closeBtn = panel.querySelector('[data-quest-research-close]')
    const googleLink = panel.querySelector('[data-quest-google-link]')
    const resultsBox = panel.querySelector('[data-quest-research-results]')
    const valueInput = collector.querySelector('#wiki-contrib-value')
    const sourceInput = collector.querySelector('#wiki-contrib-source')
    const sourceDetails = collector.querySelector('.ui-quest-source-details')
    let activeKind = 'answer'

    const setCitedUrl = url => {
      if (!url || !sourceInput) return
      sourceInput.value = url
      sourceInput.dispatchEvent(new Event('input', { bubbles: true }))
      if (sourceDetails) sourceDetails.open = true
      sourceInput.focus({ preventScroll: true })
    }

    const setAnswerValue = val => {
      if (!val || !valueInput) return
      if (valueInput.matches('textarea, input')) {
        valueInput.value = val
        valueInput.dispatchEvent(new Event('input', { bubbles: true }))
        valueInput.focus({ preventScroll: true })
        return
      }
      const writer = valueInput.querySelector?.('[data-forum-writer]') || collector.querySelector('[data-forum-writer]')
      if (writer) {
        writer.textContent = val
        writer.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }

    const el = (tag, cls, text) => {
      const node = document.createElement(tag)
      if (cls) node.className = cls
      if (text !== undefined) node.textContent = text
      return node
    }

    const openLinkAnchor = (href, text = 'Open ↗', cls = 'button secondary small ui-action') => {
      const a = el('a', cls, text)
      a.href = href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      return a
    }

    let lastSearchData = null

    const openReader = async (url, titleHint = '') => {
      if (!url) return
      resultsBox.replaceChildren(el('p', 'ui-quest-res-loading muted', `Loading ${titleHint || url}…`))
      try {
        const params = new URLSearchParams({ research: '1', preview: url })
        const res = await fetch(`${endpoint}?${params}`, { headers: { Accept: 'application/json' } })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const page = await res.json()
        const reader = el('div', 'ui-quest-reader')
        const head = el('div', 'ui-quest-reader-head')
        const headLeft = el('div', 'ui-quest-reader-left')
        if (lastSearchData) {
          const backBtn = el('button', 'button secondary small ui-action', '← Back to results')
          backBtn.type = 'button'
          backBtn.addEventListener('click', () => renderResults(lastSearchData))
          headLeft.append(backBtn)
        }
        const titleEl = page.url
          ? openLinkAnchor(page.url, `${page.title || titleHint || 'Source Page'} ↗`, 'ui-quest-reader-title')
          : el('strong', 'ui-quest-reader-title', page.title || titleHint)
        headLeft.append(titleEl)

        const headBtns = el('div', 'ui-quest-res-actions')
        if (page.url) {
          const citeBtn = el('button', 'button secondary small ui-action', 'Cite this page')
          citeBtn.type = 'button'
          citeBtn.addEventListener('click', () => {
            setCitedUrl(page.url)
            citeBtn.textContent = 'Cited ✓'
          })
          headBtns.append(citeBtn, openLinkAnchor(page.url, 'Open in tab ↗'))
        }
        head.append(headLeft, headBtns)
        reader.append(head)

        if (Array.isArray(page.facts) && page.facts.length > 0) {
          const factsBox = el('dl', 'ui-quest-reader-facts')
          for (const fact of page.facts) {
            const row = el('div', 'ui-quest-reader-fact-row')
            row.append(el('dt', '', fact.label), el('dd', '', fact.value))
            if (valueInput?.matches('input') && fact.value.length <= 120) {
              const fillBtn = el('button', 'button secondary small ui-action', 'Use')
              fillBtn.type = 'button'
              fillBtn.addEventListener('click', () => {
                setAnswerValue(fact.value)
                if (page.url) setCitedUrl(page.url)
                fillBtn.textContent = 'Filled ✓'
              })
              row.append(fillBtn)
            }
            factsBox.append(row)
          }
          reader.append(factsBox)
        }

        const body = el('div', 'ui-quest-reader-body')
        if (page.blocked || !(page.paragraphs?.length)) {
          body.append(el('p', 'muted', page.message || 'Could not load inline text preview — click Open in tab ↗ above to read and verify the page.'))
        } else {
          for (const para of page.paragraphs) {
            body.append(el('p', '', para))
          }
        }
        reader.append(body)
        resultsBox.replaceChildren(reader)
      } catch {
        const fallback = el('div', 'ui-quest-reader')
        fallback.append(
          el('p', 'muted', 'Preview failed to load — open the page directly to read and verify it.'),
          openLinkAnchor(url, 'Open in tab ↗'),
        )
        resultsBox.replaceChildren(fallback)
      }
    }

    const renderResults = data => {
      lastSearchData = data
      resultsBox.replaceChildren()
      if (googleLink && data.googleUrl) googleLink.href = data.googleUrl

      if (data.overview?.summary) {
        const ov = el('div', 'ui-quest-res-overview')
        const top = el('div', 'ui-quest-res-overview-head')
        const ovTitle = data.overview.url
          ? openLinkAnchor(data.overview.url, `${data.overview.title} (${data.overview.sourceName || 'Reference'}) ↗`, 'ui-quest-res-title')
          : el('strong', '', `${data.overview.title} (${data.overview.sourceName || 'Reference'})`)
        top.append(ovTitle)
        if (data.overview.url) {
          const btns = el('div', 'ui-quest-res-actions')
          const readBtn = el('button', 'button primary small ui-action', 'Read page here')
          readBtn.type = 'button'
          readBtn.addEventListener('click', () => openReader(data.overview.url, data.overview.title))
          const openBtn = openLinkAnchor(data.overview.url, 'Open ↗')
          const citeBtn = el('button', 'button secondary small ui-action', 'Cite')
          citeBtn.type = 'button'
          citeBtn.addEventListener('click', () => {
            setCitedUrl(data.overview.url)
            citeBtn.textContent = 'Cited ✓'
          })
          btns.append(readBtn, openBtn, citeBtn)
          top.append(btns)
        }
        ov.append(top, el('p', '', data.overview.summary))
        resultsBox.append(ov)
      }

      if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        const isProseField = !valueInput?.matches('input')
        const sec = el('div', 'ui-quest-res-group')
        sec.append(el('h3', 'ui-quest-res-heading', 'Relevant Pages & Excerpts (Open or Read to Verify)'))
        for (const item of data.suggestions) {
          const card = el('div', 'ui-quest-res-item')
          const copy = el('div', 'ui-quest-res-copy')
          const meta = el('div', 'ui-quest-res-meta')
          meta.append(el('span', 'ui-quest-res-badge', item.engine || 'Web'))
          if (item.sourceUrl) {
            meta.append(openLinkAnchor(item.sourceUrl, `${item.label} ↗`, 'ui-quest-res-title'))
          } else {
            meta.append(el('strong', '', item.label))
          }
          copy.append(meta, el('p', 'ui-quest-res-val', item.value))
          if (item.snippet) copy.append(el('p', 'ui-quest-res-snip muted', item.snippet))

          const btns = el('div', 'ui-quest-res-actions')
          if (item.sourceUrl) {
            const readBtn = el('button', 'button primary small ui-action', 'Read here')
            readBtn.type = 'button'
            readBtn.addEventListener('click', () => openReader(item.sourceUrl, item.label))
            const openBtn = openLinkAnchor(item.sourceUrl, 'Open ↗')
            btns.append(readBtn, openBtn)
          }
          const isConciseValue = item.value.length <= 70 && !/[.!?]$/.test(item.value)
          if (isConciseValue || isProseField) {
            const useBtn = el('button', 'button secondary small ui-action', isConciseValue ? 'Use answer' : 'Use text')
            useBtn.type = 'button'
            useBtn.addEventListener('click', () => {
              setAnswerValue(item.value)
              if (item.sourceUrl) setCitedUrl(item.sourceUrl)
              useBtn.textContent = 'Filled ✓'
            })
            btns.append(useBtn)
          }
          if (item.sourceUrl) {
            const citeBtn = el('button', 'button secondary small ui-action', 'Cite')
            citeBtn.type = 'button'
            citeBtn.addEventListener('click', () => {
              setCitedUrl(item.sourceUrl)
              citeBtn.textContent = 'Cited ✓'
            })
            btns.append(citeBtn)
          }
          card.append(copy, btns)
          sec.append(card)
        }
        resultsBox.append(sec)
      }

      if (Array.isArray(data.sources) && data.sources.length > 0) {
        const sec = el('div', 'ui-quest-res-group')
        sec.append(el('h3', 'ui-quest-res-heading', 'Sources to Read & Cite'))
        for (const src of data.sources) {
          const card = el('div', 'ui-quest-res-item')
          const copy = el('div', 'ui-quest-res-copy')
          const meta = el('div', 'ui-quest-res-meta')
          meta.append(el('span', 'ui-quest-res-badge', src.engine || 'Web'), el('span', 'muted', src.domain || ''))
          copy.append(meta, openLinkAnchor(src.url, `${src.title} ↗`, 'ui-quest-res-title'))
          if (src.snippet) copy.append(el('p', 'ui-quest-res-snip muted', src.snippet))

          const btns = el('div', 'ui-quest-res-actions')
          const readBtn = el('button', 'button secondary small ui-action', 'Read here')
          readBtn.type = 'button'
          readBtn.addEventListener('click', () => openReader(src.url, src.title))
          const citeBtn = el('button', 'button secondary small ui-action', 'Cite')
          citeBtn.type = 'button'
          citeBtn.addEventListener('click', () => {
            setCitedUrl(src.url)
            citeBtn.textContent = 'Cited ✓'
          })
          btns.append(readBtn, citeBtn, openLinkAnchor(src.url, 'Open ↗'))
          card.append(copy, btns)
          sec.append(card)
        }
        resultsBox.append(sec)
      }

      if (!data.overview && !(data.suggestions?.length) && !(data.sources?.length)) {
        resultsBox.append(el('p', 'muted', 'No direct reference snippets found for that phrasing — try simplifying the query or click Open Google ↗.'))
      }

      if (!data.googleConfigured) {
        resultsBox.append(el('p', 'ui-quest-res-note muted', 'Click “Read here” to read an article right inside Iveki, “Open ↗” to view the original page, or “Open Google ↗” for full Google search.'))
      }
    }

    const runSearch = async (kind = activeKind) => {
      activeKind = kind === 'source' ? 'source' : 'answer'
      panel.hidden = false
      const q = (queryInput?.value || panel.dataset.defaultQuery || topicTitle).trim()
      resultsBox.replaceChildren(el('p', 'ui-quest-res-loading muted', 'Searching live sources…'))
      try {
        const params = new URLSearchParams({
          research: '1',
          kind: activeKind,
          q,
          title: topicTitle,
          canonical: topicCanonical,
          context: topicContext,
          field: topicField,
        })
        const res = await fetch(`${endpoint}?${params}`, { headers: { Accept: 'application/json' } })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        renderResults(data)
      } catch {
        resultsBox.replaceChildren(el('p', 'muted', 'Live lookup timed out — try again or click Open Google ↗.'))
      }
    }

    for (const btn of collector.querySelectorAll('[data-quest-research-btn]')) {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.questResearchBtn === 'source' ? 'source' : 'answer'
        const baseQ = panel.dataset.defaultQuery || topicTitle
        if (kind === 'source' && queryInput && baseQ) {
          queryInput.value = /\bsource\b/i.test(baseQ) ? baseQ : `${baseQ} source`
        } else if (kind === 'answer' && queryInput) {
          queryInput.value = baseQ
        }
        runSearch(kind)
      })
    }
    goBtn?.addEventListener('click', () => runSearch(activeKind))
    queryInput?.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault()
        runSearch(activeKind)
      }
    })
    closeBtn?.addEventListener('click', () => {
      panel.hidden = true
    })
  }
}

setupSeedBuilders()
setupAutoSubmitSelects()
setupContributeHelpers()
setupInlineCategoryCreator()
setupArticleSource()
document.addEventListener('iveki:settings-workspace', event => {
  setupPatternBuilders(event.detail ?? document)
  setupSeedBuilders(event.detail ?? document)
  setupAutoSubmitSelects(event.detail ?? document)
  setupContributeHelpers(event.detail ?? document)
  setupInlineCategoryCreator(event.detail ?? document)
})

// View source swaps the article's text and tools for the source ones where they stand, and Back to article swaps them back.
// Without this, both are ordinary links to the same views.
function setupArticleSource() {
  const link = document.querySelector('[data-article-source]')
  if (!link) return
  const pieces = ['.wiki-document', '.wiki-reading-actions']
  const contents = document.querySelector('.wiki-rail-toc')
  const view = page => ({ title: page.title, nodes: pieces.map(selector => page.querySelector(selector)) })
  const article = { ...view(document), path: location.pathname }
  let source
  let shown = article
  function show(next, focus) {
    if (next === shown) return
    shown.nodes.forEach((node, index) => node.replaceWith(next.nodes[index]))
    shown = next
    document.title = next.title
    if (contents) contents.hidden = next === source
    if (next.nodes[0].getBoundingClientRect().top < 0) next.nodes[0].scrollIntoView()
    if (focus) next.nodes[1].querySelector('[data-article-source], [data-article-text]')?.focus({ preventScroll: true })
  }
  document.addEventListener('click', async event => {
    const control = event.target.closest('[data-article-source], [data-article-text]')
    if (!control || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (control.matches('[data-article-text]')) {
      history.pushState(null, '', article.path)
      return show(article, true)
    }
    try {
      if (!source) {
        const response = await fetch(control.href)
        const next = { ...view(new DOMParser().parseFromString(await response.text(), 'text/html')), path: new URL(response.url).pathname }
        if (!response.ok || next.nodes.includes(null)) throw new Error('No source')
        source = next
      }
    } catch { return location.assign(control.href) }
    if (shown === source) return
    history.pushState(null, '', source.path)
    show(source, true)
  })
  window.addEventListener('popstate', () => {
    if (source && location.pathname === source.path) show(source)
    else if (location.pathname === article.path) show(article)
  })
}

function setupInlineCategoryCreator(root = document) {
  const dialog = root.querySelector('[data-inline-category-dialog]')
  const openBtn = root.querySelector('[data-open-inline-category]')
  if (!dialog || !openBtn || dialog.dataset.inlineCategoryReady) return
  dialog.dataset.inlineCategoryReady = '1'

  const form = dialog.querySelector('[data-inline-category-form]')
  const closeBtn = dialog.querySelector('[data-close-inline-category]')
  const errorBox = dialog.querySelector('[data-inline-category-error]')
  const parentSelect = dialog.querySelector('[data-inline-category-parent]')
  const statusEl = root.querySelector('[data-inline-category-status]')
  const targetSelect = root.querySelector('select[name="portalCategoryId"]')
  const nameInput = form?.querySelector('input[name="name"]')

  const showError = msg => {
    if (!errorBox) return
    errorBox.textContent = msg || ''
    errorBox.hidden = !msg
  }

  openBtn.addEventListener('click', () => {
    showError('')
    form?.reset()
    dialog.showModal()
    nameInput?.focus()
  })
  closeBtn?.addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close()
  })

  form?.addEventListener('submit', async event => {
    event.preventDefault()
    showError('')
    const submitBtn = form.querySelector('button[type="submit"]')
    if (submitBtn) submitBtn.disabled = true
    try {
      const body = new URLSearchParams(new FormData(form))
      const response = await fetch(form.getAttribute('action') || form.action, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.category) {
        showError(data.error || 'Could not create that category. Try again.')
        return
      }
      if (targetSelect && Array.isArray(data.options)) {
        const frag = document.createDocumentFragment()
        const emptyOpt = document.createElement('option')
        emptyOpt.value = ''
        emptyOpt.textContent = 'No portal category'
        frag.append(emptyOpt)
        for (const opt of data.options) {
          const el = document.createElement('option')
          el.value = opt.id
          el.textContent = opt.label
          frag.append(el)
        }
        targetSelect.replaceChildren(frag)
        targetSelect.value = data.category.id
      }
      if (parentSelect && Array.isArray(data.options)) {
        const frag = document.createDocumentFragment()
        const rootOpt = document.createElement('option')
        rootOpt.value = ''
        rootOpt.textContent = 'Top-level portal category'
        frag.append(rootOpt)
        for (const opt of data.options) {
          const el = document.createElement('option')
          el.value = opt.id
          el.textContent = opt.label
          frag.append(el)
        }
        parentSelect.replaceChildren(frag)
      }
      if (statusEl) {
        statusEl.textContent = `Created and selected “${data.category.label}”.`
        statusEl.hidden = false
      }
      form.reset()
      dialog.close()
    } catch {
      showError('Could not reach the server. Your article draft is still intact.')
    } finally {
      if (submitBtn) submitBtn.disabled = false
    }
  })
}
