# Contributing to 6MM Documentation

Thank you for improving the 6MM documentation.

This repository is public so developers, partners, and readers can suggest improvements. All changes are reviewed before they are merged into `main`.

## How to Contribute

For small fixes, use **Edit this page** from the hosted documentation. GitHub will open a pull request if you do not have direct write access.

For larger updates, open a pull request directly against this repository.

## Source Files

Documentation source files live under:

- `fern/docs/pages/` for English pages
- `fern/docs.yml` for English navigation, tabs, redirects, and site configuration
- `fern/translations/<locale>/` for locales handled by Fern's native localization

List every English source page in `fern/docs.yml` navigation. Generation and
validation use that list directly when pages are added or retired.

English is the source of truth. If an English page changes, regenerate the affected
locales with `npm run translations:generate -- --locales=<locale>`. For a deliberate
manual translation, refresh its source hash with
`npm run translations:refresh-manifest -- --locales=<locale>`.

Incremental generation caches navigation separately from article content.
After editing labels manually, review each affected overlay and run
`npm run translations:refresh-navigation -- --locales=ja,fr` for those locales.
This records the reviewed navigation without changing article hashes or calling
a provider. To replace labels with machine translations, run
`npm run translations:generate -- --locales=ja,fr` after a navigation change.
The `--labels-only` option rebuilds the overlay without touching the manifest.

### Shared sections and examples

Use the English `data-sixmm-canonical-anchor` values in the same order in
translated pages. Keep translated Markdown headings so local bookmarks still
work. For a subsection unique to a translation, give its marker a local ID
and add `data-sixmm-anchor-target` with the closest shared English section ID.
For example, a translated guide may split a single setup section into parts.

```mdx
<span data-sixmm-canonical-anchor="准备工作" data-sixmm-anchor-target="setup" aria-hidden="true"></span>

### 准备工作
```

When renaming a translated heading, preserve its previous bookmark immediately
before the shared marker. For example, use
`<span id="旧标题" data-sixmm-anchor-target="setup" aria-hidden="true"></span>`
above the marker for `setup`. Regeneration keeps these aliases with their shared
sections. Review the mapping manually if the English section is removed.

Run `node scripts/stabilize-heading-anchors.mjs` to rebuild aliases after
editing headings, then `npm run anchors:check`. Review the actual chapter
mapping when combining or splitting sections. The check can detect missing
IDs and changes in order, but cannot infer the meaning of a translation.

After translation generation, run `npm run translations:polish`. The checks
cover all 20 locales, canonical URLs, links, code samples and prediction
example amounts. Simplified Chinese is edited separately and may include
additional references. It should retain the English guide's internal links.

### Front-end assets

Edit the numbered CSS sections in `fern/asset-source/css/`, the host and menu
sources in `fern/asset-source/js/`, and the customer-support sources in
`fern/asset-source/support/`. The Fern interface labels (snapshot 2026-09-30)
and synchronization logic live in `fern/asset-source/interface/`. Keep the
locale and label order in `labels.json` to preserve reverse lookup precedence.
Language codes, display names, and widget aliases are defined in
`scripts/locale-config.mjs`. The language menu, support fallback and
structured data use the same URL locale matcher in `fern/asset-source/shared/`.

Structured data comes from `fern/asset-source/seo/` and the localized tab names
in each `docs.yml`. Edit the card effects, language direction and Safari
recovery scripts in `fern/asset-source/standalone/`.
Run `npm run assets:build` and include the resulting changes to `fern/styles.css`
and the seven top-level scripts in `fern/`. Do not edit these files directly.
The build uses Terser to shorten local names and remove formatting. It preserves
named functions, public properties, script boundaries and load order.
`npm run check` verifies that the artifacts match their
sources, and `npm run fern:dev` rebuilds them before starting the preview.

Run `npm run assets:build` after changing English titles, descriptions, slugs
or navigation. It also generates `fern/llms.txt` in navigation order. The root
index links directly to each Markdown document and to the translated indexes.
Keep the homepage links in the form `/index.md` and `/ja.md` for English and
Japanese respectively. The generated form `/.md` can return a missing-page
message even with HTTP 200. Check the Markdown heading when testing these links.

Tabs use `skip-slug`, so their sections share the same `/<section>/llms.txt`
paths. Give a repeated section name a unique `slug` in the English navigation.
Keep article URLs in page frontmatter and check that legacy wildcard redirects
leave the section indexes reachable. `npm run assets:check` checks for conflicts.

CSS files are concatenated in numeric order to preserve the existing cascade.
The build groups interface labels by their ordered keys. The browser loads the
same stylesheet and scripts in the same order.

## Validation

Use Node.js 22 to match CI (Node.js 20+ is required). Run validation before opening
a pull request:

```bash
npm ci
npm run check
```

For changes to scripts, styles, or navigation, also run the browser regression
suite. CI runs this suite for every pull request:

```bash
npm ci --prefix tests/browser --ignore-scripts
npm --prefix tests/browser run install:browsers
npm run browser:check
```

The suite tests the custom UI in Chromium and WebKit with simulated Fern routing
and customer-support services. It does not publish or send production requests.

For changes tied to Fern's renderer, start `npm run fern:dev -- --port=3010`
and run `node tests/browser/preview-smoke.mjs` separately. It exercises real
preview routing, scrolling, a TOC jump and the theme control. The separate
`load-performance.mjs` and `scroll-performance.mjs --probe-toc-scope` scripts
sample public pages on demand; they are not required in CI.

## Content Standards

Good 6MM documentation should be:

- Accurate and current
- Clear enough for engineering teams to implement
- Precise about security, signing, credentials, custody, and trading risk
- Written for partners, developers, and operators rather than for marketing copy
- Consistent across all supported locales

Do not include:

- API secrets, private keys, tokens, passwords, or credentials
- Internal-only endpoints, dashboards, logs, or unreleased infrastructure details
- Customer data, partner-specific business terms, or private operational incidents
- Unsupported SDK methods or behavior that has not been released

## Pull Request Checklist

Before requesting review:

- Confirm the affected pages and navigation entries are correct.
- Update or regenerate all affected locales.
- Run `npm run check`.
- Add screenshots or context when the change affects layout, navigation, or downloads.

Maintainers may ask for product, engineering, security, or legal review depending on the content area.

## Contribution Terms

By submitting a contribution, you agree that 6MM may use, edit, publish, and
distribute your contribution as part of the official 6MM documentation and
related materials.
