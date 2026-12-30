# Wikitext in Iveki

Iveki is not another MediaWiki. This document says which parts of MediaWiki's syntax Iveki reads, what each becomes, and how we know it
reads them correctly. It is written for the importer first (MediaWiki and Fandom), and the same reader is meant to serve Iveki's own
source view and source editing later.

## The rule

Every construct falls in one of three groups.

1. **Content** is read and becomes a document node: paragraphs, headings, lists, tables, links, images with captions, footnotes, quotes,
   code, line breaks, rules, bold, italic, underline, strike, superscript and subscript.
2. **Styling and layout** is understood and normalised, not kept: inline `style=`, `class=`, `align=`, colours, widths, floats, wrapper
   `<div>` and `<span>`. Iveki's themes decide how things look. Where styling carries a meaning (an image floated right, a thumbnail),
   the meaning is kept (`align`, `size`) and the CSS is dropped.
3. **Everything else** stays in the article as quoted original source and is counted in the import report. Nothing is dropped silently.

If a construct needs the host wiki to give it meaning (its interwiki table, its namespaces, its Lua modules, the current time), it is group 3.

## Layers

MediaWiki reads a page in layers. Iveki follows the same order, because the result depends on it.

| Layer | What it is | Iveki |
| --- | --- | --- |
| 1. Preprocessor | Comments, `<nowiki>`, `<noinclude>`, `<includeonly>`, `<onlyinclude>`, `{{templates}}`, `{{{parameters}}}`, parser functions (`#if`, `#ifeq`, `#switch`, `#expr`, string functions), magic words | **Import only.** The expander in `src/mediawiki-expand.js` runs the wiki's own Template pages. Iveki articles have no templates: a repeated structure is a pattern. Calls that cannot run (Lua `#invoke`, missing templates) go to group 3, or the page is rendered by the source wiki's server. |
| 2. Blocks | Paragraphs, headings, lists (`*` `#` `:` `;`), indentation, horizontal rules, preformatted lines (leading space), tables `{| |}`, block HTML | Content. |
| 3. Inlines | Bold and italic quotes, internal links, external links and bare URLs, categories, files and images with their options, HTML character references, allowed inline HTML tags, `<ref>` and `<references>` | Content. |
| 4. Extension tags | `<ref>`, `<references>`, `<nowiki>`, `<pre>`, `<gallery>`, `<poem>`, `<syntaxhighlight>`, `<code>` | `ref`, `references`, `nowiki`, `pre`, `code`, `gallery` (an image per item) and `poem` are read. `syntaxhighlight` becomes a code block. |
| 5. Page controls | `__TOC__`, `__NOTOC__`, `#REDIRECT`, `{{DEFAULTSORT}}`, `{{DISPLAYTITLE}}` | `#REDIRECT` becomes an alias. Categories become tags. The rest is ignored; Iveki builds its own contents list. |
| 6. Fandom | `<infobox>` (portable infobox), tabs, galleries, `{{#invoke}}` modules | **Built.** A template written as `<infobox>` XML is turned into Fandom's own HTML with the call's parameters (`portableInfobox` in `mediawiki-expand.js`) and converts to a pattern named after the template; server-rendered `aside.portable-infobox` converts the same way. Tab views (`wds-tabs`, Tabber) become one section per tab. `<gallery>` becomes one image per line. Modules (`#invoke`) are group 3. Tests: `test/fandom.test.js`. |

## What each construct becomes

| Wikitext | Iveki |
| --- | --- |
| `== Heading ==` | heading (levels 2 and 3; deeper levels become level 3) |
| `''italic'`, `'''bold'''`, `<u>`, `<s>`, `<sup>`, `<sub>`, `<code>` | marks |
| `* a` / `# a` / `** b` | bullet and ordered lists, nested |
| `; term : definition` | bold term followed by its definition |
| `: indented` | paragraph (indentation is styling) |
| leading space | code block |
| `----` | horizontal rule |
| `[[Page]]`, `[[Page|label]]`, `[[Page#Section]]` | link to the article in this portal's wiki |
| `[http://x label]`, bare URLs | external link |
| `[[Category:X]]` | tag |
| `[[File:Name.png|thumb|right|caption]]` | image with caption, size and side. Files are downloaded into Iveki images. |
| `<gallery>` | one image block per item |
| `{| |}` tables | table (cells, header cells, colspan, rowspan, caption); cell styling is dropped |
| `<ref>` and `<references/>` | footnotes, in order |
| `{{Infobox …}}` calls | a pattern, named after the template, with the call's parameters as fields |
| Navigation-box templates | a horizontal pattern, named after the template |
| `<nowiki>`, `<pre>` | literal text, code block |
| HTML comments | removed |
| `<br>`, `<hr>`, `<blockquote>`, `<center>`, `<div>`, `<span>`, `<small>`, `<big>`, `<font>` | line break, rule, quote; the others are unwrapped |
| `<script>`, `<style>`, `<iframe>`, event handlers, `javascript:` links | never kept |

## What Iveki does not do

- It does not run templates in Iveki's own articles. Imports expand them once, from the wiki's own Template pages.
- It does not run Lua, tabs, maps, maths, timelines, interwiki links, ISBN auto-links or language conversion.
- It does not copy MediaWiki's quirks that exist only for compatibility with old content (unclosed tag repair beyond what the reader needs,
  `{{{{{x}}}}}` preprocessor edge cases).

## How we know it reads wikitext correctly

MediaWiki publishes the tests it runs against its own parser: `tests/parser/parserTests.txt`, wikitext paired with the HTML MediaWiki
produces. The corpus is GPL licensed, so it is not kept in this repository; `scripts/wikitext-conformance.mjs` downloads it into
`.data/wikitext/` and runs Iveki's reader against it.

```
node scripts/wikitext-conformance.mjs --show 20
node scripts/wikitext-conformance.mjs --section "Block-level"
```

HTML is compared by structure only (tags, link targets, text). Classes, ids, styles and wrapper elements do not count, because group 2 says
they are not kept.

`test/wikitext-scope.json` lists the cases that are skipped, each with its reason (host-wiki behaviour, languages, Lua, extensions Iveki
does not provide, editing behaviour). A case is never skipped without a written reason. `test/wikitext-baseline.json` records the number
of in-scope cases that match; `test/wikitext-conformance.test.js` fails if the number goes down (it is skipped when the corpus has not been
downloaded). MediaWiki's file has little on lists, tables, links and images, so Iveki keeps its own cases in the same format in
`test/wikitext-cases.txt` for those.

### Baseline

Same corpus, same scope file, 308 in-scope cases: the old regular-expression reader matched 56%, the parser in `src/wikitext-parser.js` matches
231 (75%). What still fails is almost all template-engine edge cases (templates with invalid names, templated attribute lists, MediaWiki's own
error messages for loops and missing templates), plus a handful of exact-markup cases such as mismatched bold/italic across links. Those are
tracked in the runner's output (`--show N`) and the baseline in `test/wikitext-baseline.json` only goes up.

## Iveki's own source language

Iveki articles are written in the same wikitext (`src/wiki-source.js`). Every article has **View source** (`/wiki/<article>/source`), which shows the
source on the article's page in place of its text, and members who can edit it have **Edit source** (`/source/edit`), which opens the regular editor with the text as source. The writer turns the stored document into wikitext and the reader turns it back; `test/wiki-source.test.js` checks that a document
survives the trip unchanged. Where Iveki needs more than MediaWiki has, it adds to the syntax:

| Document | Source |
| --- | --- |
| image (id, alt, size, side, caption) | `[[File:<image id>\|thumb\|right\|alt=Alt\|Caption]]`, `size=full\|half\|thumb\|mini\|icon`, `left\|center\|right` |
| citation (source id, locator) | `<ref cite="<source id>">locator</ref>` |
| footnote | `<ref>text</ref>` |
| link to a page of this portal's wiki | `[[Title\|label]]`; any other site address `[/p/portal/forum label]` |
| infobox pattern | `{{Pattern name \| Label = value}}`, shown read-only in the source view; its fields are edited with the infobox form |

Text that would read as markup is written with character references (`&#91;` for `[`), so what you see in the source reads back as the same text.
Source is saved by the editor's own save, with its title, infobox, categories, drafts and citations library, and a form opened on an older revision is refused.

## The reader

The reader replaced the regular-expression renderer with a parser that follows MediaWiki's order of work and produces an Iveki document
directly, without going through HTML. The same parser reads the source view and, later, source editing.

1. **Follow MediaWiki's passes** instead of independent regular expressions: protect literal text, clean HTML tags against an allow-list,
   table syntax, headings and rules, links and images, bold/italic with MediaWiki's apostrophe rules, then the block pass for lists,
   definition lists, preformatted lines and paragraphs.
2. **Output Iveki nodes** (paragraph, heading, lists, table, image, footnote, marks).
3. **Report, never drop**: any construct in group 3 becomes quoted source with its name in the import report.
4. **Round trip**: a writer turns a document back into the same markup, so "view source" shows what was imported and edits can be saved.
