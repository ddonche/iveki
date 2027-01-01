// Mockup: a tiny ad for one of the makers' own products at the bottom of the sidebar, and links in the footer. Never in the feed or under content.
// The ad is a Panel holding one of Home's portal rows (home-portal-list), as it is. New: nothing.
import React from 'react'
import { Action, Panel } from '../../src/ui.jsx'

export const products = [
  { id: 'vekke', name: 'Vekke', href: 'https://vekke.net', line: 'Abstract strategy game' },
  { id: 'holster', name: 'Holster', href: 'https://holster.sheriffcloud.com', line: 'Notes, files and passwords' },
  { id: 'sheriff', name: 'Sheriff Cloud', href: 'https://sheriffcloud.com', line: 'Fast, hosted websites' },
]

export function SideAd({ product, picture }) {
  return <Panel className="ui-panel-inset" data-ad="side" data-product={product.id} aria-label="From the makers of Iveki">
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
