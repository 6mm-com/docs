import { fernRoot, translationPath, readDocsConfig, readPageTextSync } from "./documentation-config.mjs";
import path from "node:path";
import { generatedLocaleCodes } from "./locale-config.mjs";
import { frontmatter, internalDestinations } from "./documentation-text.mjs";
import { writeGeneratedFile } from "./write-generated-file.mjs";

if (process.argv.length > 2) {
  throw new Error("Unknown argument; link repair accepts no options and processes all generated locales");
}
const relatedPageLabels = {
  ja: "関連ページ",
  ru: "Связанные страницы",
  "es-419": "Páginas relacionadas",
  it: "Pagine correlate",
  fr: "Pages associées",
  de: "Verwandte Seiten",
  "zh-TW": "相關頁面",
  "pt-BR": "Páginas relacionadas",
  id: "Halaman terkait",
  pl: "Powiązane strony",
  vi: "Trang liên quan",
  uk: "Пов’язані сторінки",
  "pt-PT": "Páginas relacionadas",
  "es-ES": "Páginas relacionadas",
  tr: "İlgili sayfalar",
  ko: "관련 페이지",
  el: "Σχετικές σελίδες",
  ar: "صفحات ذات صلة",
};
const repairStart = "{/* sixmm-localized-link-repair:start */}";
const repairEnd = "{/* sixmm-localized-link-repair:end */}";
const repairSectionPattern = new RegExp(
  `\\n*${repairStart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${repairEnd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n*`,
  "g",
);

const config = await readDocsConfig();
const activePages = [
  ...new Set(
    config.navigation.flatMap((navigationItem) =>
      navigationItem.layout.flatMap((section) =>
        section.contents.map((content) => content.path).filter(Boolean),
      ),
    ),
  ),
];

function readPages(root, transform) {
  const pages = new Map();
  for (const page of activePages) {
    const text = readPageTextSync(path.join(root, page));
    pages.set(page, transform ? transform(text) : text);
  }
  return pages;
}

let repairSectionPages = 0;
let repairSectionLinks = 0;
let sourceDestinations;
const updates = new Map();

for (const locale of generatedLocaleCodes) {
  const localeRoot = translationPath(locale);
  const prefix = `/${locale}`;
  let titlesBySlug;
  const translatedContents = readPages(localeRoot);
  // Read the first locale before the source to preserve input error order.
  sourceDestinations ??= readPages(fernRoot, text => new Set(internalDestinations(text)));

  for (const [relativePagePath, original] of translatedContents) {
    const expected = sourceDestinations.get(relativePagePath);
    // Never guess which reviewed block to keep or let a stray marker
    // consume unrelated text. All locales are checked before any writes.
    const start = original.indexOf(repairStart);
    const end = original.indexOf(repairEnd);
    const hasRepair = start !== -1 || end !== -1;
    if (hasRepair && (start < 0 || end < start ||
      start !== original.lastIndexOf(repairStart) || end !== original.lastIndexOf(repairEnd))) {
      throw new Error(`Invalid localized link repair markers: ${locale}:${relativePagePath}`);
    }
    if (!expected.size && !hasRepair) continue;

    const current = (hasRepair ? original.replace(repairSectionPattern, "\n") : original).trimEnd();
    const actual = new Set(internalDestinations(current));
    let missing = [];
    for (const destination of expected) {
      const localized = prefix + destination;
      if (!actual.has(localized)) missing.push(localized);
    }
    // Keep reviewed related pages and their existing bookmarks after inline
    // links are restored. Retire targets removed from the English source.
    const existingSections = hasRepair ? original.match(repairSectionPattern) : null;
    let retained = 0;
    let reviewed;
    if (existingSections?.length === 1) {
      const currentTarget = url => url.startsWith(prefix + "/") && expected.has(url.slice(prefix.length));
      const seen = new Set();
      // Only remove complete list rows in the format emitted below.
      const pruned = existingSections[0].replace(/^- \[.+\]\((\/[^)\s]+)\)\n/gm, (row, url) => {
        if (row.indexOf("](") !== row.lastIndexOf("](")) return row;
        if (!currentTarget(url) || seen.has(url)) return "";
        seen.add(url);
        return row;
      });
      const links = internalDestinations(pruned);
      const destinations = new Set(links);
      if (links.every(currentTarget) && destinations.size === links.length) {
        reviewed = pruned;
        retained = links.length;
        missing = missing.filter(destination => !destinations.has(destination));
      }
    }
    if (!missing.length && !retained) {
      if (hasRepair && current !== original.trimEnd()) {
        updates.set(path.join(localeRoot, relativePagePath), `${current}\n`);
      }
      continue;
    }

    // Titles are only needed for new repair links; valid existing sections stay intact.
    if (missing.length && !titlesBySlug) {
      titlesBySlug = new Map();
      for (const translated of translatedContents.values()) {
        const pageMetadata = frontmatter(translated);
        titlesBySlug.set(pageMetadata.slug, pageMetadata.title);
      }
    }
    const links = missing.map((destination) => {
      const slug = destination.slice(prefix.length + 1);
      const title = titlesBySlug.get(slug) ?? slug.split("/").filter(Boolean).at(-1)?.replace(/-/g, " ");
      return `- [${title ?? destination}](${destination})`;
    });
    const section = reviewed ? reviewed.replace(repairEnd, () => [...links, repairEnd].join("\n")) : [
      "",
      repairStart,
      '<span id="localized-page-links" data-sixmm-canonical-anchor="localized-page-links" aria-hidden="true"></span>',
      "",
      `## ${relatedPageLabels[locale]}`,
      "",
      ...links,
      repairEnd,
      "",
    ].join("\n");
    const output = reviewed ? original.replace(repairSectionPattern, () => section) : `${current}${section}`;
    if (output !== original) updates.set(path.join(localeRoot, relativePagePath), output);
    repairSectionPages += 1;
    repairSectionLinks += retained + links.length;
  }
}

// Prepare all locales before writes so a missing input cannot leave a partial repair.
for (const [outputPath, output] of updates) await writeGeneratedFile(outputPath, output);

console.log(
  `Localized link repair sections: ${repairSectionPages} pages, ${repairSectionLinks} links. Updated files: ${updates.size}.`,
);
