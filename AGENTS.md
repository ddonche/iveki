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
- Every surface uses the shared UI. **Before writing any new JSX view, form, card, or CSS block**, inspect an existing comparable page (`/people`, `/portals`, Home, or Profile) and reuse its exact component and CSS structure. Never invent bespoke search bars, tabs, dropdowns, image uploaders, composers, or card layouts when one already exists. Add shared variants in `src/ui.jsx` and presentation in `public/ui.css`. Themes supply tokens. Feature styles arrange components within their pages. Remove duplicate implementations when migrating a pattern. The UI check tracks existing exceptions. Changes to the baseline and enforcement files require owner review.
- **Mandatory Component Reuse Map** (always use these canonical components instead of building new ones):
  - Directory search bar → `<SearchForm>` (`src/ui.jsx`, `.members-search` styling)
  - Directory / section filter tabs → `<Tabs panel scrollable>` (`src/ui.jsx`)
  - Entity cards (members, portals, notebooks — directory AND detail/sidebar) → `<EntityCard>` (`src/ui.jsx`, backed by `<EntityStatGrid>`). Never hand-write `.profile-card-hero` / `.profile-card-about` / `.profile-card-actions` outside `src/ui.jsx`.
  - Feed / content cards (posts, forum topics, replies, wiki articles — across Home, Profile, Portals, Forums, Notebooks) → `<FeedCard>` + `<QuickReplyForm>` (`src/ui.jsx`). User posts show a 42px user avatar on top; portal content shows a 42px portal mark on top with compact author credit at bottom left and participant avatar stacks at bottom right.
  - Accent color picker → `<PortalColorField>` (`src/views.jsx`)
  - Choice / visibility selectors → `.portal-options` radio cards
  - Image upload / cover / avatar cropping → `ImageCropDialog` / `chooseImageCrop` (`public/image-crop.js`)
  - Post / entry authoring → `<Composer>` (`src/views.jsx`)
  - Long-form / rich-text authoring (forum topics, wiki articles, course lessons, blogs) → `<ForumEditor>` (`src/views.jsx`, `/assets/forum-editor.js`, `src/forum-document.js`, `src/forum-writing.js`, with `res.locals.forumEditor = true` and `res.locals.forumStyles = true`). **Never** invent plain `<textarea>` Markdown inputs or custom Markdown parsers.
  - Rich-text content rendering → `<DiscussionBody>` (`src/views.jsx`) backed by `rich_body` JSON (`src/forum-document.js`).
  - Embedded / curated content cards → real `<Post>`, `<ForumTopicCard>`, `<WikiPublicationCard>` (`src/views.jsx`) with live `DiscussionActions`
  - Sidebar boxes → `<Panel className="ui-panel-inset">` + `.ui-panel-heading` (`.ui-panel-heading-row` when paired with an action link)
  - Sidebar portal lists (Home & Profile) → `<PortalSidebarList>` (`ul.home-portal-list`, `.home-portal-row`, `<InlinePortalJoin>`)
- Keep site chrome localized. Whenever you add or change user-facing buttons, labels, headings, menus, or helper copy in any JSX view, use `useI18n()` (`src/i18n-context.jsx`) and add/update the matching keys in `src/locales/en.json` and every active locale catalog registered in `src/i18n.js` (`es`, `sv`, `fr`, `de`, `pt`, `ja`). Keep site-chrome localization separate from user-authored content / Wiki article translations.
- Verify UI and build changes quickly with `npm run build` (runs `scripts/check-ui.mjs` + esbuild) and check locale parity across all 7 catalogs. Run `npm test` when explicitly asked or when changing authorization, visibility, identity, or database integrity.

See [Iveki architecture](docs/architecture.md) for product direction, current contracts, and planned work.
