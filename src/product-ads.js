import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { forumImagePath } from './forum-document.js'
import { uuidPattern } from './links.js'

// Small ads for our own products. Everyone sees the same ones, one at a time, and the next in line shows on each page.

export const adLimits = { name: 30, sentence: 60, linkLabel: 14, url: 500 }
// Holds only which ad was shown last, so the next page can show the one after it.
export const adCookie = 'iveki_ad'

const shaped = row => ({ ...row, clicks: Number(row.clicks), picture: row.image_id ? forumImagePath(row.image_id) : `/assets/ads/${row.starter_logo}.webp` })

export async function listProductAds(db) {
  const { rows } = await db.query('SELECT * FROM iveki.product_ads ORDER BY position')
  return rows.map(shaped)
}

// Every page needs the list and it rarely changes, so it is kept for a minute per database. Saving a change clears it.
const cache = new WeakMap()
export async function activeProductAds(db) {
  const hit = cache.get(db)
  if (hit && hit.at > Date.now() - 60_000) return hit.ads
  const ads = (await listProductAds(db)).filter(ad => ad.enabled)
  cache.set(db, { ads, at: Date.now() })
  return ads
}

// The one after the last one shown. A first visit starts anywhere, so no product is always the first that people see.
export function nextProductAd(ads, lastId) {
  const last = ads.findIndex(ad => ad.id === lastId)
  return ads[last < 0 ? Math.floor(Math.random() * ads.length) : (last + 1) % ads.length] ?? null
}

function requireSiteAdmin(actor) {
  if (!actor?.isSiteAdmin) throw fail(403, 'Only site administrators can manage ads.')
}

function adInput(input) {
  const text = (field, label) => {
    const value = inputText(input[field]).trim().replace(/\s+/g, ' ')
    if (!value) throw fail(400, `Enter the ${label}.`, field)
    if (Array.from(value).length > adLimits[field]) throw fail(400, `Keep the ${label} to ${adLimits[field]} characters.`, field)
    return value
  }
  const ad = { name: text('name', 'name'), sentence: text('sentence', 'sentence'), linkLabel: text('linkLabel', 'link words') }
  const address = URL.parse(text('url', 'web address'))
  if (address?.protocol !== 'https:' || address.username || address.password || address.href.length > adLimits.url) {
    throw fail(400, 'Enter a full web address that starts with https://', 'url')
  }
  return { ...ad, url: address.pathname === '/' && !address.search && !address.hash ? address.origin : address.href, enabled: input.enabled === 'yes' }
}

export async function saveProductAd(db, actor, input = {}) {
  requireSiteAdmin(actor)
  const id = inputText(input.adId)
  if (id && !uuidPattern.test(id)) throw fail(404, 'That ad could not be found.')
  const ad = adInput(input)
  const imageId = inputText(input.coverImageId) || null
  await transaction(db, async client => {
    const current = id && (await client.query('SELECT image_id, starter_logo FROM iveki.product_ads WHERE id = $1 FOR UPDATE', [id])).rows[0]
    if (id && !current) throw fail(404, 'That ad could not be found.')
    if (!imageId && !current?.starter_logo) throw fail(400, 'Choose a logo.', 'coverImageId')
    if (imageId && imageId !== current?.image_id) {
      const image = uuidPattern.test(imageId) &&
        (await client.query('SELECT 1 FROM iveki.forum_images WHERE id = $1 AND uploader_id = $2 AND content_id IS NULL FOR UPDATE', [imageId, actor.id])).rowCount
      if (!image) throw fail(400, 'Upload the logo again.', 'coverImageId')
    }
    const values = [ad.name, ad.sentence, ad.linkLabel, ad.url, ad.enabled, imageId]
    if (id) await client.query(`UPDATE iveki.product_ads SET name = $1, sentence = $2, link_label = $3, url = $4, enabled = $5, image_id = $6 WHERE id = $7`, [...values, id])
    else await client.query(`INSERT INTO iveki.product_ads (name, sentence, link_label, url, enabled, image_id) VALUES ($1, $2, $3, $4, $5, $6)`, values)
  })
  cache.delete(db)
}

export async function deleteProductAd(db, actor, id) {
  requireSiteAdmin(actor)
  const { rowCount } = uuidPattern.test(inputText(id)) ? await db.query('DELETE FROM iveki.product_ads WHERE id = $1', [id]) : { rowCount: 0 }
  if (!rowCount) throw fail(404, 'That ad could not be found.')
  cache.delete(db)
}

// Counts the click and nothing about who made it.
export async function countAdClick(db, id) {
  if (uuidPattern.test(id)) await db.query('UPDATE iveki.product_ads SET clicks = clicks + 1 WHERE id = $1 AND enabled', [id])
}
