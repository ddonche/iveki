let helpButton

function closeHelp() {
  if (!helpButton) return
  helpButton.nextElementSibling.hidden = true
  helpButton = undefined
}

function openHelp(button) {
  if (!button || button === helpButton) return
  closeHelp()
  helpButton = button
  button.nextElementSibling.hidden = false
}

document.addEventListener('pointerover', event => {
  if (event.pointerType === 'touch') return
  const button = event.target.closest('[data-help-button]')
  if (button && !button.contains(event.relatedTarget)) openHelp(button)
})

document.addEventListener('pointerout', event => {
  const heading = helpButton?.parentElement
  if (event.pointerType !== 'touch' && heading?.contains(event.target) && !heading.contains(event.relatedTarget)
    && !helpButton.matches(':focus-visible')) closeHelp()
})

document.addEventListener('click', event => openHelp(event.target.closest('[data-help-button]')))
document.addEventListener('pointerdown', event => {
  if (helpButton && !helpButton.parentElement.contains(event.target)) closeHelp()
})
document.addEventListener('focusin', event => {
  const button = event.target.closest('[data-help-button]')
  if (button?.matches(':focus-visible')) openHelp(button)
  else if (helpButton && !helpButton.parentElement.contains(event.target)) closeHelp()
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && helpButton) {
    event.preventDefault()
    closeHelp()
  }
})
