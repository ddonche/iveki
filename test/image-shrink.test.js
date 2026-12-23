import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { maxEdge, shrinkImage } from '../src/image-shrink.js'

const noise = (width, height) => {
  const raw = Buffer.alloc(width * height * 3)
  for (let at = 0; at < raw.length; at += 1) raw[at] = (at * 2654435761) >>> 24
  return sharp(raw, { raw: { width, height, channels: 3 } })
}

test('Images: a large photo is shrunk to the size limit, rotated upright, and stripped of metadata', async () => {
  const big = await noise(3200, 2000).jpeg({ quality: 95 }).toBuffer()
  const shrunk = await shrinkImage(big, 'image/jpeg')
  const meta = await sharp(shrunk.body).metadata()
  assert.equal(shrunk.mime, 'image/jpeg')
  assert.equal(Math.max(meta.width, meta.height), maxEdge)
  assert.ok(shrunk.body.length < big.length / 2, `${big.length} -> ${shrunk.body.length}`)

  const turned = await noise(1000, 500).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'someone' } } }).toBuffer()
  const upright = await sharp((await shrinkImage(turned, 'image/jpeg')).body).metadata()
  assert.deepEqual([upright.width, upright.height], [500, 1000], 'the picture is turned the way it was meant to be seen')
  assert.equal(upright.exif, undefined, 'no metadata is kept')
})

test('Images: a large PNG and WebP are shrunk in their own format; small, compact ones and GIFs are stored as they came', async () => {
  const png = await noise(2400, 1600).png().toBuffer()
  const smallPng = await shrinkImage(png, 'image/png')
  assert.equal(smallPng.mime, 'image/png')
  assert.equal((await sharp(smallPng.body).metadata()).width, maxEdge)
  const webp = await noise(2400, 1600).webp({ quality: 95 }).toBuffer()
  assert.equal((await sharp((await shrinkImage(webp, 'image/webp')).body).metadata()).format, 'webp')

  const tiny = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png({ compressionLevel: 9 }).toBuffer()
  assert.ok((await shrinkImage(tiny, 'image/png')).body.equals(tiny))
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
  assert.ok((await shrinkImage(gif, 'image/gif')).body.equals(gif))
})

test('Images: something that is not a readable image is refused', async () => {
  await assert.rejects(shrinkImage(Buffer.from('89504e470d0a1a0a' + '00'.repeat(32), 'hex'), 'image/png'), { status: 400 })
})
