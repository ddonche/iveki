# Iveki architecture

## Product

Iveki is a unified social network for knowledge, intellectual exploration, education, and rational discussion. The product recognizes well-reasoned, good-faith contributions and encourages unfamiliar topics and opposing perspectives. Discover ranks public discussions by recent engagement. Following is chronological. Product policy for evaluations will be defined separately.

## Application and data

Express owns HTTP and sessions. React renders the shared interface on the server. PostgreSQL owns accounts, profiles, relationships, content and policy history. The storage adapter owns avatar and banner files. Development writes to a local directory. The proposed hosted environment stores images in a private Supabase bucket and serves them through the same application route.

SQL migrations live in `migrations` and run in order under a PostgreSQL advisory lock. Applied migrations have recorded checksums. Use a new migration for schema changes. Use UUIDs for entity identity, foreign keys for references, and transactions for writes affecting multiple records.

Authentication resolves to a permanent Iveki account. Public signup uses Google's sign-in through Sheriff Cloud OIDC. The first verified sign-in provisions a profile with a unique two-word handle. The handle is drawn from a curated word list and claimed in the same database transaction as the account. Members can edit their username in Settings and optionally enter a separate display name. With that field blank, the profile and bylines show the current username. Provider emails and names are outside the public profile data. Repeat sign-in uses the same account by matching the issuer and subject. Local development and existing password accounts use salted hashes. Application sessions are opaque tokens held in HTTP-only cookies and hashed in PostgreSQL. The app validates the origin of same-site write requests.

## Authorization and content access

`can` is the shared authorization entry point. Meaningful write routes authorize on the server inside the transaction that owns the change. Account edits also enforce ownership. Policy definitions can admit members, require configured reputation, or require an explicit grant. An active restriction overrides other ways of earning that permission. Record grants, restrictions, and resets in an append-only decision history. Record reputation changes as idempotent events keyed by contribution or source.

The initial policy enables profile updates, account updates, follows, posts, and replies for members. Replying has its own permission. Evaluation, flagging, and reviewing are named capabilities with requirements pending. No default scoring formula is defined. Assigned roles and paid entitlements remain separate from earned privileges as those features arrive.

The temporary super admin override uses `IVEKI_SUPER_ADMIN_ID` in the Fly application environment. It applies to the authenticated account with that permanent ID and grants implemented privileges across public content and portal management. Article edits credit the signed-in editor in revision history. Remove the setting from `fly.toml` and redeploy to return the account to regular privilege checks.

Content records have stable IDs and explicitly record authorship, ownership, publication, visibility, and moderation. Each content type has a specialized table referencing that identity. The direct post route and all current feeds share the same rule for displaying published, public, visible content.

## Addresses

- Profiles have a permanent `/u/{accountId}` address using the account UUID. It redirects to `/u/{username}` once the member chooses a username. Renaming releases the old handle for reuse.
- Members can generate and preview an available two-word username in profile settings. Saving the profile claims the selected username.
- No address a reader sees contains a UUID. Independent posts use `/u/{member}/post/{slug}`, where the slug comes from the title or the first words and repeats get a numeric suffix (`-2`). A forum topic uses `/p/{portal}/forum/{category}/topic/{slug}`. A Rabbit Hole fact uses `/rabbit-holes/{slug}` and a trivia question `/trivia/{slug}` or `/p/{portal}/trivia/{slug}`, each unique across the site. Blog posts use `/u/{member}/blog/{slug}` and `/p/{portal}/blog/{slug}`.
- A reply is addressed by its number in its discussion, `{discussion address}/reply/{number}`, and the thread anchors it as `#reply-{number}`. Numbers are assigned in order and never change or repeat. The reply's ID stays in the page as `data-reply-id` for scripts.
- Slugs and numbers are assigned by the database when the row is written. The old `/post/{id}`, `/post/{id}/reply/{replyId}`, topic-by-ID, `/rabbit-holes/{id}` and `/trivia/{id}` addresses, and `#reply-{id}` anchors, still work and redirect to the readable address. Routes keep working on IDs internally: `src/addresses.js` rewrites a readable address to its ID form before routing and redirects ID addresses to the readable form. Build links with `postPath`, `discussionPath`, `discussionReplyPath`, `focusedReplyPath`, `rabbitPath` and `triviaPath` from `src/links.js`, passing the item (with its `slug`, `number` and author) rather than only an ID.
- Posts and replies recognize plain `u/{username}`, `u/{accountId}`, `u/{member}/post/{slug}`, `u/{member}/post/{slug}/reply/{number}`, `post/{id}`, and `post/{id}/reply/{replyId}` references, including their relative paths and URLs on the configured Iveki origin. Permanent profile references show `u/{currentUsername}` or the member’s display name when they have no username. Linked content uses the same visibility rules as direct navigation.
- Publishing a post or reply saves the account behind each typed username reference. Names that are unclaimed at publication stay plain text. Older username references without a saved account still resolve by username.
- A portal has a stable internal ID and a public `/p/{portal}` address chosen at creation. Features will live below that address at `/p/{portal}/{feature}/{content}/{subcontent}`.
- Bare Iveki addresses such as `u/{username}`, `post/{id}`, and `p/{portal}` are quiet links.
- Use the shared CopyReference control to copy a quiet content link as `[[p/programming]]`, `[[u/goblin_king]]`, or `[[p/programming/wiki/ruby-on-rails]]`. Explicit bracketed addresses work in plain and rich content and accept optional labels such as `[[p/programming|Programming]]`. Within a Wiki article, `[[Ruby]]` resolves in the article's own wiki. When new content such as course lessons gets a public route, add that address to the shared reference parser and use the same copy control.
- Posts and replies support `@{username}` with autocomplete and an in-app mention notification. A mention resolves to a permanent account at publication and displays the current username. Repeated mentions within a post or reply deliver one entry per recipient. A direct reply and mention to the same person share the reply notification. Reserve `@` for person mentions and reuse this behavior as new content types ship.

## Public participation and moderation

Public portal administrators manage organization, enabled features, presentation, and official content. Platform participation rules apply uniformly across public portals. Community flags are educational review requests with a reason and room for the author to participate. Reports of platform rule violations follow a distinct disciplinary process. Significant moderation actions need review and an audit trail.

Public portal creation is a standard member permission. Portal settings require both ownership and the Iveki `portal.update` permission. Each portal appears in the public directory. Owners (and site admins) can set its name, description, accent color, public welcome message, square image, and 5:2 banner directly from the Portal Card or in General settings. Image and banner uploads use the same storage as profile images. Confirmed deletion removes the portal and its media from public pages and releases its address. Moderation of other members and their contributions remains subject to separate platform permissions.

Portal creators choose Community for shared topics and organizations or Creator-run for their own work. Owners of existing portals can classify them in settings. Any Creator-run portal can become Community. Community is a permanent choice. Future stewardship and archive rules will protect other members' contributions when a portal changes hands or closes. Iveki also provides 20 official Community topic portals (`is_official = true`, one for each top-level Wiki knowledge domain, owned by the non-login `Iveki` system steward account) with pre-seeded Forum categories, enabled Wikis, and pre-populated local Wiki subcategories so members always have neutral, ready-made spaces for discussion and wiki contributions.

Public portal creation appears on the creator's profile and in Discover. Following shows activity from followed people only. The Portals tab shows activity from portals a member has joined. Activity rows show the portal image and offer a Join or Leave control. Joining controls feed delivery. Permissions stay with the relevant actions. As portal forums ship, the feeds will surface topics from the full Saloon-style forums.

The public portal home opens on a mixed activity feed in its center column. Forum topics, replies, and articles published in the portal's enabled Wiki appear newest first. Reply entries link to the exact reply. Wiki entries keep their original publication date and show a summary from the current revision with the infobox image or first inline image when available. The feed applies shared content visibility and the same reachable-ancestor rules as forum threads. Blog posts and shareable course milestones can enter the same stream as those features ship.

The shared left-rail Portal Card (matching the User Profile Card on `/u/<username>`) shows the portal's name, address (`p/slug`), accent/banner/image, description, membership, owner/settings action (plus direct Edit banner and Edit image controls for managers), and an extensible vertical section list with live counts (Activity, Members, Forum, and Wiki when enabled) across portal Activity, Members, Forum, and Wiki directory pages. Deep pages (individual Wiki articles, editors, and portal settings) rely on breadcrumbs rather than a sticky top portal bar. As more portal modules ship, add their links and counts to the Portal Card navigation list and `/portals` card metrics under their own availability rules.

Community adjudication, appeals, eligibility requirements, and exceptional intervention procedures remain to be defined. Paid portal administration will be scoped to the paid community.

## Interface and roadmap

- [x] **Portal discovery** shows new portals by creation date and highlights active discussions by the number of distinct people who publicly replied to someone else's topic in the past seven days. Readers can join directly from the directory and see which portals they have already joined.

Home and Profile mockups establish the dark navy header, amber primary controls, light cards, layouts, and typography. The render layer shares the header, profile identity, cards, and form fields. Implement new controls as their backed functionality arrives. The first profile supports display name, username, biography, website, avatar and banner.

Iveki's light theme follows the React mockups with a navy header, white cards, subtle gray borders, and blue-toned text. Both themes use the same compact corner radii and the orange from the Iveki logo and default avatar. Dark mode uses the Spur palette. The sun or moon in the header switches appearance. Settings can restore the device preference, which also applies by default. Appearance is saved in the browser and applied before rendering.

Use `ContentCard` for posts, forum topics, and portal cards. Its shared rules in `public/ui.css` highlight the border and shadow on hover or keyboard focus. Use `CardTitleLink` for linked titles.

Links inside authored content and its editor use the existing orange `--ui-accent` token in both themes. They inherit the surrounding font weight and gain an underline on hover or keyboard focus. Missing Wiki pages use the theme's red text color. Navigation and article metadata use their own shared component styles.

Use `Tabs` from `src/ui.jsx` for horizontal navigation and filter tabs. The shared tab styles in `public/ui.css` define their spacing, typography, hover, focus, and selected states. Page styles may position the tab bar within its layout.

Each account receives a randomly assigned built-in avatar. Members can choose another built-in avatar or upload their own photo. Removing an uploaded photo restores the selected built-in avatar.

Build and verify the basic social network in the order recorded in [Iveki development](../AGENTS.md). Registration, profiles, permissions, following, posts, timelines, feeds, and universal linking come ahead of discussions.

Social-post replies adapt Saloon’s parent pointers, inline composer, indentation reset, and branch ordering from `sheriffcloud/src/site/pages/ForumThread.tsx` and its database migrations. Each reply belongs to one discussion and can point to a parent reply in that same discussion. Public discussions retain a placeholder for deleted replies with visible descendants. Private or moderated ancestors still hide their branches. The discussion module is shared infrastructure for future content types. Build portals before adding forums, then reuse the module for forum topics.

See the [Saloon reference for portal forums](saloon-reference.md) for the creator’s category controls, public forum layout, and discussion behavior traced to SheriffCloud source.

Each portal has a public Forum with creator-managed sections and categories. Sections group categories in the public navigation and topic composer. A category has its own color, display order, and stable address within its portal. Deleting a section ungroups its categories. Deleting a populated category moves its topics to another category in the same portal and old topic and reply links resolve to their new location. Members with the platform topic privilege can publish within a category. Topics and social posts share replies, profile references, notifications, likes, and Saved. Topic publication writes the content and category association in one transaction. Portal deletion requires the forum to have no topics until a discussion-preserving closure workflow exists.

Forum topics and all replies (both social-post and forum-topic replies, including editing) use the same TipTap controls for formatting, links, code blocks, inline image uploads, and inline citations and footnotes. Social posts and quotes offer a lightweight collapsible **Sources** drawer for attaching structured Web, Book, or Journal sources without adding rich-text clutter. Published citations and footnotes on posts, forum topics, and replies render inside a compact, **collapsed-by-default** `Sources` disclosure bar below each item; clicking an inline `[1]` marker automatically opens that item's drawer and jumps to the source. Iveki stores a validated rich document alongside its plain-text preview and renders the document using its own templates. Topic tags are optional and filter the forum list. Images use Iveki media storage and take on the visibility of their published topic or reply. Legacy text remains readable and opens as plain text in the editor.

Readers can fold a reply’s descendants while keeping that reply visible. Deep branches continue at the margin after three visible tiers. The “You are here” trail identifies the current reply and links to its ancestors. Reply permalinks open the path to the target. Inline posting and sorting preserve the reader’s other folds and drafts.

- [ ] **Isolate** keeps the selected post, topic, or reply and its immediate replies visible. It collapses deeper replies and other branches. Exiting Isolate restores the reader’s previous thread view. Focus keeps deeper replies visible and muted.

Signed-in readers can jump to their first unread reply in a post or forum topic, including a reply in a folded continuation. A reply becomes read after its byline stays visible for half a second. Receipts are private to the reading account. The reader’s own replies and replies beyond the thread’s current visibility are outside that account’s unread list.

Social posts and replies support up to four PNG, JPEG, WebP, or GIF images with editable alt text. Social and forum composers use the same image upload flow for file uploads and pasted images. Authors can crop still images before uploading. GIF uploads preserve the original file and its animation. Readers can enlarge images in place in posts, topics, and replies. Attachments use private storage and follow discussion visibility rules. External HTTP and HTTPS links in content are clickable. Social posts and replies can show one optional preview with the external title and thumbnail when available. Recognized YouTube links show a click-to-play inline player in social posts, social replies, and forum discussions. The original link stays available.

Forum topic and portal activity cards show published images and YouTube previews. Social posts, forum topics, quotes, and bookmarks use the same expandable text preview wherever they appear as cards. The preview keeps media outside the text limit and leaves the card's discussion link available.

Members with the applicable privileges can edit or delete their own posts and replies. Editing keeps the permanent content address. Deleting a post removes its discussion from public views. In-app notifications record new follows, replies, and mentions in the same transaction. The inbox and unread badge apply current discussion visibility. Opening a notification marks it read. Members can mark all as read, delete individual notifications, or clear their read notifications. Replies, mentions, follows and invitations are also emailed, following the member's email settings. The emails wait for the transaction to be saved (`flushNotificationEmails` in `src/db.js`) and go out one at a time.

Posts and replies have public like counts and private bookmarks. A member’s Saved page lists their bookmarks newest first and applies the same visibility rules as the original post or reply.

Following and profile timelines merge original posts and reposts, showing the newest activity for each original. Profile activity also shows public portal forum topics, forum replies, and Wiki publications. Wiki edits appear in article history. A quote is a post with its own content and a live preview of its original. When the original is unavailable, its reposts drop out of timelines and the quote keeps its commentary with an unavailable preview.

The reply UI adapts Saloon’s compact rows, connectors, participant avatars, and branch summaries to Iveki’s visual style. Clicking a reply count opens the thread. Clicking Reply opens the composer below the relevant post or reply. Participant counts use distinct account IDs and the visible discussion. A top-level branch needs a reply when it contains only its author’s replies. Branch prompts invite other participants to respond. Readers can prioritize these branches or sort by the number of people who joined.

Recommended replaces Hot Content. It draws from public content of the last 14 days, excludes the member's own posts and the last 200 items they were shown (`iveki.feed_seen`), and fills each page about half with the newest items (followed accounts and joined portals weighted higher), a quarter with recently engaged items, and a quarter with other items, chosen by seeded weighted random with author spacing. Signed-out readers get the same mix without seen memory. The **Latest** quick pick shows public activity newest first, including posts that have yet to receive engagement. Discover, forum, and category lists offer a **Needs a reply** filter for non-questions that have no public, reachable reply from another account. Forum filters combine with tags.

**Question** is available alongside **Opinion** and **Claim** in social posts and portal forums. Discover, forum, and category lists have **Questions** and **Unanswered** views. A question remains unanswered until at least one visible, reachable reply is marked correct. Clarification and discussion use the regular reply flow. Members with the platform's `answer.mark` privilege can mark several replies and remove their own marks. A mark stores the current selection only, with one mark per member per reply. All readers see the checkmark and count. Readers who lack the privilege see a disabled checkmark with an explanation. Marks remain attached to their replies when a question changes type and count only while the root is a question. Explicit grants provide initial access while the reputation and privilege criteria are developed.

**Issue** is available in social posts and forum topics. An issue starts open. Its opener can resolve it with an optional note or link and reopen it later. Resolving an issue records the outcome for that thread, keeps replies open, and awards no reputation. Wiki articles take replies at the bottom of the article, like any other post, and have no separate Discussion page.

Members with posting permission can create posts from their own profile using the same composer as Discover. Publishing from a profile returns to that member’s timeline.

Structured citations, evaluations, educational review, courses, payments, streaming, and richer discovery are future scope. Use the shared content and identity contracts as those features come into scope.

## Wiki and portal wikis

The site-wide Wiki at `/wiki` includes standalone articles and articles originating in portals. Its landing page starts with title search and recent articles, with a subject grid under Browse by subject. Category pages show breadcrumbs and the current category’s immediate subcategories. Article pages use the Wiki mockup’s breadcrumb and On this page outline, built from the published headings. Wikis are off by default. The portal owner can enable or disable the wiki in Portal settings. Disabling it hides the Wiki tab and pauses contributions while keeping placements, categories, and the public article URLs. Deleting a portal removes its placements and the origin reference. Standalone articles use `/wiki/<article-slug>`, and articles created in portals use `/p/<portal>/wiki/<article-slug>`. Each namespace keeps a unique slug for each article, with numeric suffixes for collisions. The namespace and slug survive title changes and portal deletion. Existing ID-based article and revision URLs redirect to their readable addresses. Older public revisions retain their attached images as long as the article remains public.

The starter taxonomy has 20 main categories and 159 subcategories. An author selects a main category and can optionally refine it to a descendant. In a Creator-run portal the main category is optional, and an article without one appears in the site-wide Wiki outside its categories. Main category pages include articles assigned directly and throughout their descendants. Category IDs and URLs survive renames and moves. Article classification uses a separate relation so changes to the category tree never require rewriting article bodies. The current publishing form records a single primary category.

The `wiki.category.edit` privilege allows a member to add, rename, or move categories, and recategorize articles without changing their revisions. Access starts with explicit grants. Members can publish standalone articles or contribute to a portal wiki, and can edit the articles they authored. Editors can save their work as a private draft while the current revision stays public. Assign authority to take an article offline through a separate platform privilege with its own grants and restrictions.

Articles in a Creator-run portal have a level that the portal's owner sets for the whole wiki (`portals.wiki_access`) or for one article (`wiki_articles.access`, empty to follow the wiki). Public: anyone reads and any member edits. Locked: anyone reads, and the owner and the people they name (`portal_wiki_editors`) edit. Hidden: only the owner reads or edits, and site administrators can open it. Creator-run wikis start Locked. The level replaces the author's own right to edit, and a Locked or Hidden wiki takes new articles only from the people who could edit them. Community portals and the site-wide Wiki have no levels. `canEditArticle` and `canAddArticle` in `src/policy.js` decide every article write, including Quests, drafts, tags, and source edits. A hidden article's content row is `private`, which database triggers keep in step, so `publicContent` leaves it out of every reader. A reader that should include the owner's hidden articles uses `readableArticle`. Hidden writing earns no rewards and is not sent to the link index. Pictures shared with a public article move to that article. A portal with hidden articles cannot be deleted or become Community. The site-wide category and subject curators can still classify a locked article, since that work belongs to the site.

Each enabled portal wiki can have its own category tree. Its owner manages the tree and local article classifications through the portal settings privilege. Authors can optionally choose a portal category when contributing. Local classification belongs to the placement, and site-wide classification belongs to the article. Portal wikis offer both sets of filters, and the site-wide Wiki uses the global taxonomy.

### Planned Wiki work

1. **Article authoring and reading pilot**
   - [ ] Use **Ruby on Rails** as the first encyclopedia article for testing reading, editing, and revision history. Its Sheriff Programming page is the reference for the richer article layout. Keep **Actions** as a documentation example for the Goblin portal, where the portal provides the language context. Use it to test heading levels, inline and fenced code, tables, and dividers.
   - [x] Add optional infoboxes using Sheriff-style patterns. Portal owners define ordered fields and an optional image in the portal Wiki. Authors choose a pattern in the visual article form and supply their own values. Blank fields are hidden in the published infobox. Each article revision keeps the pattern version and values it used. Previously saved custom infoboxes remain editable.
   - [x] Let portal owners share patterns in the site-wide Wiki library and fork a shared pattern into their portal. A fork credits the exact source revision and has independent fields and sharing settings.
   - [x] Insert citations in the article editor. Reuse web, book, and journal sources with optional page or section locators, and render numbered or APA-style references from the saved revision.
   - [ ] Keep the summary, source attribution, categories, and aliases available as metadata.
   - [x] Use the article's reading rail for **On this page** and **What links here**. List public articles that link from their current body or infobox, with their Wiki of origin. Show ten per page and start collapsed above ten.
   - [x] Add a Wiki option to the link picker. Search articles across portal and site-wide wikis, show the source portal when titles repeat, and let the author choose the link text. Save the target's stable ID.
   - [ ] Reuse the picker for previous, next, and related articles. Add subject targets when subject pages exist. In the Sheriff import preview, show wikilinks whose targets need a match and preserve their labels.
   - [x] Link full Wiki paths such as `p/some-portal/wiki/ruby` and `wiki/ruby` in posts, replies, forum topics, Wiki article bodies, and infobox values. A field such as Languages can mix several paths with ordinary text.
   - [x] Resolve short links such as `[[Ruby]]` and `[[Ruby|the language]]` to an article address in the source article's Wiki. Use a full Wiki path or the article's exact slug to link to another version.
   - [x] Show missing article addresses in red. Readers with article creation privileges can publish at the linked address.
   - [x] Reuse the six-avatar stack for distinct contributors from revision history and show the last updated date. Display linked site-wide and portal category paths in the article's Categories section.
   - [ ] Add a contributor summary to the article's History page alongside the credits on individual revisions.
   - [x] Reply at the bottom of the article through the shared reply system.
   - [x] Reuse inline image upload, paste, crop, and click-to-enlarge. Click an image in the editor to set its Trailboss-style size and alignment, edit its caption and alt text, or replace it in place. On wider screens, left- and right-aligned smaller images let text wrap beside them. Each revision keeps its own image and layout.
   - [ ] Add a YouTube insert control. Show the player preview in the editor and render a click-to-play block at that spot in the article. Use the same YouTube handling as the rest of Iveki. Track the interactive Goblin REPL as a separate embed capability.
   - [ ] Add an admonition block with a visual type picker for Note, Tip, and Warning. Support formatted text and links inside it. Verify the type and contents survive publishing and reopening the article.
   - [x] Add **View source** on published Wiki articles, shown in place on the article page, and **Edit source** in the regular editor for users who can edit them.
   - [ ] Let editors switch between source and visual modes within the same draft. Support editing the article body, wikilinks, citations, footnotes, and infobox values directly in source. Both modes use the same validation, permissions, preview, and revision history. Verify that switching modes preserves content and link targets.
2. **Subjects, aliases, and search**
   - [x] Give each subject a stable ID, a public page (`/wiki/subject/<slug>`), a display name, a short disambiguating description, and searchable aliases. Keep subjects separate from categories, article titles, and revisions. Group independently written articles under the same subject, even across portal and category boundaries.
   - [x] Add an optional Subject field in the article editor sidebar. Suggest matching subjects and aliases using the selected category as a ranking hint and showing the matched alias and short description when a name could mean more than one thing.
   - [x] Auto-create a new subject when the first article names a new topic, let authors pick an existing match or publish without a subject, and let curators with `wiki.subject.curate` edit subjects, add/remove aliases, link unassigned articles without creating a revision, and merge duplicates with permanent slug redirects.
   - [x] Test with real articles: different Bruce Lee titles and an alias converging on one subject, two distinct Mercury subjects (planet and element) ranked by category hint, publishing with the subject field blank, and curator merges with redirects.
3. **Wiki homepage**
   - [x] Follow the homepage mockup's search masthead, horizontal Browse by subject grid with colored category icons, and contribution rail. Use the clean mockup styling and shared Iveki components.
   - [ ] Group matching articles by subject in search and surface unassigned articles separately. Use real articles and counts in the homepage modules. Add the featured subject and in-place previews once there are real versions to browse.
4. **Cross-portal sharing and forks**
   - [x] Share the same article into another portal wiki with its own local category and an explicit update mode: **Follow latest** (live pointer) or **Pin exact revision** ("use this exact version always"). Preserve the article's identity, authorship, subject, and revision history.
   - [x] Route edits or edit proposals on a shared article upstream to the original article rather than creating an accidental fork. Keep forking an explicit, deliberate editor-first action ("Fork" -> choose destination -> customize in editor -> publish) from a specific source revision into an independently editable article under the same subject (auto-creating a subject from the original title if none exists yet). Show GitHub-style Share/Fork split counters, origin/fork provenance, and dedicated **Shared in** and **Forks** lineage views.
5. **Comparison and discovery**
   - [ ] Compare what versions say and link back to their sources. Start with measurable lists such as Most shared this week. Define the role of evidence, reviews, flags, and reputation before labeling a list Most trusted.
   - [ ] Evaluate upstream review and merge, requested subjects, Needs attention, and Iveki News links as follow-on ideas from the mockup.
6. **Sheriff import & wiki planning**
   - [x] Add a paste-to-draft import in the Wiki editor for supported Markdown formatting and Sheriff wikilinks. Keep unknown directives, pattern fields, and unsupported media and metadata as literal source in the draft for review.
   - [x] Support **Stub** and **Wanted** article statuses with top-of-article admonition notices, automatic `Stub pages` and `Wanted pages` category pills, dedicated `/wiki/wanted` & `/wiki/stubs` (and per-portal `/p/<portal>/wiki/wanted` & `/p/<portal>/wiki/stubs`) maintenance pages, community adoption of wanted pages, and a visual **Seed wiki** builder (`/p/<portal>/settings/wiki/seed` and `/wiki/seed`) where you add category groups and paste article titles one per line or comma-separated, preview before creating, and never overwrite existing articles.
   - [ ] Import a Sheriff article from its original source into an editable Iveki draft. Use the Sheriff **Ruby on Rails** article as the first test and **Actions** to cover documentation formatting. Preserve headings, lists, tables, code, media, admonitions, patterns and infobox values, categories, citations, footnotes, and wikilink labels.
   - [ ] Preview the converted article before publishing. Keep the original source available for comparison and identify formatting that needs review, missing media, and links that need a destination. Once single-article conversion is reliable, reuse it for portal-wide migration so links between imported articles resolve to their Iveki destinations.

## Trivia

Members publish trivia from the header create menu, a notebook's composer, a portal’s Trivia section, or Quests. A question has four shuffled choices, one correct answer, optional tags, and optional uploaded image and YouTube media. A portal question credits its author and portal. Published portal questions appear in the portal's Activity, in Home → Portals for joined portals, in Discover, and in Following for readers who follow the author. The portal’s General settings can pause its Trivia section and hide its questions from play while preserving scores and posts. The server records one scored attempt per player and keeps the answer key private until that player answers. Public profiles show attempts and accuracy. Site-wide Trivia serves one unanswered question at a time, with portal and tag filters and a private recent-answer history. Skipping advances the round without recording an attempt. Publishing earns one point and the configured Trivia Civic Work wage in Inoran Marks. The site administrator can import up to 500 questions per JSON batch at `/trivia/seed`. Imported questions are attributed to the administrator, appear in Trivia, and carry zero points and payouts.

## Rabbit Holes

A Rabbit Hole is a collaborative chain of "Did you know…" facts. Anyone can extend any fact, not only the newest, so a hole branches into a tree. Each fact only has to relate to its immediate parent and names the connection in up to 40 characters.

- **Facts are their own kind of content, not posts.** Each fact is a `kind='rabbit'` content row plus an `iveki.rabbit_facts` row that holds the text, parent, depth, connection and optional source. There is no `iveki.posts` row, so a fact is never counted, listed, reposted or quoted as a post and `/post/<id>` does not exist for it. A fact has no replies, likes or discussion. Its card has Share and notebook save in the usual bottom row and the standard flag in the header. Notebook saves and flags attach to the fact's own content id. The hole id is the first fact's content id, and every fact has its own address, `/rabbit-holes/<fact id>`, so shares and notebook links open that fact. Facts are limited to 280 characters, a hole to 500 levels, and the author (or an administrator) can edit a fact's text from the gear, which marks it Edited, or delete it while no other visible fact builds on it. Edit and delete use the `rabbit.edit` and `rabbit.delete` owner privileges. Payouts are not reversed by an edit or delete. Nobody can extend their own fact: the next fact in a chain has to come from another member, so a hole is a community effort. A hole's page is a feed in the standard narrow column: the facts above the one you opened, that fact, and the facts after it opening beneath it. A fact with siblings shows "Branch n of m" and has arrows on the card that swap in the neighbouring fact in place (`/rabbit-holes/<id>/sibling?step=±1`). A fact's card opens its follow-up facts in place (`/rabbit-holes/<id>/next` returns the fragment). Each follow-up is a card of its own that opens the same way, and the add-a-fact form sits at the end of each list.
- **Where facts appear.** The header create menu and a notebook's composer offer **Rabbit Hole** (`rabbit.create`). Facts render as a navy game card with the path so far, the connection, the source, and **Take it further** in feeds, notebooks, profile timelines, the Home → Rabbit Holes tab (`/?type=rabbit`) and the fact's own page. The directory at `/rabbit-holes` has search and Active, Newest, Deepest and My holes tabs. A fact page offers Read, Tree and Map views.
- **Sources.** Posting a fact needs a source link or an explicit "no source" tick. Anyone can add a source to their own unsourced fact. Adding one to another member's fact needs 15 reputation (`rabbit.source`, no training tier).
- **Rewards.** Each payout settles immediately from the Treasury at the admin-editable Civic Work rates: `rabbit_fact` 0.010 IM, `rabbit_source_own` 0.010 IM, `rabbit_source_other` 0.020 IM. A fact earns one point, and so does a source added by its author. Payout ledger references are `rabbit_fact` and `rabbit_source`. A payout the community later judges wrong is refunded rather than held back.
- **Flags.** Any signed-in member can flag a fact with harm, housekeeping or accuracy flags and **Doesn't connect to its parent**, with no reputation or training. Rabbit Hole flags never carry a reputation penalty or a fix window. An accuracy flag shows the flagger's note on the fact as a community note until a moderator or the author clears it. Argument-fallacy flags do not apply. Pages that list a fact use the Rabbit Hole flag list, so a mixed feed offers that list on every card; the backend rejects rabbit-only flags on other content.
- **Planned.** A gear menu on feed cards (like, award, share, collect, flag), a focused-chain Tree variant, and a hole stats popover.

## Reputation and educational review

Reputation uses small, transparent `+1` quality awards backed by the append-only `iveki.reputation_events` ledger. Hearts, reposts, quotes, bookmarks, and receiving replies earn zero reputation.

- **Trophy awards (`contribution.evaluate`, unlocked at 5 rep):** Members who earn the privilege can click the trophy button beside Like on another member's public question, post, forum topic, reply, or specific Wiki article revision (`target_revision`) to award `+1 rep` (and reverse `-1 rep` if removed). Self-awarding is blocked, and non-admin evaluators have a rolling 5-awards-per-24-hours budget so quality endorsements remain scarce.
- **Small edits and clearing history (Creator-run portals only):** A save marked **Small edit** updates the current revision in place when the same member wrote it. The portal owner can clear their own older revisions from the History page. Another member's revision, an imported one, and one that is embedded, forked or awarded are never replaced or cleared, and clearing also keeps a revision that another member's edit followed. Revision numbers are not reused, so numbers can have gaps; use `revision_count`, `previous_revision` and `next_revision` instead of arithmetic. Editors send `revisedAt` with `revision`, because a small edit keeps the number.
- **Wiki revision diffs & per-revision awards:** Every Wiki revision page (`/wiki/<slug>/history/<rev>`) displays a structured line- and word-level diff against the previous revision (or any chosen `?from=<rev>`), including title, citation, and infobox changes, with a per-revision Trophy button that credits the exact contributor (`wiki_article_revisions.author_id`) who made that edit. The Revision History list (`/history`) exposes direct **View diff** links and per-revision Trophy controls for every revision.
- **Answer marks (`answer.mark`, unlocked at 10 rep):** Marking another member's reply as a correct answer on a Question awards `+1 rep` (and reverses `-1 rep` if unmarked). Self-marks award zero rep.
- **Duplicate questions (`question.duplicate`, unlocked at 15 rep):** Trusted members can mark a Question as *"This question may have been already asked"* linking to an existing public Question or Wiki article. Locked duplicates pause new replies and leave the Unanswered queue; the question's author can submit an explanation via *"This is a different question"* to immediately reopen replies, after which reviewers can clear or confirm and re-lock the mark.
- **Profile reputation & privileges (`/u/<username>/reputation`):** Displays the member's privilege ladder and append-only reputation history.

Educational flags should explain the specific issue and how to address it. Open flags can reduce promotion in discovery. Readers and authors can see what needs work and how to request review after a revision. Resolving a flag restores normal eligibility for promotion. Define review eligibility and safeguards against abusive flagging before connecting flags to ranking. Platform rule reports retain their distinct disciplinary workflow.

One option is to let members submit educational flags for review after a short lesson, including members with zero reputation. An upheld flag can then affect discovery. The filing threshold remains open. Show reputation requirements on locked controls once those thresholds are set.

When members qualify for a new earned privilege, teach them what it does and how to use it in context before they activate it. Define the guidance and activation criteria alongside each privilege.

### Planned media & UI work

- [x] Add interactive cropping, zooming, and drag-to-reposition controls when uploading or adjusting profile avatars, profile banners, portal icons, and portal banners (matching the 1:1 avatar/icon and 5:2 banner frames, with automatic client-side resizing).
- [x] **Wiki Contributions (`/wiki/contribute`, `/p/<portal>/wiki/contribute`)**: Gamified, 2-column desktop / mobile-friendly micro-contribution interface breaking encyclopedia building into bite-sized tasks (Phase 1: missing **Infobox fields** and **Introductions**, built on an extensible mode registry for future Sections, References, Verification, and Images). Dynamically queries missing fields and intros, narrows by category/subcategory/field, attaches optional bare-URL sources directly into article citations (with a **Keep URL** pin across cards and 1-click reuse of existing article citations), creates attributed revisions, tracks points (`1 pt` infobox field, `5 pts` short intro / `10 pts` for 100+ words, `0 pts` for N/A & Unknown housekeeping, no URL farming bonus) and per-category stats in `iveki.wiki_contributions` separately from Reputation (surfaced on member profiles at `/u/<username>` and `/u/<username>/contributions`), and skips redundant `"Name"` pattern fields.
- [ ] **Help & Onboarding documentation:** Write clear user-facing documentation explaining how **Wanted** pages graduate to **Stubs** (writing an introduction vs. filling infobox facts), how **Wiki Contribution Points** work alongside privilege-unlocking **Reputation**, and how portal wikis, patterns, and citations fit together.
- [ ] **Restore the deleted tests:** `test/app.test.js` and `test/quests.test.js` were deleted in `1bfa9cb` so a pull request could pass CI. They held the account, authorization and visibility coverage and the courses, quests and Rabbit Hole form tests. Recover them from `1bfa9cb^`, fix the stale ones and any real bugs they find, and re-add them in chunks (accounts, authorization and visibility first).
- [ ] **Footer pages:** The footer shows muted placeholders for pages that do not exist yet. Write and link: About Iveki, What's new, Contact, Community guidelines, Appeals / report a problem, Terms of service, Privacy policy, Cookie notice, Help / FAQ. The legal pages need owner-approved wording.
- [ ] **Portal themes:** write and build the theme system described in "Portal themes (planned)": stable class names, token-only stylesheets, the three authoring levels, validator, disable switch and recovery.
- [ ] **MediaWiki and Fandom import:** build the importer described in "MediaWiki and Fandom import (planned)".
- [ ] **Home feed performance:** the Hot ranking runs one large query per page load for every visitor (signals from replies, awards, reposts, notebooks and likes, plus candidates from posts, portal activity, topics, wiki articles, rabbit facts and trivia). Compute the shared ranked list about once a minute into a small table and read it per request; build Following and Portals from that list filtered by follows and joined portals; replace the per-row seen check with a short per-visitor list. Keep the current ranking formula. Fan-out on write only if the member count calls for it.
- [ ] **Import safeguards:** stop an import when disk use passes a configurable share of the disk; a sample mode (first 100–200 pages); skip an article whose source revision is unchanged; track media and backlinks per import so removing it clears them; run imports in a separate worker instead of the web process.
- [ ] **Scale checks:** run two or more app machines with one always on, use Supabase's connection pooler once there are several, and make other write-on-read paths fail softly like the feed's seen list.
- [x] **The Inoran Digital Economy (`docs/inoran-economy.md`, `/bank`, `/treasury`, `/bank/admin`):** Implemented Phase 1 double-entry digital currency (**Inoran Marks**, `1,000,000,000.000 IM` capped founding supply stored in integer milli-Marks, zero-sum ledger entries with ordered row locks): **National Treasury** public transparency dashboard with official 1 Mark & 5 Marks banknote specimens, **Bank of Inora** deposit interface with daily rolled-up Civic Work statements (click-to-expand detail) and atomic member-to-member transfers, configurable Civic Work payouts wired directly into **Wiki Contributions** (plus migration `048` back-pay for prior contributions), and automated velocity review flags with admin payout-pause and Treasury clawback controls.


## Feature guides

Each feature's main page (Home, Portals, Wiki, Notebooks, Courses, Trivia, Rabbit Holes) carries a plain-language **feature guide** card: a heading, one sentence, and an optional longer explanation. Guides are database content (`iveki.feature_guides`, `iveki.feature_guide_translations`), one row per feature and language, and fall back to English field by field. The explanation is a restricted rich-text document (no images or citations) that goes through the shared forum document parser. A page shows no card until its guide has been written, except to people holding `guides.edit`, who see a prompt to write it. Those people edit in place; every save is recorded in `iveki.feature_guide_edits` with what it replaced. Readers choose one of three levels per guide: open, summary (the default), or a "?" icon beside the page title. The level lives in the `iveki_guides` cookie so the server renders it without a flash. Pages add a guide with `<FeatureGuide feature="…" />` and, where the page has a `PageHeading`, `titleAside={<GuideIcon feature="…" />}`. New features also need an entry in `guideFeatures` in `src/feature-guides.js`.

## Wiki quick previews

A wiki article can carry a separately written **quick preview**: a short rich-text explanation (text and links, no images, up to 1,200 characters) stored on the revision (`preview`, `preview_set`). A revision that does not send the field leaves `preview_set` false, so the most recent set value carries forward; sending an empty value clears it. Links to existing wiki articles are tagged `data-wiki-preview` wherever content is rendered (`prepareContentBodies` records `wikiArticleId` on each link). Hovering or focusing such a link on desktop, or tapping it on a touch screen, opens `/wiki/preview/:id` in the shared preview popover: the authored preview when there is one, otherwise the automatic excerpt, thumbnail and infobox facts, always ending in a "Read full article" button. Links inside a preview get their own previews. Feature guides are separate from this and are written independently.

## Counts and fork relationships

Every count beside a label (tabs, buttons, panel headings, rail links, directory rows) uses the shared `Count` pill from `src/ui.jsx` (`.ui-count` in `public/ui.css`). Do not put counts in parentheses or add per-feature count styles. Locale strings carry the label only. A forked article shows a banner naming the original, the revision it was forked at, whether the original has changed since, and a one-line explanation of what a fork is. An article that has been forked shows the forks beside a link to all of them. The Subject card shows article and portal counts with labels and is hidden when the subject has only one article (curators still see it).

### Guide banner (three levels, in place)

Every feature page and the Quests page use the shared `GuideBanner` (`src/feature-guide.jsx`, styles `.ui-guide*` in `public/ui.css`). The banner is one line (icon, "What is X?" and one sentence), opens to up to three steps (icon, title, sentence), and "Read more" shows the full rich text below the steps. Nothing links the reader away; links belong in the text the admin writes. The level is remembered in the `iveki_guides` cookie (`portals:s,wiki:f`). Steps are stored per language in `feature_guide_translations.steps` (migration 095) and fall back to English as a set. Editors with `guides.edit` edit the banner in place.

## Long posts (blog)

A long post is `iveki.content` kind `blog` with a row in `iveki.blog_posts`: title, optional summary, rich body, optional cover image. What a post is made of (text, audio, video, code, image) is worked out from its content on every save and kept in `iveki.content_media_mix`; authors do not set it. Members only ever post as themselves. `portal_id` holds only posts and series from when a portal could publish; they keep their portal and address and can still be edited. Drafts are `publication = 'draft'`, visible only to the author; publishing makes them public, and a published post stays published when edited. Permissions: `blog.create`, `blog.edit`, `blog.delete` (edit and delete are owner-only).

- A published post is read under its own kind: `/u/<member>/video/<slug>`, `/podcast/`, `/music/`, `/audiobook/`, and `/blog/` only for a blog post (`/p/<portal>/…` for a portal's). Links under `/blog/` from before this redirect. Nothing a member sees files another kind under blog. The slug comes from the title at first publish, is unique within the member or portal, and survives title changes. A draft, and editing or deleting any post, is under the kind and id (`/video/<id>/edit`). Reading at an id, under another kind, or at an old `/post/<id>` redirects to the post's own address. Replies, likes and editing run on the id through an internal rewrite.
- The editor is `ForumEditor mode="blog"` with the shared cover picker and sticky `EditorActions`. The home and profile composer opens it in place from Advanced.
- Audio and video can sit inside the writing, as `recording` nodes (`src/editor-recordings.js`, blog document limits only). The toolbar's audio and video buttons put one at the cursor and it uploads while the writer carries on. `iveki.content_recordings` ties each to its post, and saving keeps the table the same as the writing. `iveki.post_media` still holds the one file an episode, song, chapter or video is made of. There is no limit on how many a post holds until the storage allowance is settled.
- Discover (`/discover`) is the one place to browse content across the site. Its type bar switches between All, Podcasts, Music, Blog posts, Audiobooks, and Videos, and each type is a view of that page (`?type=`), never a page of its own. A type is added in `src/discover.js`. Every type can be narrowed by search. Its layout follows the owner's mockup; see the design bible.
- Plays (`src/plays.js`): playing a video sends `POST /video-recordings/:id/played` and counts one view per person per day in `iveki.content_view_counts`. Who was counted is kept for two days, with visitors stored as a keyed one-way code. Playing an audiobook while signed in saves the place in each chapter (`iveki.listening_progress`), which the cover, the chapter page and the feed resume from. An audiobook has an optional narrator, and a music release is an album or an EP; a song in neither is a single.
- The home and profile composer is only a text box, its icons (image, audio, video, quote, citation, emoji) and an Advanced link, and Enter posts. On the Questions tab it posts a question. The quote button swaps the box for the quote maker (`QuoteMaker`, `public/quotes.js`): the words, who said them, an optional source and a design.
- A quote of up to 500 characters without a link is shown as a picture card. Only the words, source, design and arrangement are stored (`posts.quote_*`); `public/quote-designs.js` draws the card in the browser and Save image makes a 1080 by 1080 PNG. The quote mark, typeface, attribution line and iveki.com stay the same on every design. `quoteCard` in `src/designations.js` decides which quotes get a card.
- Advanced opens a wizard in the same place (`public/composer-wizard.js`). It asks what the post is for (Read, Listen, Watch, Mixture), shows only the screens that choice needs, and ends in a preview and Publish. Each part of a post is in the form once, and a screen is a list of the parts it shows, so going back or choosing something else keeps what was entered. Save draft works from the first screen after the choice. The preview posts `intent=preview` to the drafts address: publishing runs in full, the card is rendered, and the transaction is undone. `#long-post` and `#new-<type>-<series>` open the wizard on a type. A notebook's composer keeps its own list of types.
- Podcasts, music and audiobooks are long posts with an audio file, not separate structures. `blog_posts.shelf` (`blog`, `podcast`, `music`, `audiobook`) is the type and decides the Discover tab. An audio post needs its file to publish and can go without text; the file is attached through `iveki.post_media` like any other recording. A blog post may carry audio or video too.
- A podcast, album or audiobook is a row in `iveki.series` with a name, cover and description, owned by a member or portal. `iveki.series_posts` joins its posts to it in order. An episode must be in a podcast, and can carry a season and episode number (`blog_posts.season`, `episode`), which are shown and sent in the feed but do not order the list; a song or story can stand alone. Only the member, or people with `portal.update` on the portal, can make, change, reorder or delete one, and only an empty one can be deleted. All of that goes through `POST /drafts` with an `intent`. Its page is the owner's blog list narrowed by `?series=<slug>`, and `…/blog.rss?series=<slug>` is its podcast feed. Readers see it once something in it is published. Posts without a cover show its cover.
- A video post works the same way with a video file, which we store in R2 and convert ourselves. See [Hosted video](video.md).
- Recordings stream from storage a part at a time, up to 100 MB each.
- Every kind is in the Home, Following, Portals, portal and profile feeds, and videos and audio play there.
- Lists: `/u/:address/<kind>` and `/p/:slug/<kind>` each hold one kind, a member's drafts of every kind are together at `/drafts`, linked from their profile menu. RSS 2.0 at `…/<kind>.rss`; posts emit OpenGraph and Twitter card tags.
- Not built yet: remembering where a listener stopped.

## Portal themes (planned)

A portal looks like its own site (think a Fandom wiki or a Stack Exchange site) while working exactly like the rest of Iveki. One theme belongs to the portal and styles every section of it: wiki, forum, blog, trivia, courses, and later downloads, podcasts and a store. Nothing here is built yet. Today a portal has an accent colour, an icon and a banner.

### What a theme can and cannot do

- A theme changes appearance only. It never changes layout, navigation, button placement, content interactions, reputation indicators, moderation and report controls, mobile behaviour or the in-page guides.
- Themes can set colours (page, cards, text, links, borders, accents), background images and how they repeat and scroll, header artwork, the portal logo, heading and body fonts, and light and dark variants. They can also style infoboxes, cards and lists through the documented class names below.
- Members can switch portal themes off everywhere in their own settings and see the standard Iveki look. This is an accessibility setting and always wins.

### What a theme is

- A theme is a small package: one stylesheet, the images and fonts it refers to, and a manifest (name, author, version). It belongs to an account. A portal applies one theme at a time, so a member can write their own, install someone else's, or have one made. A paid theme is a paid entitlement, kept separate from reputation, privileges and roles.
- A theme may only override the documented design tokens (the CSS custom properties that `public/theme-light.css` and `public/theme-dark.css` already define) and style the documented stable class names. It cannot change the HTML.
- The stylesheet is saved as a file Iveki serves itself (for example `/p/<portal>/theme.css`), so it works with the site's no-inline-style content security policy. Fonts come from a curated list or from the theme's own uploads and are served by Iveki. External URLs are not allowed.
- The portal page scope (one root attribute set from the portal) is the only place theme rules can attach. A theme cannot reach Iveki's header, the site navigation or other portals.

### Making themes easy

Three levels, so most portals never see more than a few controls:

1. Choose a preset.
2. Change about six things: main colour, background image, heading font, body font, header art and logo.
3. Edit the full stylesheet.

A downloadable **starter theme** lists every token and class name with a comment, so authors edit the values they want and delete the rest. A **theme reference page** is generated from the code, so it cannot drift from what Iveki renders. Portal admins see a live preview before saving.

### Stable class names

Wiki pages, infoboxes, categories, forum threads, cards, lists, lessons and (later) products need stable, documented class names. Treat them as a public interface: do not rename or remove one without a deprecation period. Add new ones with the feature.

### Validation, disable and recovery

- On save a validator parses the CSS and rejects: `@import`, external URLs, rules that hide, cover or move Iveki's navigation, moderation, report or reputation controls, and colour pairs that fail contrast (or corrects them).
- Every save is a version and can be rolled back.
- **Use the standard Iveki look** is a single switch for portal admins and for site staff. It turns the theme off until it is fixed.
- `?theme=off` on any portal URL shows the standard look. It is how an admin gets back into a portal whose theme makes it unreadable.

### Open

- Who may change a public portal's theme (earned privilege, community procedure, or paid) is not decided. Personal portals are controlled by their creator.
- Custom domains for portals, themes sold between accounts, and per-section theme overrides are later work.

## MediaWiki and Fandom import (planned)

Goal: move an existing wiki into a portal's wiki without losing its history. The first test is the owner's self-hosted MediaWiki (about 1,700 articles from a Fandom wiki, with images). A Fandom wiki's own export uses the same XML format, so it is tested afterwards.

- Input: a MediaWiki XML export (pages, full revision history, authors, redirects) plus the uploaded files.
- Convert wikitext to Iveki's rich document: links, headings, lists, tables, categories and redirects. Infobox templates map to Iveki's structured infobox fields so the pages become structured, not flat text. Templates and parser functions that cannot be run are expanded when common and listed in an import report when not, never dropped silently.
- Keep authorship and revision history as attributed revisions. Fandom text is CC BY-SA, so attribution must survive.
- Re-host images in Iveki's media store and rewrite references.
- Import into a portal the importer controls, as a dry run with a report first.

### Settled plan

- **Categories become tags.** An article carries any number of tags. A tag can have parents (a tag graph, not a single-parent tree), so "People born in 1979" can imply "People", and looking up "People" includes everything beneath it. The same tag system is meant for all content later, not only the wiki. Each imported MediaWiki or Sheriff category becomes a tag, and its parent categories become the tag's parents.
- **Templates are not run.** Infobox templates map to Iveki's infobox fields. Simple text and formatting templates are converted. Anything else stays in the article as a collapsed, spoiler-style block holding the original wikitext, so the page reads cleanly and nothing is lost.
- **Result log.** The import ends with a report of everything that was not converted, with each unconverted template counted by how many pages it affects, so the most common ones are written first.
- **Worklist.** Every affected page goes on a wanted-pages-style list. A moderator, or anyone with the right permission, works through it and replaces each hidden block, then marks the page done. Reuse the existing wanted and stub list.
- **Order of work.** 1. Tags with parents. 2. MediaWiki import (the owner's Everwind wiki first, then a Fandom export). 3. A Sheriff importer onto the same pipeline, converting Sheriff categories to tags.

### Open: what is bound to categories today

Patterns (infobox field sets) are not bound to categories. An article attaches up to 12 patterns on its own (`articlePatternLimit` in `src/wiki-patterns.js`), and `wiki_patterns` has no category column. The wiki seed form only groups a category name, its starter article titles and the patterns to attach to those starter articles. Categories themselves are used by sidebar menus, Wiki Contributions filters, article addresses and the article's primary category (`wiki_categories` is queried in about a dozen modules). Replacing categories with tags means moving those uses over one module at a time, and does not touch patterns.

### MediaWiki import: export scan (built)

`npm run wiki:scan -- export.xml [report.json]` reads a MediaWiki XML export and reports pages by kind, revisions, contributors,
images referenced, categories, templates (by pages affected), parser functions and page features (tables, galleries, references,
math, HTML). It writes nothing to any database. Its template list is the first cut of the import's result log and shows which
infobox templates need mapping. Next: map infobox templates to Iveki infobox fields, convert wikitext to a rich document, and a
dry run before any article is written. Every public write the importer makes must follow the Tring rules (queue links after commit).

### MediaWiki import: converter (built, not yet wired to a database)

`src/mediawiki-convert.js` turns an export's wikitext into an Iveki article without running any template: a validated rich document
(headings, nested lists, bold and italic, wiki and external links, images through an `imageFor` hook, `<ref>` as footnotes), infobox
facts, navbox groups, category tags, stub status and a log of templates it could not convert (kept as quoted original text).
Verified on a 221-article Everwind export: every document passes `parseForumDocument`, no value passes the 500-character fact limit.
Decisions: an `Infobox …` template becomes a portal pattern (fields read from the template page); a `Navbox` becomes a horizontal
"Below article" pattern (each group is a label and its links); `{{Books}}` becomes an "Appears in:" tag; `{{Stub}}` sets stub
status; `{{Reflist}}` is dropped; spoiler wrappers are logged until Iveki has a spoiler block. Still to build: the import page
(address or XML upload, scan report, Import button), creating patterns and tags, writing articles and revisions with contributor
credit, image import, and the Tring queue after commit.

### MediaWiki import: rendered-HTML converter

The import no longer depends on any wiki's templates. For each article the importer asks the wiki to render the page (`action=parse`), so its own templates, parser functions and tables are already expanded, and converts that HTML (`src/mediawiki-html.js`). Boxes are recognised by layout: a floated label/value table is an infobox (vertical pattern, named after the template call in the page's wikitext whose parameters match its labels, else the shared "Imported infobox"); a table of group/links rows or a `navbox` class is a navigation box (horizontal pattern, named by its title); any other table is a table block. Pages the wiki fails to render fall back to the wikitext converter in `src/mediawiki-convert.js`. Not yet: images, revision history, spoiler blocks.

### MediaWiki import: how a run works (built)

Scan (Portal settings → Wiki settings → Import, read-only): the wiki's API lists articles, templates and categories, reads the wikitext in
batches of 40, reads each article's edit list (timestamps and editor names, no text), expands every template locally from the wiki's own
Template pages (`src/mediawiki-expand.js`; no template names are known to the importer), renders the result to HTML
(`src/mediawiki-wikitext.js`) and converts it with the layout-based converter (`src/mediawiki-html.js`). Only articles that still contain a
call that cannot be expanded locally (a missing template, Lua, another extension) are rendered by the wiki's server. Every request is
written to the job log (`wiki_import_log`), which the page polls.

Import: downloads the image files the articles use (PNG, JPEG, WebP, GIF up to 4 MB) into Iveki images, reads the text of every edit
into `wiki_import_revisions` (a holding table, cleared when the job ends), then writes each article with its whole history: earlier
revisions are inserted directly with their original dates, the newest text goes through the normal revision path. The original editor
names and edit summaries are kept in `wiki_revision_origin`; creation date, edit count and editors in `wiki_article_origin`. Articles
take their original created date. An article holds at most 24 images; later ones are dropped and counted.

Not built: upload of an exported XML file instead of reading the API (images would still need the API), template pages imported as
articles, a template worklist ordered by pages affected beyond the report, spoiler blocks, Sheriff importer on this pipeline.
