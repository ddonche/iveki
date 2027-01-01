// Mockup: a tiny ad for one of the makers' own products at the bottom of the sidebar, and links in the footer. Never in the feed or under content.
// Top row: who it is from on the left, the link on the right, as in Home's Active goal card. Under it, a portal row whose text is a full sentence.
// New: one rule, so the row uses the whole width and its text can wrap (.product-ad in the mockup's build).
import React from 'react'
import { Action, Panel } from '../../src/ui.jsx'

export const products = [
  { id: 'vekke', name: 'Vekke', href: 'https://vekke.net', link: 'Play Vekke',
    line: 'An online strategy board game. Play in 5 to 10 minutes.' },
  { id: 'holster', name: 'Holster', href: 'https://holster.sheriffcloud.com', link: 'Try Holster',
    line: 'An app for your notes, files, lists and passwords.' },
  { id: 'sheriff', name: 'Sheriff Cloud', href: 'https://sheriffcloud.com', link: 'Make a site',
    line: 'Make a website in your browser. We host it for you.' },
]

export function SideAd({ product, picture }) {
  return <Panel className="ui-panel-inset feed-progress product-ad" data-ad="side" data-product={product.id}>
    <div className="ui-panel-heading-row"><h2 className="ui-panel-heading">Also made by Iveki</h2>
      <a className="ui-panel-heading-link" href={product.href}>{product.link} →</a></div>
    <ul className="home-portal-list"><li className="home-portal-row">
      <a className="home-portal-link" href={product.href}>
        <span className="portal-mark" aria-hidden="true"><img src={picture} alt="" /></span>
        <span className="home-portal-name">{product.name}</span>
        <span className="home-portal-description">{product.line}</span>
      </a>
    </li></ul>
  </Panel>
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
    <Action type="button" size="small" tone="primary" data-next>Next page load</Action><Action type="button" size="small" data-dark>Dark</Action>
  </Panel>
}
