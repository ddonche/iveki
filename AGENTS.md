# Iveki development

Iveki starts as a basic Twitter-style social network. Keep a single account, social graph, set of shared content services, and set of participation rules across public portals as the product expands.

## Development order

1. Application and database foundation
2. Registration and authentication
3. User profiles
4. Foundational permissions and privileges
5. Following and unfollowing users
6. Creating social posts
7. Profile timelines and social feeds
8. Universal linking
9. Social-post replies using the existing Saloon reply implementation in `sheriffcloud`

Complete and verify the basic social network through step 7 before moving to universal linking or discussions. Use the architecture specification to inform design within the current scope. Use the Home and Profile mockups for the basic social network.

Build portals before adding forums. Reuse the social-post reply engine for forums.

## Implementation rules

- Use the Node.js and Express modular monolith and versioned PostgreSQL migrations. Keep identity, authorization, social content, media, and views in their existing modules.
- Use the existing account ID for permanent profile addresses. Let members choose a username after SSO signup. Release the previous username when a profile is renamed.
- Use the central policy checks for protected writes and shared visibility rules for every new content reader. Enforce those checks in the backend for both local and hosted environments.
- Track reputation events, privileges, restrictions, assigned roles, and paid entitlements as distinct concepts. Record significant reputation changes and privileged moderation decisions. Leave unconfirmed thresholds and procedures unset.
- Public portal administrators manage presentation and official content. Public participation follows platform rules. Develop review and appeals before adding disciplinary enforcement.
- Read the [Iveki design bible](docs/design-bible.md) before changing an interface. Use the approved mockup and the documented page or card structure for the surface you are editing. Check the other places that render the same component. Before adding a control or instructions, inspect how Iveki already handles the same interaction and reuse its component and behavior where they fit.
- Reuse the panels, buttons, breadcrumbs, navigation links, pills, and responsive columns in `src/ui.jsx`. Their styles are in `public/ui.css`. Use the original React mockups for the light theme in `public/theme-light.css`, including the navy header, white surfaces, and small corner radii. Dark mode uses the Spur palette in `public/theme-dark.css` with the same component geometry. Apply both through the page renderer. Keep forum-specific styling in `public/forum.css` and use the shared primitives when migrating other pages.
- Use Sheriff Cloud OIDC and its Google sign-in as Iveki's primary signup and sign-in. Create an Iveki account from the verified identity with optional profile customization afterward. Keep the projects' application code, data, and build tooling independent.
- Every surface uses the shared UI. Find existing uses of each changed pattern before editing. Add shared variants in `src/ui.jsx` and presentation in `public/ui.css`. Themes supply tokens. Feature styles arrange components within their pages. Remove duplicate implementations when migrating a pattern. The UI check tracks existing exceptions. Changes to the baseline and enforcement files require owner review.
- Run `npm test` before completing a change. Add coverage for changes to authorization, visibility, identity, or database integrity.

See [Iveki architecture](docs/architecture.md) for product direction, current contracts, and planned work.
