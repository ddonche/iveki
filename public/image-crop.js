const types = ['image/png', 'image/jpeg', 'image/webp']
const maxUploadSize = 4 * 1024 * 1024
let choosing = false

function selectCrop(dialog, image, { signal, nextLabel, square, selection }) {
  const form = dialog.querySelector('form')
  const apply = form.querySelector('[data-apply-crop]')
  const size = form.elements.cropSize
  const canvas = form.querySelector('canvas')
  const context = canvas.getContext('2d')
  const original = { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }
  const maxSide = Math.min(original.width, original.height)
  const initial = square ? squareCrop(original.width / 2, original.height / 2, maxSide) : original
  const scale = Math.min(1, 900 / Math.max(original.width, original.height))
  canvas.width = Math.max(1, Math.round(original.width * scale))
  canvas.height = Math.max(1, Math.round(original.height * scale))
  dialog.toggleAttribute('data-square-crop', square)
  form.querySelector('[data-square-size]').hidden = !square
  form.querySelector('[data-crop-help]').textContent = square
    ? 'Drag the square to reposition it, or change its size below.'
    : 'Drag to select what to keep, or enter the crop in pixels.'
  size.max = maxSide
  let crop = original
  let drag

  function squareCrop(centerX, centerY, side) {
    const width = clamp(side, 1, maxSide)
    return {
      x: clamp(centerX - width / 2, 0, original.width - width),
      y: clamp(centerY - width / 2, 0, original.height - width),
      width, height: width,
    }
  }

  function render(selection) {
    crop = selection
    for (const [name, value] of Object.entries(crop)) form.elements[name].value = value
    if (square) size.value = crop.width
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
    if (square) {
      const { x, y, width } = drag.previous
      render(squareCrop(x + width / 2 + end.x - drag.start.x, y + width / 2 + end.y - drag.start.y, width))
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
    if (square) {
      const side = crop.width
      render(squareCrop(number('x') + side / 2, number('y') + side / 2, side))
      return
    }
    const x = clamp(number('x'), 0, original.width - 1)
    const y = clamp(number('y'), 0, original.height - 1)
    render({ x, y, width: clamp(number('width'), 1, original.width - x), height: clamp(number('height'), 1, original.height - y) })
  }
  size.addEventListener('input', () => {
    render(squareCrop(crop.x + crop.width / 2, crop.y + crop.height / 2, size.valueAsNumber))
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

export async function chooseImageCrop(file, { signal, nextLabel, square = false, selection, onSelect } = {}) {
  if (!types.includes(file.type) || !file.size) throw new Error('Choose a PNG, JPEG, or WebP image.')
  if (choosing) throw new Error('Finish cropping the current image first.')
  choosing = true
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode().catch(() => { throw new Error('This image could not be opened.') })
    signal?.throwIfAborted()
    const dialog = document.querySelector('[data-image-crop]')
    const crop = await selectCrop(dialog, image, { signal, nextLabel, square, selection })
    if (!crop) return null
    signal?.throwIfAborted()
    const { x, y, width, height } = crop
    if (width === image.naturalWidth && height === image.naturalHeight) {
      if (file.size > maxUploadSize) throw new Error('Crop this image to fit the 4 MB upload limit.')
      onSelect?.(crop)
      return file
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d').drawImage(image, x, y, width, height, 0, 0, width, height)
    const encode = (type, quality) => new Promise(resolve => canvas.toBlob(resolve, type, quality))
    let blob = await encode(file.type, .94)
    if (blob && blob.size > maxUploadSize) blob = await encode('image/webp', .88)
    if (!blob?.size || blob.size > maxUploadSize) throw new Error('Try selecting a smaller area to fit the 4 MB upload limit.')
    onSelect?.(crop)
    return new File([blob], file.name ?? 'image', { type: blob.type })
  } finally {
    URL.revokeObjectURL(source)
    choosing = false
  }
}

export async function uploadEditorImage(file, mode, { signal } = {}) {
  const response = await fetch('/forum-images/' + mode, {
    method: 'POST', headers: { 'Content-Type': file.type, Accept: 'application/json' },
    body: file, redirect: 'error', signal,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.message)
  return result.url
}
