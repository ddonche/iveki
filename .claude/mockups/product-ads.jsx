// Mockup: ads for the makers' own products, in the three rotating spots and the footer. The words are each product's own.
// The side card is a Panel; the wide one is the feed's ContentCard with FeedCardBody, as it is. New: only the picture on the side card.
import React from 'react'
import { Action, ContentCard, FeedCardBody, Panel } from '../../src/ui.jsx'

export const label = 'From the makers of Iveki'
export const products = [
  { id: 'vekke', name: 'Vekke', href: 'https://vekke.net', title: 'Vekke: a modern abstract strategy game', button: 'Play Vekke',
    line: 'Two players, five to ten minutes a game. Built around routes, sieges and positional control.' },
  { id: 'holster', name: 'Holster', href: 'https://holster.sheriffcloud.com', title: 'Holster: your operational memory', button: 'Try Holster',
    line: 'Notes, files, lists, passwords, keys, snippets and links, in one place instead of scattered across five apps.' },
  { id: 'sheriff', name: 'Sheriff Cloud', href: 'https://sheriffcloud.com', title: 'Sheriff Cloud: make the site, publish the site, move on with your life', button: 'Create your site',
    line: 'Fast, hosted websites with a clean browser editor. Docs, blogs, wikis and simple sites.' },
]

export function SideAd({ product, picture }) {
  return <Panel className="ui-panel-inset product-ad" data-ad="side" data-product={product.id}>
    <h2 className="ui-panel-heading">{label}</h2>
    <a className="product-ad-picture" href={product.href}><img src={picture} alt={product.name} /></a>
    <strong>{product.title}</strong>
    <p className="muted">{product.line}</p>
    <Action href={product.href}>{product.button}</Action>
  </Panel>
}

export function WideAd({ product, picture, spot }) {
  return <ContentCard className="feed-card" data-ad={spot} data-product={product.id}><div className="feed-card-inner">
    <FeedCardBody id={`${spot}-${product.id}`} kicker={label} title={product.title} href={product.href} excerpt={product.line} thumb={{ src: picture, alt: product.name }} />
  </div></ContentCard>
}

export function FooterProducts() {
  return <nav aria-labelledby="footer-products">
    <h2 id="footer-products" className="ui-panel-heading">More from us</h2>
    {products.map(({ id, name, href }) => <a key={id} href={href}>{name}</a>)}
  </nav>
}

export function MockupControls() {
  return <Panel className="ui-panel-inset mock-controls">
    <span className="muted">Mockup:</span>
    <Action type="button" size="small" data-show="home">Home</Action><Action type="button" size="small" data-show="reading">Reading a post</Action>
    <Action type="button" size="small" tone="primary" data-next>Next page load</Action><Action type="button" size="small" data-dark>Dark</Action>
  </Panel>
}
