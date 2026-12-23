import sharp from 'sharp'
import { fail } from './accounts.js'

// Every still image is shrunk before it is stored: no side longer than maxEdge, metadata (including location) removed,
// and recompressed in its own format. A picture that is already small and compact is stored as it came.
// Animated images (GIF, animated WebP) are stored unchanged, within the upload size limit.
export const maxEdge = 1600
const quality = 82
const maxPixels = 80_000_000

sharp.cache(false)
sharp.concurrency(2)

export async function shrinkImage(body, mime) {
  if (mime === 'image/gif') return { body, mime }
  try {
    const source = sharp(body, { limitInputPixels: maxPixels })
    const { width = 0, height = 0, pages = 1 } = await source.metadata()
    if (pages > 1) return { body, mime }
    let pipeline = source.rotate().resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
    if (mime === 'image/jpeg') pipeline = pipeline.jpeg({ quality, mozjpeg: true })
    else if (mime === 'image/webp') pipeline = pipeline.webp({ quality })
    else pipeline = pipeline.png({ compressionLevel: 9, adaptiveFiltering: true, effort: 7 })
    const shrunk = await pipeline.toBuffer()
    const resized = Math.max(width, height) > maxEdge
    return shrunk.length < body.length || resized ? { body: shrunk, mime } : { body, mime }
  } catch {
    throw fail(400, 'That image could not be read. Try saving it again as a PNG or JPEG.')
  }
}
