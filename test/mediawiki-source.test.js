import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discoverApi, listTitles, readPages, safeGet } from '../src/mediawiki-source.js'

const reply = body => ({ bytes: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)), type: 'application/json' })

test('MediaWiki source: finds the API from the page, lists titles across continuations and reads exports in batches', async () => {
  const calls = []
  const get = async href => {
    calls.push(href)
    const url = new URL(href)
    if (url.pathname === '/') return reply('<link rel="EditURI" type="application/rsd+xml" href="//wiki.example/w/api.php?action=rsd">')
    if (url.searchParams.get('meta') === 'siteinfo') {
      return url.pathname === '/w/api.php' ? reply({ query: { general: { sitename: 'Everwind', generator: 'MediaWiki 1.39' }, statistics: { pages: 1807 } } }) : { bytes: Buffer.from('nope') }
    }
    if (url.searchParams.get('list') === 'allpages') {
      return url.searchParams.get('apcontinue') ? reply({ query: { allpages: [{ title: 'B' }] } }) : reply({ continue: { apcontinue: 'B' }, query: { allpages: [{ title: 'A' }] } })
    }
    if (url.searchParams.has('export')) {
      const titles = url.searchParams.get('titles').split('|')
      return reply(`<mediawiki>${titles.map(title => `<page><title>${title}</title><ns>0</ns><revision><text>Text of ${title}</text></revision></page>`).join('')}</mediawiki>`)
    }
    throw new Error('unexpected ' + href)
  }
  const site = await discoverApi('https://wiki.example/', { get })
  assert.equal(site.api, 'https://wiki.example/w/api.php')
  assert.equal(site.statistics.pages, 1807)
  assert.deepEqual(await listTitles(site.api, 0, { get }), ['A', 'B'])
  const pages = []
  for await (const page of readPages(site.api, ['A', 'B', 'C'], { get, batch: 2 })) pages.push(page.title + ':' + page.text)
  assert.deepEqual(pages, ['A:Text of A', 'B:Text of B', 'C:Text of C'])
  await assert.rejects(discoverApi('https://nowhere.example/', { get: async () => { throw new Error('down') } }), /Could not find a MediaWiki API/)
})

test('MediaWiki source: refuses addresses that are not public websites', async () => {
  for (const address of ['http://127.0.0.1/api.php', 'http://localhost/', 'http://10.0.0.5/', 'ftp://example.com/', 'https://user:pass@example.com/', 'http://169.254.169.254/latest/meta-data/']) {
    await assert.rejects(safeGet(address), Error, address)
  }
})
