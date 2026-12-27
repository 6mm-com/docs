import {
  projectRoot, fernRoot, translationsRoot, manifestPath, translationPath, readDocsConfig, readPageTextSync,
  hasPublicRobotsRules, robotsPath,
} from "./documentation-config.mjs";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { inspectLanguageHost, inspectLocaleDirection, inspectStructuredData } from "./test-browser-host.mjs";
import {
  expectedLocales,
  generatedLocaleSpecs,
  generatorVersion,
  createNavigationHasher,
  translationPageHash,
  generatedLocaleCodes,
  parseLocaleSelection,
  widgetLocaleAliases,
} from "./locale-config.mjs";
import { findTranslationQualityIssues } from "./polish-core-translations.mjs";
import {
  frontmatter, hasPageBody, hasPageMetadata, indexingDisabled, inspectPageLinks, internalDestinations, predictionAmounts,
} from "./documentation-text.mjs";
import { pageBookmarks } from "./heading-anchors.mjs";
import { isTableType } from "./translation-text.mjs";
import { orderedBatches } from "./ordered-batches.mjs";
import { activeDocumentationPages, assertSourcePagesListed, navigationOverlayError } from "./documentation-pages.mjs";

const args = [...new Set(process.argv.slice(2))];
if (args.some((argument) => !argument.startsWith("--locales="))) {
  throw new Error("Unknown argument; use --locales=ja,fr or omit it for the full check");
}
const requestedLocales = parseLocaleSelection(args);
const translatedLocales = expectedLocales.filter(
  (locale) => locale !== "en" && (!requestedLocales || requestedLocales.has(locale)),
);
const errors = [];

function splitCodeBlocks(content) {
  const blocks = [];
  if (!content.includes("```")) return { blocks, prose: content };
  const prose = content.replace(/```[^\n]*\n[\s\S]*?```/g, block => {
    blocks.push(block);
    return "";
  });
  return { blocks, prose };
}

function inlineCode(prose) {
  if (!prose.includes("`")) return [];
  const tokens = [];
  for (const match of prose.matchAll(/`([^`\n]+)`/g)) tokens.push(match[1]);
  return tokens.sort();
}

function imageSources(content) {
  if (!content.includes("![") && !content.includes("src=")) return [];
  const sources = [];
  for (const match of content.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)) sources.push(match[1]);
  for (const match of content.matchAll(/\bsrc=["']([^"']+)["']/g)) sources.push(match[1]);
  return sources.sort();
}

function tableSignatures(content) {
  if (!content.includes("|")) return [];
  const signatures = [];
  for (const [line] of content.matchAll(/(?:^|\n)[^\S\n]*\|[^\n]*/g)) {
    // Keep both column count and empty cell positions, including intentional blanks.
    signatures.push(line.split(/(?<!\\)\|/).map(cell => cell.trim() ? "1" : "0").join(""));
  }
  return signatures;
}

function fieldTypes(prose) {
  if (!prose.includes("|")) return [];
  const types = [];
  for (const [, key, type] of prose.matchAll(/^\|[ \t]*`([^`|\n]+)`[ \t]*\|([^|\n]+)\|/gm)) {
    if (isTableType(type.trim())) types.push(key + " " + type.trim());
  }
  return types;
}

function blockquoteSignatures(prose) {
  const signatures = [];
  for (const [, prefix, body] of prose.matchAll(/^[^\S\n]*((?:>[^\S\n]*)+)([^\n]*)/gm)) {
    // Spaces inside ** leave a warning title unformatted and its delimiters visible.
    const strong = /^\*\*\S(?:.*\S)?\*\*\s*$/.test(body);
    signatures.push(prefix.replace(/\s/g, "") + (strong ? "**" : ""));
  }
  return signatures;
}

// Compare the same features in the same diagnostic order for every generated page.
function documentSignatures(content) {
  const { blocks, prose } = splitCodeBlocks(content);
  return {
    "Markdown blockquote structure": blockquoteSignatures(prose),
    "fenced code": blocks,
    "inline code": inlineCode(prose),
    "image source": imageSources(content),
    "Markdown table structure": tableSignatures(content),
    "field types": fieldTypes(prose),
  };
}

function sameArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

const repositoryAssets = new Map();
async function validateRepositoryAssetUrls(content, context) {
  if (!content.includes("raw.githubusercontent.com")) return;
  const rawAssetPattern =
    /https:\/\/raw\.githubusercontent\.com\/6mm-com\/docs\/main\/(fern\/[^)\s"']+)/g;
  for (const match of content.matchAll(rawAssetPattern)) {
    const asset = match[1];
    if (!repositoryAssets.has(asset)) {
      try {
        const entry = await stat(path.join(projectRoot, asset));
        repositoryAssets.set(asset, entry.isFile() && entry.size > 0);
      } catch {
        repositoryAssets.set(asset, false);
      }
    }
    if (!repositoryAssets.get(asset)) {
      pushError(`[${context}] expected a nonempty repository file: ${asset}`);
    }
  }
}

function isSharedPath(destination) {
  return destination.startsWith("/docs/") || destination.startsWith("/assets/");
}

function pushError(message) {
  errors.push(message);
}

function pagePath(locale, slug) {
  const prefix = locale === "en" ? "" : "/" + locale;
  return slug === "/" ? prefix || "/" : prefix + "/" + slug;
}

function checkPageLinks(content, locale, file, slug) {
  function bookmarks(target) {
    const key = locale === "en" ? target : translationPath(locale, target);
    if (!bookmarkCache.has(key)) {
      let document = target === file ? content : undefined;
      try {
        document ??= locale === "en" ? sourceByFile.get(target) : readPageTextSync(key);
      } catch (error) {
        // Missing translations are also reported by the main page loop.
        if (error.code !== "ENOENT") throw error;
        document = "";
      }
      bookmarkCache.set(key, pageBookmarks(document));
    }
    return bookmarkCache.get(key);
  }
  const links = inspectPageLinks(content, pagePath(locale, slug), routes.get(locale), bookmarks, locale === "en" ? "" : locale);
  for (const link of links.missing) {
    pushError(`[${locale}] unresolved page or bookmark in ${file}: ${link}`);
  }
  for (const link of links.malformed) {
    pushError(`[${locale}] malformed page link in ${file}: ${link}`);
  }
  for (const url of links.examples) {
    pushError(`[${locale}] use code for sample URLs or an explicit link for a real service in ${file}: ${url}`);
  }
  return links;
}

// Load YAML only after validating the requested locale scope.
const { parse: parseYaml } = await import("yaml");
const config = await readDocsConfig();
const configuredLocales = (config.translations ?? []).map((translation) => translation.lang);
if (!sameArray(configuredLocales, expectedLocales)) {
  pushError(
    `Configured native locales do not match expected order.\nExpected: ${expectedLocales.join(", ")}\nActual: ${configuredLocales.join(", ")}`,
  );
}

const activePages = activeDocumentationPages(config);
await assertSourcePagesListed(fernRoot, activePages);

if (config.title !== "6MM Docs") {
  pushError(`Site title must remain "6MM Docs"; found ${config.title ?? "missing"}`);
}
if (config.metadata?.["canonical-host"] !== "docs.6mm.com") {
  pushError("Canonical host must remain docs.6mm.com");
}
if (config.metadata?.["og:site_name"] !== "6MM Docs") {
  pushError(`Open Graph site name must remain "6MM Docs"`);
}
if (
  config.metadata?.["og:logo"] !==
  "https://docs.6mm.com/api/fern-docs/favicon.ico"
) {
  pushError("Open Graph logo must use the stable Docs favicon URL");
}
if (config.metadata?.["og:dynamic:show-logo"] !== false) {
  pushError("Dynamic OG images must hide the unsupported font-backed wordmark");
}
for (const dynamicSetting of [
  "og:dynamic:show-section",
  "og:dynamic:show-description",
  "og:dynamic:show-url",
]) {
  if (config.metadata?.[dynamicSetting] !== true) {
    pushError(`${dynamicSetting} must remain enabled`);
  }
}
if (config.logo?.href !== "/") {
  pushError("The Docs logo must link to the canonical root homepage");
}

const homePage = "docs/pages/home.mdx";
const sitelinkTargets = [
  ["/solutions/overview", "Trading Solutions", "交易解决方案"],
  ["/developer-api/overview", "Developer API", "开发者 API"],
  ["/sdk/trading-widget/overview", "Trading Widget SDK", "交易组件 SDK"],
  ["/sdk/agent-sdk/overview", "Partner Backend SDK", "合作方后端 SDK"],
  ["/security-compliance/overview", "Security & Compliance", "安全与合规"],
  ["/resources/overview", "Integration & Support", "集成与支持"],
].map(([href, en, zh]) => ({ href, en, zh, relativePagePath: `docs/pages${href}.mdx` }));

function hasSitelink(home, href, label, prefix = "") {
  return (href === "/solutions/overview" || home.includes(`title="${label}"`)) &&
    home.includes(`href="${prefix}${href}"`);
}

// The main page loop already holds all English documents. Retain a lookup
// only for the homepage and the pages revisited by the SEO checks.
const reusedSourcePages = new Set([homePage, ...sitelinkTargets.map(target => target.relativePagePath)]);
const seoDocuments = new Map();
// This CLI checks small documents in order. Read them directly to avoid
// scheduling open, stat, read and close callbacks per page and locale.
function readDocument(file, retain = false) {
  if (seoDocuments.has(file)) return seoDocuments.get(file);
  const content = readPageTextSync(file);
  const document = { content, metadata: frontmatter(content, parseYaml) };
  if (retain) seoDocuments.set(file, document);
  return document;
}

function readSource(page) {
  return readDocument(path.join(fernRoot, page), reusedSourcePages.has(page));
}

function readHome(locale) {
  const file = locale === "en" ? path.join(fernRoot, homePage) : translationPath(locale, homePage);
  return readDocument(file, true);
}

function createSeoCheck(locale, report) {
  const titles = new Map();
  const descriptions = new Map();
  const slugs = locale === "en" ? new Map() : null;

  function record(index, field, value, file) {
    if (!value) return;
    const existing = index.get(value);
    if (existing && existing !== file) {
      report(`[${locale}] duplicate ${field} in ${existing} and ${file}`);
    } else {
      // V8 can keep an entire MDX document alive through a sliced string.
      // Retain only the small SEO key for cross-page duplicate checks.
      index.set(structuredClone(value), file);
    }
  }

  return (meta, file) => {
    record(titles, "title", meta.title, file);
    record(descriptions, "description", meta.description || meta.subtitle, file);
    if (slugs) record(slugs, "slug", meta.slug, file);
  };
}

const checkSourceSeo = createSeoCheck("en", pushError);
const sourceDocuments = [];
for (const relativePagePath of activePages) {
  const document = readSource(relativePagePath);
  sourceDocuments.push({ relativePagePath, ...document });
  const { content: source, metadata: meta } = document;
  if (!hasPageMetadata(meta)) {
    pushError(`[en] incomplete SEO frontmatter in ${relativePagePath}`);
    continue;
  }
  if (indexingDisabled(meta)) {
    pushError(`[en] indexing disabled in ${relativePagePath}`);
  }
  if (!hasPageBody(source)) pushError(`[en] missing article body in ${relativePagePath}`);
  checkSourceSeo(meta, relativePagePath);
}

const sourceByFile = new Map(sourceDocuments.map(page => [page.relativePagePath, page.content]));
const bookmarkCache = new Map();
const routes = new Map(["en", ...translatedLocales].map(locale => [
  locale, new Map(sourceDocuments.map(page => [pagePath(locale, page.metadata.slug), page.relativePagePath])),
]));
const { content: sourceHome, metadata: homeMeta } = readHome("en");
// Homepage architecture: product, solution, integration, and launch groups.
for (const locale of ["en", ...translatedLocales]) {
  const { content: home } = readHome(locale);
  const groups = [...home.matchAll(/<CardGroup cols=\{(\d+)\}>([\s\S]*?)<\/CardGroup>/g)];
  const counts = groups.map(group => (group[2].match(/<Card\s/g) ?? []).length);
  if (counts.join(",") !== "2,2,4,6" || groups.map(group => group[1]).join(",") !== "2,2,2,3") pushError(`[${locale}] unexpected homepage group layout`);
  const prefix = locale === "en" ? "" : `/${locale}`;
  for (const route of ["/trading/overview", "/prediction/overview"]) {
    if (!groups[0]?.[2].includes(`href="${prefix}${route}"`)) pushError(`[${locale}] trading products must appear together first`);
  }
  if (!home.includes("sixmm-stat-grid") || (home.match(/<div><strong>/g) ?? []).length !== 4) pushError(`[${locale}] homepage must include four guidance blocks`);
}

for (const { en: label, relativePagePath, href } of sitelinkTargets) {
  if (!hasSitelink(sourceHome, href, label)) {
    pushError(`[en] homepage is missing the ${label} sitelink to ${href}`);
  }
  const { metadata: meta } = readSource(relativePagePath);
  if (!meta.headline || meta.headline.length < 45 || meta.headline.length > 60) {
    pushError(
      `[en] ${relativePagePath} headline should be 45-60 characters; found ${meta.headline?.length ?? 0}`,
    );
  }
  const description = meta.description || "";
  if (description.length < 140 || description.length > 165) {
    pushError(
      `[en] ${relativePagePath} description should be 140-165 characters; found ${description.length}`,
    );
  }
}
if (
  !homeMeta.headline ||
  homeMeta.headline.length < 45 ||
  homeMeta.headline.length > 60
) {
  pushError("[en] homepage headline should be 45-60 characters");
}
if (
  !homeMeta.description ||
  homeMeta.description.length < 140 ||
  homeMeta.description.length > 165
) {
  pushError("[en] homepage description should be 140-165 characters");
}
const robotsText = await readFile(robotsPath(config), "utf8");
if (!hasPublicRobotsRules(robotsText)) {
  pushError("robots.txt must allow public crawling and declare the canonical sitemap");
}
const { content: simplifiedChineseHome } = readHome("zh-CN");
for (const { zh: label, href } of sitelinkTargets) {
  if (!hasSitelink(simplifiedChineseHome, href, label, "/zh-CN")) {
    pushError(`[zh-CN] homepage is missing the ${label} core entry`);
  }
}
const chineseRoot = translationPath("zh-CN");
for (const { relativePagePath } of sitelinkTargets) {
  const { metadata: meta } = readDocument(path.join(chineseRoot, relativePagePath), true);
  if (!meta.headline?.trim() || !meta.description?.trim()) {
    pushError(`[zh-CN] approved SEO metadata missing in ${relativePagePath}`);
  }
}

let manifest;
try {
  manifest = JSON.parse(await readFile(manifestPath, "utf8"));
} catch (error) {
  pushError(`Translation manifest cannot be read: ${error.message}`);
  manifest = { locales: {} };
}
if (manifest.version !== generatorVersion) {
  pushError(
    `Translation manifest version is ${manifest.version ?? "missing"}; expected ${generatorVersion}`,
  );
}
const manifestLocales = Object.keys(manifest.locales ?? {}).sort();
const expectedManifestLocales = [...generatedLocaleCodes].sort();
if (!sameArray(manifestLocales, expectedManifestLocales)) {
  pushError(
    `Translation manifest locales do not match generated locales.\nExpected: ${expectedManifestLocales.join(", ")}\nActual: ${manifestLocales.join(", ")}`,
  );
}

const navigationHash = createNavigationHasher(config);
for (const spec of generatedLocaleSpecs) {
  const locale = spec.code;
  if (requestedLocales && !requestedLocales.has(locale)) continue;
  if (manifest.locales?.[locale]?.navigationHash !== navigationHash(spec)) {
    pushError(`[${locale}] stale navigation. Review the overlay before running npm run translations:refresh-navigation -- --locales=${locale}`);
  }
  const pages = manifest.locales?.[locale]?.pages ?? {};
  if (Object.keys(pages).length !== activePages.length) {
    pushError(
      `[${locale}] manifest contains ${Object.keys(pages).length} pages; expected ${activePages.length}`,
    );
  }
  for (const { relativePagePath, content } of sourceDocuments) {
    const expectedHash = translationPageHash(spec, content);
    if (pages[relativePagePath] !== expectedHash) {
      pushError(`[${locale}] stale manifest entry for ${relativePagePath}`);
    }
  }
}

const translationDirectories = (
  await Promise.all(
    (await readdir(translationsRoot, { withFileTypes: true })).map(async (entry) => {
      const directory = entry.isDirectory() ||
        (entry.isSymbolicLink() && (await stat(path.join(translationsRoot, entry.name))).isDirectory());
      return directory ? entry.name : null;
    }),
  )
)
  .filter(Boolean)
  .sort();
const expectedDirectories = expectedLocales
  .filter((locale) => locale !== "en")
  .sort();
if (!sameArray(translationDirectories, expectedDirectories)) {
  pushError(
    `Translation directories do not match configured locales.\nExpected: ${expectedDirectories.join(", ")}\nActual: ${translationDirectories.join(", ")}`,
  );
}

// Index duplicates as pages arrive, but report them in locale order after page errors.
const translationChecks = translatedLocales.map(locale => {
  const duplicates = [];
  return {
    locale,
    root: translationPath(locale),
    generated: generatedLocaleCodes.has(locale),
    duplicates,
    guideLabels: new Map(),
    checkSeo: createSeoCheck(locale, message => duplicates.push(message)),
  };
});

// These pages use the reviewed page name in the sidebar. A source hash
// cannot detect mistranslated labels in an otherwise complete overlay.
const mirroredGuides = new Set([
  "docs/pages/mpc-wallet/request-signing.mdx",
  "docs/pages/mpc-wallet/transactions.mdx",
  "docs/pages/mpc-wallet/receiving-and-collection.mdx",
  "docs/pages/mpc-wallet/balances-and-reconciliation.mdx",
  "docs/pages/customer-support/integration.mdx",
  "docs/pages/customer-support/tickets.mdx",
  "docs/pages/developer-api/rest-api/order.mdx",
  "docs/pages/developer-api/rest-api/position.mdx",
]);
const guideLocations = [];
for (const [i, tab] of config.navigation.entries()) {
  for (const [j, section] of (tab.layout ?? []).entries()) {
    for (const [k, { path: file }] of (section.contents ?? []).entries()) {
      if (mirroredGuides.has(file)) guideLocations.push({ file, i, j, k });
    }
  }
}
const readOverlay = ({ root }) => readFile(path.join(root, "docs.yml"), "utf8");
for await (const [{ locale, guideLabels }, overlayContent] of orderedBatches(translationChecks, readOverlay)) {
  const overlay = parseYaml(overlayContent);
  for (const { file, i, j, k } of guideLocations) {
    guideLabels.set(file, overlay?.navigation?.[i]?.layout?.[j]?.contents?.[k]?.page);
  }
  const issue = navigationOverlayError(config, overlay);
  if (issue) pushError(`[${locale}] ${issue}`);
  for (const issue of findTranslationQualityIssues(
    overlayContent,
    locale,
    "docs.yml",
  )) {
    pushError(`[${locale}] translation quality issue /${issue}/ in docs.yml`);
  }
}

for (const { relativePagePath, content: source, metadata: sourceMeta } of sourceDocuments) {
  const { external: sourceExternal, cards: sourceCards } = checkPageLinks(source, "en", relativePagePath, sourceMeta.slug);
  await validateRepositoryAssetUrls(source, `en:${relativePagePath}`);
  if (!translationChecks.length) continue;

  let sourceSignatures;
  const sourceDestinations = internalDestinations(source);
  const amounts = relativePagePath.startsWith("docs/pages/prediction/") ? predictionAmounts(source) : null;

  for (const { root, locale, generated, checkSeo, guideLabels } of translationChecks) {
    let document;
    try {
      document = readDocument(path.join(root, relativePagePath));
    } catch {
      pushError(`[${locale}] missing ${relativePagePath}`);
      continue;
    }
    const { content: translated, metadata: meta } = document;
    await validateRepositoryAssetUrls(translated, `${locale}:${relativePagePath}`);

    if (!hasPageBody(translated)) pushError(`[${locale}] missing article body in ${relativePagePath}`);
    checkSeo(meta, relativePagePath);
    if (guideLabels.has(relativePagePath)) {
      const label = guideLabels.get(relativePagePath);
      const prefix = relativePagePath === "docs/pages/mpc-wallet/request-signing.mdx" ? "MPC · " : "";
      if (!label || meta.title !== prefix + label) {
        pushError("[" + locale + "] sidebar label does not match title in " + relativePagePath);
      }
    }
    const { external: translatedExternal, cards } = checkPageLinks(translated, locale, relativePagePath, sourceMeta.slug);
    for (const [target, count] of sourceCards) {
      if ((cards.get(target) ?? 0) < count) {
        pushError(`[${locale}] missing card target in ${relativePagePath}: ${target}`);
      }
    }
    const translatedDestinations = internalDestinations(translated);
    // Manually authored Chinese pages may cite additional sources.
    if (generated ? !sameArray(sourceExternal, translatedExternal)
      : sourceExternal.some(url => !translatedExternal.includes(url))) {
      pushError(`[${locale}] external links changed in ${relativePagePath}; expected: ${sourceExternal.join(", ") || "none"}; found: ${translatedExternal.join(", ") || "none"}`);
    }
    if (amounts && !sameArray(amounts, predictionAmounts(translated))) {
      pushError(`[${locale}] prediction example amounts changed in ${relativePagePath}`);
    }
    if (!hasPageMetadata(meta)) {
      pushError(`[${locale}] incomplete SEO frontmatter in ${relativePagePath}`);
    }
    if (meta.slug !== sourceMeta.slug) {
      pushError(`[${locale}] slug mismatch in ${relativePagePath}: ${meta.slug ?? "missing"}`);
    }
    const expectedCanonical = `https://docs.6mm.com/${locale}${
      sourceMeta.slug === "/" ? "" : `/${sourceMeta.slug}`
    }`;
    if (meta["canonical-url"] !== expectedCanonical) {
      pushError(
        `[${locale}] canonical mismatch in ${relativePagePath}: ${meta["canonical-url"] ?? "missing"}`,
      );
    }
    if (indexingDisabled(meta) || /(?:ZXQ|XXQ|ZZQ|\[\[\[(?:ph|attr|seg)|class="notranslate")/i.test(translated)) {
      pushError(`[${locale}] indexing directive or translation placeholder in ${relativePagePath}`);
    }
    if (/<!--|-->/.test(translated)) {
      pushError(`[${locale}] unsupported HTML comment syntax in ${relativePagePath}`);
    }
    for (const issue of findTranslationQualityIssues(
      translated,
      locale,
      relativePagePath,
    )) {
      pushError(
        `[${locale}] translation quality issue /${issue}/ in ${relativePagePath}`,
      );
    }

    if (generated) {
      // Manual translations may use a different structure. Parse the source
      // once, only when a generated document needs a comparison.
      sourceSignatures ??= Object.entries(documentSignatures(source));
      const signatures = documentSignatures(translated);
      for (const [feature, expected] of sourceSignatures) {
        if (!sameArray(signatures[feature], expected)) {
          pushError(`[${locale}] ${feature} changed in ${relativePagePath}`);
        }
      }
    }

    // Most translations keep the same link order. Compare sets only for
    // reordered, repeated or changed links. Authored pages may add references.
    const localized = sourceDestinations.map(url => isSharedPath(url) ? url : `/${locale}${url}`);
    if (!sameArray(localized, translatedDestinations)) {
      const expected = new Set(localized);
      const actual = new Set(translatedDestinations);
      const missing = [...expected].filter(url => !actual.has(url));
      const extra = generated ? [...actual].filter(url => !expected.has(url)) : [];
      if (missing.length || extra.length) {
        pushError(
          `[${locale}] internal link set changed in ${relativePagePath}; missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}`,
        );
      }
    }

    for (const destination of translatedDestinations) {
      if (!destination.startsWith(`/${locale}/`) && !isSharedPath(destination)) {
        pushError(`[${locale}] unlocalized internal link ${destination} in ${relativePagePath}`);
      }
    }
  }
}

for (const { duplicates } of translationChecks) duplicates.forEach(pushError);

const { content: arabicHome } = readHome("ar");
if (!/[\u0600-\u06ff]/.test(arabicHome)) {
  pushError("[ar] Arabic page does not contain Arabic text");
}
const directionScript = await readFile(path.join(fernRoot, "locale-direction.js"), "utf8");

const styles = await readFile(path.join(fernRoot, "styles.css"), "utf8");
if (
  /data-sixmm-docs-locale[^}]*a\[role=["']tab["']\]|a\[role=["']tab["']\][^{]*href\^=["']\/(?:ko|tr|el)\//s.test(
    styles,
  )
) {
  pushError("Native locale tabs must not be hidden with locale-specific CSS");
}
if (
  !styles.includes(".fern-header-tabs [role=\"tablist\"]") ||
  !styles.includes("margin-inline: auto")
) {
  pushError("Fern header tabs must remain centered for every locale");
}
if (
  !/body:has\(\.sixmm-language-menu-enhanced\[data-state="open"\]\)::before\s*\{[^}]*pointer-events:\s*none\s*;/s.test(
    styles,
  )
) {
  pushError(
    "The language modal backdrop must not intercept the opening mobile touch gesture",
  );
}
if (
  !/\[data-radix-popper-content-wrapper\]:has\([\s\S]*?\.sixmm-language-menu-enhanced[\s\S]*?\)\s*\{[^}]*top:\s*50%\s*!important;[^}]*left:\s*50%\s*!important;[^}]*animation:\s*none\s*!important;/s.test(
    styles,
  ) ||
  !/\.sixmm-language-menu-enhanced\s*\{[^}]*animation:\s*none\s*!important;[^}]*transition:\s*none\s*!important;/s.test(
    styles,
  )
) {
  pushError(
    "The language selector must open directly as a centered modal without a mobile slide animation",
  );
}
if (
  !/@media\s*\(max-width:\s*560px\)\s*\{[\s\S]*?\[data-radix-popper-content-wrapper\]:has\([\s\S]*?\.sixmm-language-menu-enhanced[\s\S]*?\)\s*\{[^}]*top:\s*50%\s*!important;[^}]*bottom:\s*auto\s*!important;[^}]*left:\s*50%\s*!important;[^}]*transform:\s*translate\(-50%,\s*-50%\)\s*!important;/s.test(
    styles,
  )
) {
  pushError(
    "The phone language selector must remain centered instead of reverting to a bottom sheet",
  );
}

const configuredScripts = (config.js ?? []).map((script) => script.path);
if (configuredScripts[0] !== "./language-modal.js") {
  pushError("The shared browser locale mapping must load before other custom scripts");
}

const languageScript = await readFile(path.join(fernRoot, "language-modal.js"), "utf8");
// The browser build shortens local variable names. Inspect source for control
// bindings and the shipped script for translated labels and runtime behavior.
const menuSource = await readFile(path.join(fernRoot, "asset-source/js/language-menu.js"), "utf8");
if (
  !menuSource.includes('button[aria-label="Open menu"]') ||
  !menuSource.includes('button[aria-label="Close menu"]') ||
  !menuSource.includes('ensureControlClass(menuButton, "sixmm-mobile-menu-trigger")')
) {
  pushError(
    "The native mobile navigation trigger must receive the stable mobile control class",
  );
}
for (const mobileDialogContract of [
  "guardMobileLocaleTrigger",
  "openMobileLocaleDialog",
  "sixmm-mobile-language-dialog",
  'window.matchMedia("(max-width: 1023px)")',
  "event.stopImmediatePropagation()",
  "sixmm-mobile-language-dialog-open",
  "document.activeElement === last",
  'window.addEventListener("resize"',
]) {
  if (!menuSource.includes(mobileDialogContract)) {
    pushError(
      `The stable mobile language dialog is missing ${mobileDialogContract}`,
    );
  }
}
for (const localizedControlLabel of [
  "选择语言",
  "選擇語言",
  "言語を選択",
  "언어 선택",
  "Επιλογή γλώσσας",
  "اختيار اللغة",
]) {
  if (!languageScript.includes(localizedControlLabel)) {
    pushError(
      `The language dialog is missing localized control text: ${localizedControlLabel}`,
    );
  }
}
if (
  !/\.sixmm-mobile-language-dialog\s*\{[^}]*position:\s*fixed;[^}]*place-items:\s*center;/s.test(
    styles,
  ) ||
  !/\.sixmm-mobile-language-dialog-panel\s*\{[^}]*width:\s*min\(32rem,\s*calc\(100vw\s*-\s*2rem\)\);[^}]*max-height:\s*min\(80dvh,\s*40rem\);/s.test(
    styles,
  )
) {
  pushError(
    "The independent mobile language dialog must remain centered within the viewport",
  );
}
if (
  !/html\.sixmm-mobile-language-dialog-open,\s*html\.sixmm-mobile-language-dialog-open body\s*\{[^}]*overflow:\s*hidden\s*!important;[^}]*overscroll-behavior:\s*none;/s.test(
    styles,
  ) ||
  !/\.sixmm-mobile-language-dialog-options\s*\{[^}]*direction:\s*ltr;[^}]*-webkit-overflow-scrolling:\s*touch;/s.test(
    styles,
  ) ||
  /(?:^|\n)div:has\(>\s*\.fern-language-selector\s*\+\s*button\)/.test(styles)
) {
  pushError(
    "The mobile language dialog must lock background scrolling and mobile settings styles must not leak into desktop containers",
  );
}
if (
  !/\.sixmm-mobile-menu-trigger\s*\{[^}]*width:\s*2\.75rem\s*!important;[^}]*height:\s*2\.75rem\s*!important;[^}]*touch-action:\s*manipulation;/s.test(
    styles,
  ) ||
  !styles.includes(":not(.sixmm-mobile-menu-trigger)")
) {
  pushError(
    "The mobile navigation trigger must keep a 44px touch target and stay outside generic header hover rules",
  );
}
if (
  /#fern-sidebar|\[role=["']tab|sixmm-(?:standalone|hidden-sidebar)|navigate(?:ToBasePage|StandaloneLocale)/.test(
    languageScript,
  )
) {
  pushError("Language switching must not alter the Fern sidebar, tabs, or page layout");
}
const { window: languageWindow } = inspectLanguageHost(languageScript, {
  hash: "", origin: "https://docs.6mm.com", pathname: "/", search: "",
});
const browserLocales = languageWindow.__sixmmDocsLocales ?? [];
const browserLocaleCodes = browserLocales.map((locale) => locale.code || "en");
if (!sameArray(browserLocaleCodes, expectedLocales)) {
  pushError(
    `Browser locale mapping does not match the translation config.\nExpected: ${expectedLocales.join(", ")}\nActual: ${browserLocaleCodes.join(", ")}`,
  );
}

for (const [widgetLocale, docsLocale] of Object.entries(widgetLocaleAliases)) {
  const browserLocale = browserLocales.find(
    (locale) => (locale.code || "en") === docsLocale,
  );
  const aliases = (browserLocale?.aliases ?? []).map((alias) =>
    String(alias).toLowerCase(),
  );
  if (!aliases.includes(widgetLocale.toLowerCase())) {
    pushError(
      `Widget locale ${widgetLocale} must map to Docs locale ${docsLocale}`,
    );
  }
}

const supportScript = await readFile(path.join(fernRoot, "support-widget.js"), "utf8");
if (/window\.location\.(?:assign|replace|reload)|window\.location\s*=/.test(
  `${languageScript}\n${supportScript}`,
)) {
  pushError("Locale navigation must use standard links rather than assigning window.location");
}
for (const contract of [
  "CSWidget",
  "setLang",
  "setTheme",
  "cs-widget-lang-change",
  "cs-widget-theme-change",
  "__sixmmNavigateDocsLocale",
]) {
  if (!supportScript.includes(contract)) {
    pushError(`Support widget integration is missing ${contract}`);
  }
}

if (/__reactFiber|memoizedValue|dependencies\.firstContext/.test(languageScript)) {
  pushError("Locale navigation must not depend on private React router internals");
}
if (!styles.includes('.fern-header-tabs > astro-island > div:has(> [role="tablist"])')) {
  pushError("Header tab centering must support Fern's Astro island wrapper");
}

const seoScript = await readFile(
  path.join(fernRoot, "seo-structured-data.js"),
  "utf8",
);
if (
  seoScript.includes("data-sixmm-seo") ||
  seoScript.includes("syncAlternates")
) {
  pushError(
    "Fern must remain the single owner of server-rendered hreflang alternates",
  );
}

const schemaForPath = inspectStructuredData(seoScript);
const directionForPath = inspectLocaleDirection(directionScript, languageWindow);
for (const locale of ["en", ...translatedLocales]) {
  const base = "https://docs.6mm.com";
  const prefix = locale === "en" ? "" : "/" + locale;
  const home = base + (prefix || "/");
  const paths = [...routes.get(locale).keys()];
  const urls = new Set(paths.map(pathname => base + pathname));
  for (const pathname of paths) {
    const url = base + pathname;
    const { lang, dir } = directionForPath(pathname);
    if (lang !== locale || dir !== (locale === "ar" ? "rtl" : "ltr")) {
      pushError(`[${locale}] incorrect document language or direction at ${url}`);
    }
    const { website, webpage, breadcrumb } = schemaForPath(pathname);
    if (webpage?.["@type"] !== "WebPage" || webpage.url !== url || webpage.inLanguage !== locale ||
        webpage.isPartOf?.["@id"] !== base + "/#website" || Boolean(website) !== (url === base + "/")) {
      pushError(`[${locale}] structured page metadata mismatch at ${url}`);
    }
    if (website && (website["@type"] !== "WebSite" || website.url !== base + "/" ||
        website["@id"] !== base + "/#website" || !website.alternateName?.includes("docs.6mm.com"))) {
      pushError(`[${locale}] invalid website metadata at ${url}`);
    }
    if (url === home) {
      if (breadcrumb) pushError(`[${locale}] unexpected home breadcrumb at ${url}`);
      continue;
    }
    const items = breadcrumb?.itemListElement ?? [];
    const trail = items.map(item => item.item);
    if (breadcrumb?.["@type"] !== "BreadcrumbList" || trail[0] !== home || trail.at(-1) !== url || new Set(trail).size !== trail.length ||
        items.some((item, index) => !item.name || !urls.has(item.item) || item.position !== index + 1)) {
      pushError(`[${locale}] invalid breadcrumb at ${url}: ${trail.join(" > ")}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Translation checks failed with ${errors.length} issue(s):`);
  errors.slice(0, 200).forEach((error) => console.error(`- ${error}`));
  if (errors.length > 200) console.error(`- ... ${errors.length - 200} additional issue(s)`);
  process.exit(1);
}

console.log(
  `Translation structure and terminology checks passed: ${requestedLocales ? `English source + ${translatedLocales.join(", ")} (scoped preview; full release check still required)` : `${expectedLocales.length} locales`}, ${activePages.length} active pages each, code and SEO preserved.`,
);
