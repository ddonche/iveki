{
  for (const button of document.querySelectorAll('[data-expand-all]')) {
    const panel = button.closest('section')
    const sync = () => {
      const all = [...panel.querySelectorAll('details.course-module-card')]
      button.textContent = all.every(d => d.open) ? button.dataset.labelCollapse : button.dataset.labelExpand
    }
    button.addEventListener('click', () => {
      const all = [...panel.querySelectorAll('details.course-module-card')]
      const open = !all.every(d => d.open)
      for (const d of all) d.open = open
      sync()
    })
    panel.addEventListener('toggle', sync, true)
    sync()
  }
}
