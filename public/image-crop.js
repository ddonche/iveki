const types = ['image/png', 'image/jpeg', 'image/webp']
const maxUploadSize = 4 * 1024 * 1024
let choosing = false

function selectCrop(dialog, image, source, { signal, nextLabel, aspect, selection }) {
  const form = dialog.querySelector('form')
  const apply = form.querySelector('[data-apply-crop]')
  const stage = form.querySelector('[data-crop-stage]')
  const frame = form.querySelector('[data-crop-frame]')
  const preview = form.querySelector('[data-crop-image]')
  const cutout = form.querySelector('[data-crop-cutout]')
  const box = form.querySelector('[data-crop-box]')
  const dimensions = form.querySelector('[data-crop-dimensions]')
  const help = form.querySelector('[data-crop-help]')

  const original = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }
  const locked = Boolean(aspect)
  const maxLockedWidth = locked
    ? Math.max(1, Math.floor(Math.min(original.width, original.height * aspect)))
    : original.width
  const minEdge = Math.max(16, Math.min(48, Math.floor(Math.min(original.width, original.height) * 0.15)))
  const minLockedWidth = locked
    ? Math.min(maxLockedWidth, Math.max(minEdge, Math.round(minEdge * aspect)))
    : minEdge

  function fixedCrop(centerX, centerY, targetWidth) {
    const width = clamp(targetWidth, minLockedWidth, maxLockedWidth)
    const height = clamp(Math.round(width / aspect), 1, original.height)
    const fittedWidth = Math.min(original.width, Math.max(1, Math.round(height * aspect)))
    return {
      x: clamp(centerX - fittedWidth / 2, 0, original.width - fittedWidth),
      y: clamp(centerY - height / 2, 0, original.height - height),
      width: fittedWidth,
      height,
    }
  }

  function sanitize(rect) {
    if (!rect) return null
    if (locked) {
      return fixedCrop(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width)
    }
    const width = clamp(rect.width, Math.min(minEdge, original.width), original.width)
    const height = clamp(rect.height, Math.min(minEdge, original.height), original.height)
    const x = clamp(rect.x, 0, original.width - width)
    const y = clamp(rect.y, 0, original.height - height)
    return { x, y, width, height }
  }

  const initial = locked
    ? fixedCrop(original.width / 2, original.height / 2, maxLockedWidth)
    : original

  preview.src = source
  dialog.toggleAttribute('data-locked-aspect', locked)
  dialog.toggleAttribute('data-square-crop', locked)
  if (help) {
    help.textContent = locked
      ? (dialog.dataset.helpLocked || 'Drag the corners or frame to adjust.')
      : (dialog.dataset.helpFree || 'Drag the corners, edges, or frame to crop.')
  }

  const applyLabel = dialog.dataset.labelApply || 'Apply crop'
  const originalLabel = dialog.dataset.labelOriginal || 'Use original'

  let crop = sanitize(selection) ?? initial
  let drag = null
  let pinch = null
  const pointers = new Map()

  function render(next) {
    crop = next
    const leftPct = (crop.x / original.width) * 100
    const topPct = (crop.y / original.height) * 100
    const widthPct = (crop.width / original.width) * 100
    const heightPct = (crop.height / original.height) * 100
    for (const el of [cutout, box]) {
      el.style.left = `${leftPct}%`
      el.style.top = `${topPct}%`
      el.style.width = `${widthPct}%`
      el.style.height = `${heightPct}%`
    }
    const cropped = crop.x !== 0 || crop.y !== 0 || crop.width !== original.width || crop.height !== original.height
    const resolvedNext = nextLabel === 'Apply crop' ? applyLabel : nextLabel
    apply.textContent = resolvedNext ?? (cropped ? applyLabel : originalLabel)
    if (dimensions) dimensions.textContent = `${crop.width} × ${crop.height} px`
  }

  function clientToImage(clientX, clientY) {
    const bounds = frame.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return { x: 0, y: 0 }
    return {
      x: ((clientX - bounds.left) * original.width) / bounds.width,
      y: ((clientY - bounds.top) * original.height) / bounds.height,
    }
  }

  function resizeFree(handle, startCrop, dx, dy) {
    let left = startCrop.x
    let top = startCrop.y
    let right = startCrop.x + startCrop.width
    let bottom = startCrop.y + startCrop.height
    const minW = Math.min(minEdge, original.width)
    const minH = Math.min(minEdge, original.height)

    if (handle.includes('w')) left = clamp(left + dx, 0, right - minW)
    if (handle.includes('e')) right = clamp(right + dx, left + minW, original.width)
    if (handle.includes('n')) top = clamp(top + dy, 0, bottom - minH)
    if (handle.includes('s')) bottom = clamp(bottom + dy, top + minH, original.height)

    return { x: left, y: top, width: right - left, height: bottom - top }
  }

  function resizeLockedCorner(handle, startCrop, pointer) {
    const anchorX = handle.includes('w') ? startCrop.x + startCrop.width : startCrop.x
    const anchorY = handle.includes('n') ? startCrop.y + startCrop.height : startCrop.y
    const dirX = handle.includes('w') ? -1 : 1
    const dirY = handle.includes('n') ? -1 : 1

    const availW = dirX > 0 ? original.width - anchorX : anchorX
    const availH = dirY > 0 ? original.height - anchorY : anchorY
    const maxW = Math.max(1, Math.floor(Math.min(availW, availH * aspect)))
    const minW = Math.min(minLockedWidth, maxW)

    const rawW = Math.max(0, (pointer.x - anchorX) * dirX)
    const rawH = Math.max(0, (pointer.y - anchorY) * dirY)
    const projectedW = Math.max(rawW, rawH * aspect)
    const width = clamp(projectedW, minW, maxW)
    const height = clamp(Math.round(width / aspect), 1, availH)
    const fittedW = Math.min(availW, Math.max(1, Math.round(height * aspect)))

    return {
      x: clamp(dirX > 0 ? anchorX : anchorX - fittedW, 0, original.width - fittedW),
      y: clamp(dirY > 0 ? anchorY : anchorY - height, 0, original.height - height),
      width: fittedW,
      height,
    }
  }

  function startPinch() {
    const active = [...pointers.values()]
    if (active.length < 2) return
    const [a, b] = active
    const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
    if (dist < 8) return
    drag = null
    pinch = {
      startDist: dist,
      startMid: clientToImage((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
      startCrop: { ...crop },
    }
    dialog.setAttribute('data-dragging', '')
  }

  function updatePinch() {
    const active = [...pointers.values()]
    if (!pinch || active.length < 2) return
    const [a, b] = active
    const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
    if (dist < 4) return
    const ratio = dist / pinch.startDist
    const mid = clientToImage((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2)
    const cx = pinch.startCrop.x + pinch.startCrop.width / 2 + (mid.x - pinch.startMid.x)
    const cy = pinch.startCrop.y + pinch.startCrop.height / 2 + (mid.y - pinch.startMid.y)
    if (locked) {
      render(fixedCrop(cx, cy, pinch.startCrop.width * ratio))
      return
    }
    const width = clamp(pinch.startCrop.width * ratio, Math.min(minEdge, original.width), original.width)
    const height = clamp(pinch.startCrop.height * ratio, Math.min(minEdge, original.height), original.height)
    render({
      x: clamp(cx - width / 2, 0, original.width - width),
      y: clamp(cy - height / 2, 0, original.height - height),
      width,
      height,
    })
  }

  function clearInteraction() {
    drag = null
    pinch = null
    dialog.removeAttribute('data-dragging')
  }

  render(crop)
  const listeners = new AbortController()
  const options = { signal: listeners.signal }

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    event.preventDefault()
    stage.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })

    if (pointers.size >= 2) {
      startPinch()
      return
    }

    const handleEl = event.target.closest?.('[data-crop-handle]')
    const handle = handleEl?.dataset.cropHandle
    const mode = handle || (event.target.closest?.('[data-crop-box]') ? 'move' : null)
    if (!mode) return

    drag = {
      id: event.pointerId,
      mode,
      startPoint: clientToImage(event.clientX, event.clientY),
      startCrop: { ...crop },
    }
    dialog.setAttribute('data-dragging', '')
  }, options)

  stage.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return
    pointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY })

    if (pinch && pointers.size >= 2) {
      updatePinch()
      return
    }

    if (!drag || drag.id !== event.pointerId) return
    const current = clientToImage(event.clientX, event.clientY)
    const dx = current.x - drag.startPoint.x
    const dy = current.y - drag.startPoint.y

    if (drag.mode === 'move') {
      const { x, y, width, height } = drag.startCrop
      render({
        x: clamp(x + dx, 0, original.width - width),
        y: clamp(y + dy, 0, original.height - height),
        width,
        height,
      })
      return
    }

    if (locked) {
      render(resizeLockedCorner(drag.mode, drag.startCrop, current))
      return
    }

    render(resizeFree(drag.mode, drag.startCrop, dx, dy))
  }, options)

  function finishPointer(event) {
    pointers.delete(event.pointerId)
    if (pointers.size < 2) pinch = null
    if (drag?.id === event.pointerId) drag = null
    if (!drag && !pinch) dialog.removeAttribute('data-dragging')
  }

  stage.addEventListener('pointerup', finishPointer, options)
  stage.addEventListener('pointercancel', finishPointer, options)
  stage.addEventListener('lostpointercapture', finishPointer, options)

  box.addEventListener('keydown', event => {
    const step = event.shiftKey ? 40 : 10
    let dx = 0
    let dy = 0
    if (event.key === 'ArrowLeft') dx = -step
    else if (event.key === 'ArrowRight') dx = step
    else if (event.key === 'ArrowUp') dy = -step
    else if (event.key === 'ArrowDown') dy = step
    else return
    event.preventDefault()
    render({
      x: clamp(crop.x + dx, 0, original.width - crop.width),
      y: clamp(crop.y + dy, 0, original.height - crop.height),
      width: crop.width,
      height: crop.height,
    })
  }, options)

  form.querySelector('[data-reset-crop]').addEventListener('click', () => render(initial), options)
  form.querySelector('[data-cancel-crop]').addEventListener('click', () => dialog.close(''), options)
  form.addEventListener('submit', event => {
    event.preventDefault()
    dialog.close('apply')
  }, options)

  return new Promise(resolve => {
    dialog.returnValue = ''
    dialog.addEventListener('close', () => {
      clearInteraction()
      pointers.clear()
      preview.removeAttribute('src')
      listeners.abort()
      resolve(dialog.returnValue === 'apply' ? crop : null)
    }, { once: true })
    signal?.addEventListener('abort', () => dialog.close(''), options)
    dialog.showModal()
  })
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Math.round(value)))
}

async function withImageCrop(file, { signal, nextLabel, aspect, selection }, apply) {
  if (!file?.size || (file.type && !file.type.startsWith('image/'))) throw new Error('Choose a PNG, JPEG, or WebP image.')
  if (choosing) throw new Error('Finish cropping the current image first.')
  choosing = true
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode().catch(() => { throw new Error('This image could not be opened.') })
    signal?.throwIfAborted()
    const dialog = document.querySelector('[data-image-crop]')
    const crop = await selectCrop(dialog, image, source, { signal, nextLabel, aspect, selection })
    if (!crop) return null
    signal?.throwIfAborted()
    return await apply(image, crop)
  } finally {
    URL.revokeObjectURL(source)
    choosing = false
  }
}

export function chooseImageFrame(file, { selection } = {}) {
  const cropSelection = selection && { x: selection.x, y: selection.y, width: selection.width, height: selection.height }
  return withImageCrop(file, { aspect: 1, selection: cropSelection, nextLabel: 'Apply crop' }, (image, crop) => ({
    ...crop, sourceWidth: image.naturalWidth, sourceHeight: image.naturalHeight,
  }))
}

export function imageFrameStyle(frame) {
  if (!frame) return undefined
  return {
    '--image-frame-left': -100 * frame.x / frame.width + '%',
    '--image-frame-top': -100 * frame.y / frame.height + '%',
    '--image-frame-width': 100 * frame.sourceWidth / frame.width + '%',
    '--image-frame-height': 100 * frame.sourceHeight / frame.height + '%',
  }
}

export function chooseImageCrop(file, { signal, nextLabel, square = false, aspect = null, maxWidth = null, maxHeight = null, selection, onSelect } = {}) {
  const lockedAspect = aspect ?? (square ? 1 : null)
  return withImageCrop(file, { signal, nextLabel, aspect: lockedAspect, selection }, async (image, crop) => {
    const { x, y, width, height } = crop
    const outScale = Math.min(
      1,
      maxWidth ? maxWidth / width : 1,
      maxHeight ? maxHeight / height : 1,
    )
    const outW = Math.max(1, Math.round(width * outScale))
    const outH = Math.max(1, Math.round(height * outScale))
    const keepOriginal = !lockedAspect && outScale === 1
      && width === image.naturalWidth && height === image.naturalHeight
      && types.includes(file.type) && file.size <= maxUploadSize
    if (keepOriginal) {
      onSelect?.(crop)
      return file
    }
    const canvas = document.createElement('canvas')
    canvas.width = outW
    canvas.height = outH
    canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, outW, outH)
    const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality))
    const preferred = file.type === 'image/png' ? 'image/png' : 'image/webp'
    let blob = await encode(preferred, preferred === 'image/png' ? undefined : .9)
    if (!blob?.size || blob.type !== preferred || blob.size > maxUploadSize) {
      blob = await encode('image/webp', .86)
    }
    if (!blob?.size || !types.includes(blob.type) || blob.size > maxUploadSize) {
      blob = await encode('image/jpeg', .85)
    }
    if (!blob?.size || blob.size > maxUploadSize) throw new Error('Try selecting a smaller area to fit the 4 MB upload limit.')
    onSelect?.(crop)
    return new File([blob], file.name ?? 'image', { type: blob.type })
  })
}

export async function prepareEditorImage(file, options = {}) {
  const signature = await file.slice(0, 6).text()
  options.signal?.throwIfAborted()
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return chooseImageCrop(file, options)
  if (file.size > maxUploadSize) throw new Error('Choose a GIF up to 4 MB.')
  return file.type === 'image/gif' ? file : new File([file], file.name, { type: 'image/gif' })
}

export async function uploadEditorImage(file, mode, { signal } = {}) {
  const response = await fetch('/forum-images/' + mode, {
    method: 'POST', headers: { 'Content-Type': file.type, Accept: 'application/json' },
    body: file, redirect: 'error', signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message || 'Could not upload this image.')
  return result.url
}
