// Drag-and-drop curriculum & quiz question organizer for the course editor.
(() => {
  function getDragAfterElement(container, selector, y, dragging) {
    const candidates = [...container.querySelectorAll(selector)].filter(el => el !== dragging)
    let closest = { offset: Number.NEGATIVE_INFINITY, element: null }
    for (const child of candidates) {
      const box = child.getBoundingClientRect()
      const offset = y - box.top - box.height / 2
      if (offset < 0 && offset > closest.offset) {
        closest = { offset, element: child }
      }
    }
    return closest.element
  }

  // 1. Left-rail module & step drag-and-drop
  const outline = document.querySelector('[data-course-outline]')
  if (outline) {
    const reorderUrl = outline.dataset.reorderUrl
    const statusEl = outline.querySelector('[data-outline-status]')
    const moduleList = outline.querySelector('[data-module-list]')
    let draggedStep = null
    let draggedModule = null
    let saveTimer = null

    function setStatus(text, isError = false) {
      if (!statusEl) return
      statusEl.textContent = text
      statusEl.classList.toggle('is-error', isError)
    }

    function renumberSteps() {
      let n = 0
      outline.querySelectorAll('[data-step-item]').forEach(el => {
        n++
        const num = el.querySelector('[data-step-num]')
        if (num) num.textContent = String(n)
      })
    }

    function collectOrder() {
      const moduleOrder = []
      const stepsByModule = {}
      moduleList.querySelectorAll(':scope > [data-module-item]').forEach(modEl => {
        const modId = modEl.dataset.moduleId
        if (!modId) return
        moduleOrder.push(modId)
        const ids = []
        modEl.querySelectorAll('[data-step-list] > [data-step-item]').forEach(stepEl => {
          if (stepEl.dataset.stepId) ids.push(stepEl.dataset.stepId)
        })
        stepsByModule[modId] = ids
      })
      return { moduleOrder, stepsByModule }
    }

    async function persistOrder() {
      if (!reorderUrl) return
      renumberSteps()
      setStatus('Saving order…')
      try {
        const res = await fetch(reorderUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(collectOrder()),
        })
        if (!res.ok) throw new Error('Could not save order.')
        setStatus('Order saved')
        clearTimeout(saveTimer)
        saveTimer = setTimeout(() => setStatus(''), 1800)
      } catch {
        setStatus('Could not save order. Try again.', true)
      }
    }

    outline.addEventListener('dragstart', event => {
      if (event.target.closest('button, input, textarea, select')) {
        event.preventDefault()
        return
      }
      const step = event.target.closest('[data-step-item]')
      if (step) {
        draggedStep = step
        draggedModule = null
        step.classList.add('is-dragging')
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', step.dataset.stepId || '')
        return
      }
      const modHandle = event.target.closest('[data-module-item]')
      if (modHandle && !event.target.closest('[data-step-list]')) {
        draggedModule = modHandle
        draggedStep = null
        modHandle.classList.add('is-dragging')
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', modHandle.dataset.moduleId || '')
      }
    })

    outline.addEventListener('dragover', event => {
      if (draggedStep) {
        const list = event.target.closest('[data-step-list]')
        if (!list) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        const after = getDragAfterElement(list, ':scope > [data-step-item]', event.clientY, draggedStep)
        if (after == null) list.appendChild(draggedStep)
        else list.insertBefore(draggedStep, after)
      } else if (draggedModule && moduleList) {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        const after = getDragAfterElement(moduleList, ':scope > [data-module-item]', event.clientY, draggedModule)
        if (after == null) moduleList.appendChild(draggedModule)
        else moduleList.insertBefore(draggedModule, after)
      }
    })

    outline.addEventListener('drop', event => {
      if (draggedStep || draggedModule) event.preventDefault()
    })

    outline.addEventListener('dragend', () => {
      const hadChange = Boolean(draggedStep || draggedModule)
      if (draggedStep) draggedStep.classList.remove('is-dragging')
      if (draggedModule) draggedModule.classList.remove('is-dragging')
      draggedStep = null
      draggedModule = null
      if (hadChange) void persistOrder()
    })

    outline.addEventListener('click', event => {
      const toggle = event.target.closest('[data-module-toggle]')
      if (toggle) {
        event.preventDefault()
        const collapsed = toggle.closest('[data-module-item]').classList.toggle('is-collapsed')
        toggle.setAttribute('aria-expanded', String(!collapsed))
        return
      }
      const moveStepBtn = event.target.closest('[data-move-step]')
      if (moveStepBtn) {
        event.preventDefault()
        const dir = moveStepBtn.dataset.moveStep
        const step = moveStepBtn.closest('[data-step-item]')
        const list = step?.parentElement
        if (!step || !list) return
        if (dir === 'up' && step.previousElementSibling) {
          list.insertBefore(step, step.previousElementSibling)
          void persistOrder()
        } else if (dir === 'down' && step.nextElementSibling) {
          list.insertBefore(step.nextElementSibling, step)
          void persistOrder()
        }
        return
      }
      const moveModBtn = event.target.closest('[data-move-module]')
      if (moveModBtn) {
        event.preventDefault()
        const dir = moveModBtn.dataset.moveModule
        const mod = moveModBtn.closest('[data-module-item]')
        if (!mod || !moduleList) return
        if (dir === 'up' && mod.previousElementSibling) {
          moduleList.insertBefore(mod, mod.previousElementSibling)
          void persistOrder()
        } else if (dir === 'down' && mod.nextElementSibling) {
          moduleList.insertBefore(mod.nextElementSibling, mod)
          void persistOrder()
        }
      }
    })
  }

  // 2. Quiz question drag-and-drop & arrow reordering
  const quizList = document.querySelector('[data-quiz-list]')
  if (quizList) {
    const reorderUrl = quizList.dataset.reorderUrl
    const statusEl = document.querySelector('[data-quiz-order-status]')
    let draggedQ = null
    let saveTimer = null

    function setQuizStatus(text, isError = false) {
      if (!statusEl) return
      statusEl.textContent = text
      statusEl.classList.toggle('is-error', isError)
    }

    function renumberQuestions() {
      let n = 0
      quizList.querySelectorAll(':scope > [data-quiz-item]').forEach(el => {
        n++
        const num = el.querySelector('[data-quiz-num]')
        if (num) num.textContent = String(n)
      })
    }

    async function persistQuizOrder() {
      if (!reorderUrl) return
      renumberQuestions()
      const questionIds = [...quizList.querySelectorAll(':scope > [data-quiz-item]')]
        .map(el => el.dataset.questionId)
        .filter(Boolean)
      setQuizStatus('Saving order…')
      try {
        const res = await fetch(reorderUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ questionIds }),
        })
        if (!res.ok) throw new Error('Could not save order.')
        setQuizStatus('Order saved')
        clearTimeout(saveTimer)
        saveTimer = setTimeout(() => setQuizStatus(''), 1800)
      } catch {
        setQuizStatus('Could not save order. Try again.', true)
      }
    }

    quizList.addEventListener('dragstart', event => {
      if (event.target.closest('input, textarea, select, button, summary, details[open]')) {
        event.preventDefault()
        return
      }
      const item = event.target.closest('[data-quiz-item]')
      if (!item) return
      draggedQ = item
      item.classList.add('is-dragging')
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', item.dataset.questionId || '')
    })

    quizList.addEventListener('dragover', event => {
      if (!draggedQ) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      const after = getDragAfterElement(quizList, ':scope > [data-quiz-item]', event.clientY, draggedQ)
      if (after == null) quizList.appendChild(draggedQ)
      else quizList.insertBefore(draggedQ, after)
    })

    quizList.addEventListener('drop', event => {
      if (draggedQ) event.preventDefault()
    })

    quizList.addEventListener('dragend', () => {
      if (!draggedQ) return
      draggedQ.classList.remove('is-dragging')
      draggedQ = null
      void persistQuizOrder()
    })

    quizList.addEventListener('click', event => {
      const btn = event.target.closest('[data-move-quiz]')
      if (!btn) return
      event.preventDefault()
      const dir = btn.dataset.moveQuiz
      const item = btn.closest('[data-quiz-item]')
      if (!item) return
      if (dir === 'up' && item.previousElementSibling) {
        quizList.insertBefore(item, item.previousElementSibling)
        void persistQuizOrder()
      } else if (dir === 'down' && item.nextElementSibling) {
        quizList.insertBefore(item.nextElementSibling, item)
        void persistQuizOrder()
      }
    })
  }
})()
