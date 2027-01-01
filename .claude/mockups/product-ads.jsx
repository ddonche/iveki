// Mockup: a tiny ad for one of the makers' own products at the bottom of the sidebar, and links in the footer. Never in the feed or under content.
// The ad is built like Home's Active goal card: a heading that says who it is from, then a portal row (logo, name, what it is), then a link that says where it goes. New: nothing.
import React from 'react'
import { Action, Panel } from '../../src/ui.jsx'

export const products = [
  { id: 'vekke', name: 'Vekke', href: 'https://vekke.net', line: 'Online strategy board game', link: 'Play at vekke.net' },
  { id: 'holster', name: 'Holster', href: 'https://holster.sheriffcloud.com', line: 'App for notes and passwords', link: 'Try it at holster.sheriffcloud.com' },
  { id: 'sheriff', name: 'Sheriff Cloud', href: 'https://sheriffcloud.com', line: 'Build a website and we host it', link: 'Start one at sheriffcloud.com' },
]

export function SideAd({ product, picture }) {
  return <Panel className="ui-panel-inset feed-progress" data-ad="side" data-product={product.id}>
    <div className="ui-panel-heading-row"><h2 className="ui-panel-heading">Also made by Iveki</h2></div>
    <ul className="home-portal-list"><li className="home-portal-row">
      <a className="home-portal-link" href={product.href}>
        <span className="portal-mark" aria-hidden="true"><img src={picture} alt="" /></span>
        <span className="home-portal-name">{product.name}</span>
        <span className="home-portal-description">{product.line}</span>
      </a>
    </li></ul>
    <div className="feed-progress-achievement-links"><a href={product.href}>{product.link} →</a></div>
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
