# Iveki design bible

Iveki helps people discover subjects, see where knowledge comes from, and join a discussion without losing their place. Give the main content the most visual weight. Keep context close to the content it explains and give secondary controls predictable homes.

## Visual direction

Use the original Iveki React mockups for page structure and the clean light theme. The Home, Profile, Portal, Forum, Forum Post, Comment, and Wiki mockups are the references for those surfaces. Use Saloon in Spur for compact conversation cards, visible provenance, and thread navigation. [Saloon reference](saloon-reference.md)

Use the blue scenic header with pale page backgrounds, white surfaces, and small corner radii in light mode. Use the deeper blue scenic treatment and Spur’s dark palette in dark mode. Use the default avatar orange through the shared accent token for primary buttons, card hover, and link hover. Links inside content use that orange at rest and gain an underline on hover or keyboard focus. Missing Wiki pages are red. Content links inherit the surrounding font weight. Category dots and type or status badges retain their own semantic colors.

Use the same card padding, row alignment, and spacing for the same content family. In a mixed feed, the list owns the gap between entries. Use shared primitives from `src/ui.jsx` and their rules in `public/ui.css`. Use the established icon set and reuse the same icon for the same action. Use the four-square grid for Portals, with the Join and Joined variants for membership. Give icon-only controls accessible labels and visible focus.

## Themes

Choose the site theme in the header or in account settings. System uses the operating system's light or dark preference. Light and Dark can also be selected directly. Red (preview) is an opt-in light theme based on the red Home mockup, with red accents, charcoal text, and neutral surfaces. All three themes use the same header with a 70 px scenic masthead on desktop with the existing Iveki wordmark beside the rocket, the original tagline, a pill-shaped search, and account controls. Preserve the masthead artwork’s aspect ratio and frame the sky and ridge by cropping. Put the main navigation in a separate dark row and inset the hover and active highlights equally within each full-height link. On phones, keep the artwork behind the brand row and use an even row of navigation tabs. Give the brand and controls a dark scrim for legibility. Show a search icon in the mobile masthead. Tapping it opens the search field beneath the wordmark and above the navigation.

Keep palettes and decorative shell assets in `public/theme-*.css`. Theme files override named custom properties on the root element for surfaces, text, accents, focus, and shell artwork. Use those properties in `public/ui.css` and in the shared header stylesheet `public/header.css`. Keep layout and component interaction rules shared. Light and Dark share the blue mural with different scrims and navigation colors. Red uses the original red mural. Use semantic colors for errors, status, and category cues.

## Page structure

- **Home.** Navigation and discovery on the left, feed and composer in the main column, and progress on the right. Show the Portals grid, membership and creation counts where available, and Bookmarks. Keep feed filters and quick picks above the composer.
- **Portal.** Use the shared portal header throughout Activity, Forum, Wiki, their detail pages, and settings. Show the portal image and its `p/slug`, section tabs, membership, and the settings gear for authorized members. Keep portal image management in settings. Use three sidebar links in the settings workspace for General, Forum settings, and Wiki settings. Show General, Categories, and Patterns as tabs within the Wiki settings panel. The Activity page also has its navigation and members in the sidebar. On mobile, keep the image with the name in the compact header and give the main content priority over secondary panels.
- **Forum.** Sections group categories in the sidebar. Give section headings and groups room to scan, and keep the category color dot and topic count with its name. Forum, category, and topic pages share the same navigation and page structure. Article discussions use that forum structure and the same topic and reply components.
- **Wiki.** Portal article breadcrumbs read `p/portal › Wiki › Article title`. The article leads with its title and contributor avatars, with the canonical copy control and updated date aligned right. Keep discussion count, history, and edit icons together above the sticky contents sidebar. Put category links in one compact list. Keep the infobox with the article. In the editor, give pattern and category controls a sidebar beside the writing surface. Keep Save draft beside the publish action and make private work available from My drafts on Wiki pages. Saving a draft keeps the editor’s work private while the current article stays published. Assign authority to remove a public article through a separate platform permission, independent of portal ownership.
- **Site shell.** Render the shared footer on every page. Use the same up and down scroll controls across pages. Keep mobile navigation and editing controls reachable without making readers scroll past desktop sidebars.

## Feed cards

**Profile posts** lead with the author, avatar, and time, with the type badge and more menu in the upper right. Put the post and its media next. Inside the card footer, put the participant avatars on the left and the shared actions on the right.

**Forum topics and forum reply previews** use the same card and row order wherever either appears, including mixed feeds, profile Activity, portal Activity, the forum, and category lists.

1. Put the topic title first, with any badge and more menu in the upper right.
2. Put provenance directly under the title. In a mixed feed it reads `[portal image] p/portal [Join or Joined] › [color dot] Category`. In a single portal or category view, omit the context already named by the page.
3. Follow with the body or excerpt. Topic cards can show media and expand the full body in place. The reply preview is brief and links to the exact reply.
4. Keep tags on the left and actions on the right. In a reply preview, show read-only counts on the right wherever the underlying actions apply. Topic cards keep their normal reply, focus, and engagement controls.
5. Put a divider above the author footer. Place the author avatar, name, and date on the left and participant avatars on the right when available. Identify the actor as having replied on a reply preview.

Use up to six avatars in participant stacks, then show `+N others`. Use round avatars in posts and replies, rounded squares for profile photos and portal marks.

**Activity** includes portal creation, forum topics and replies, and Wiki article publications. Publication cards can show a thumbnail from the article. Wiki edits belong in article history. Keep this rule on profile, portal, following, portals, and Wiki feeds (keeping regular Wiki articles out of general Discover).

## Reading and writing

- **Threads.** Keep replies compact and compose and edit in place. Reset indentation at continuations. Keep the “You are here” trail short and put a parent excerpt where visual placement could mislead. Parent highlights the child and its actual parent until dismissal. Focus opens the paths needed to see every direct reply, highlights those direct replies, and mutes the rest. Deeper descendants stay muted. Keep direct counts consistent with visible thread nodes. Isolate is a future feature.
- **Links.** Keep readable copyable references such as `[[u/username]]`, `[[p/portal]]`, and `[[p/portal/wiki/article]]`. Plain internal paths should also work in content. A bare Wiki name resolves in the current Wiki. Use the full path for cross-Wiki links. Clicking a missing page offers creation when authorized. Open external content links in a new tab. Use the shared hover previews for people and portals.
- **Editors.** Reuse the WYSIWYG toolbar and keep it and the save controls reachable on long pages and in dialogs. Keep the toolbar flush beneath the sticky header when it docks. Use themed dialogs for link text, citations, and media. Offer crop and presentation controls during image insertion where applicable, and let readers open images at full size from both posts and replies.

## Checking a UI change

Open the matching mockup and the existing implementation before editing. Verify the visual hierarchy, row order, icons, spacing, and behavior against both. When a component is shared, check it on different surfaces with actual examples beside each other. For feed work, put a forum topic, forum reply, publication, and personal post next to one another. Check each theme, a narrow mobile viewport, and keyboard focus. Record approved changes to these conventions here when the design changes.
