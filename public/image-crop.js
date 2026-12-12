const types = ['image/png', 'image/jpeg', 'image/webp']
const maxUploadSize = 4 * 1024 * 1024
let choosing = false

function selectCrop(dialog, image, { signal, nextLabel, aspect, selection }) {
  const form = dialog.querySelector('form')
  const apply = form.querySelector('[data-apply-crop]')
  const size = form.elements.cropSize
  const canvas = form.querySelector('canvas')
  const context = canvas.getContext('2d')
  const original = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }
  const locked = Boolean(aspect)
  const maxWidth = locked ? Math.max(1, Math.floor(Math.min(original.width, original.height * aspect))) : original.width
  const initial = locked ? fixedCrop(original.width / 2, original.height / 2, maxWidth) : original
  const scale = Math.min(1, 900 / Math.max(original.width, original.height))
  canvas.width = Math.max(1, Math.round(original.width * scale))
  canvas.height = Math.max(1, Math.round(original.height * scale))
  dialog.toggleAttribute('data-square-crop', locked)
  form.querySelector('[data-square-size]').hidden = !locked
  form.querySelector('[data-crop-help]').textContent = locked
    ? (aspect === 1
      ? 'Drag the square to reposition it, or slide to zoom in and out.'
      : 'Drag the frame to reposition your banner, or slide to zoom in and out.')
    : 'Drag to select what to keep, or enter the crop in pixels.'
  size.min = String(Math.min(24, maxWidth))
  size.max = String(maxWidth)
  let crop = original
  let drag

  function fixedCrop(centerX, centerY, targetWidth) {
    const width = clamp(targetWidth, Math.min(24, maxWidth), maxWidth)
    const height = clamp(Math.round(width / aspect), 1, original.height)
    const fittedWidth = Math.min(original.width, Math.max(1, Math.round(height * aspect)))
    return {
      x: clamp(centerX - fittedWidth / 2, 0, original.width - fittedWidth),
      y: clamp(centerY - height / 2, 0, original.height - height),
      width: fittedWidth, height,
    }
  }

  function render(selection) {
    crop = selection
    for (const [name, value] of Object.entries(crop)) form.elements[name].value = value
    if (locked) size.value = crop.width
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const xScale = canvas.width / original.width
    const yScale = canvas.height / original.height
    const rect = [crop.x * xScale, crop.y * yScale, crop.width * xScale, crop.height * yScale]
    const cropped = crop.width !== original.width || crop.height !== original.height
    apply.textContent = nextLabel ?? (cropped ? 'Apply crop' : 'Use original')
    if (!cropped) return
    context.fillStyle = 'rgba(0, 0, 0, .55)'
    context.beginPath()
    context.rect(0, 0, canvas.width, canvas.height)
    context.rect(...rect)
    context.fill('evenodd')
    context.strokeStyle = 'white'
    context.strokeRect(...rect)
  }

  function point(event) {
    const bounds = canvas.getBoundingClientRect()
    return {
      x: clamp((event.clientX - bounds.left) * original.width / bounds.width, 0, original.width),
      y: clamp((event.clientY - bounds.top) * original.height / bounds.height, 0, original.height),
    }
  }

  function dragTo(event) {
    if (drag?.id !== event.pointerId) return
    const end = point(event)
    if (locked) {
      const { x, y, width, height } = drag.previous
      render(fixedCrop(x + width / 2 + end.x - drag.start.x, y + height / 2 + end.y - drag.start.y, width))
      return
    }
    const width = Math.abs(drag.start.x - end.x)
    const height = Math.abs(drag.start.y - end.y)
    if (width && height) render({ x: Math.min(drag.start.x, end.x), y: Math.min(drag.start.y, end.y), width, height })
  }

  render(selection ?? initial)
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  canvas.addEventListener('pointerdown', event => {
    if (drag || !event.isPrimary || event.button !== 0) return
    drag = { id: event.pointerId, start: point(event), previous: crop }
    canvas.setPointerCapture(event.pointerId)
  }, options)
  canvas.addEventListener('pointermove', dragTo, options)
  canvas.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return
    dragTo(event)
    drag = undefined
  }, options)
  canvas.addEventListener('lostpointercapture', event => {
    if (drag?.id !== event.pointerId) return
    render(drag.previous)
    drag = undefined
  }, options)
  function readFields() {
    const number = name => form.elements[name].valueAsNumber || 0
    if (locked) {
      const width = crop.width
      const height = crop.height
      render(fixedCrop(number('x') + width / 2, number('y') + height / 2, width))
      return
    }
    const x = clamp(number('x'), 0, original.width - 1)
    const y = clamp(number('y'), 0, original.height - 1)
    render({ x, y, width: clamp(number('width'), 1, original.width - x), height: clamp(number('height'), 1, original.height - y) })
  }
  size.addEventListener('input', () => {
    render(fixedCrop(crop.x + crop.width / 2, crop.y + crop.height / 2, size.valueAsNumber))
  }, options)
  form.addEventListener('change', readFields, options)
  form.querySelector('[data-reset-crop]').addEventListener('click', () => render(initial), options)
  form.querySelector('[data-cancel-crop]').addEventListener('click', () => dialog.close(''), options)
  form.addEventListener('submit', event => {
    event.preventDefault()
    readFields()
    dialog.close('apply')
  }, options)
  return new Promise(resolve => {
    dialog.returnValue = ''
    dialog.addEventListener('close', () => {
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
    const crop = await selectCrop(dialog, image, { signal, nextLabel, aspect, selection })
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
