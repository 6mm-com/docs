import { fernRoot, translationPath, readDocsConfig } from "./documentation-config.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { generatedLocaleCodes } from "./locale-config.mjs";
import { frontmatter, internalDestinations } from "./documentation-text.mjs";
import { writeGeneratedFile } from "./write-generated-file.mjs";
import { orderedBatches } from "./ordered-batches.mjs";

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

async function readPages(root, transform) {
  const pages = new Map();
  for await (const [page, text] of orderedBatches(activePages, page =>
    readFile(path.join(root, page), "utf8"),
  )) {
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
  const translatedContents = await readPages(localeRoot);
  // Read the first locale before the source to preserve input error order.
  sourceDestinations ??= await readPages(fernRoot, text => new Set(internalDestinations(text)));

  for (const [relativePagePath, original] of translatedContents) {
    const expected = sourceDestinations.get(relativePagePath);
    const hasRepair = original.includes(repairStart);
    if (!expected.size && !hasRepair) continue;

    const current = (hasRepair ? original.replace(repairSectionPattern, "\n") : original).trimEnd();
    const actual = new Set(internalDestinations(current));
    const missing = [];
    for (const destination of expected) {
      const localized = prefix + destination;
      if (!actual.has(localized)) missing.push(localized);
    }
    if (missing.length === 0) {
      if (hasRepair && current !== original.trimEnd()) {
        updates.set(path.join(localeRoot, relativePagePath), `${current}\n`);
      }
      continue;
    }

    // Keep reviewed labels and formatting when the existing repair already covers
    // exactly the missing destinations. Page titles may have been polished separately.
    const existingSections = hasRepair ? original.match(repairSectionPattern) : null;
    if (existingSections?.length === 1) {
      const existingLinks = internalDestinations(existingSections[0]);
      if (existingLinks.length === missing.length && missing.every((destination) => existingLinks.includes(destination))) {
        repairSectionPages += 1;
        repairSectionLinks += missing.length;
        continue;
      }
    }

    // Titles are only needed for new repair links; valid existing sections stay intact.
    if (!titlesBySlug) {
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
    const section = [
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
    const output = `${current}${section}`;
    if (output !== original) updates.set(path.join(localeRoot, relativePagePath), output);
    repairSectionPages += 1;
    repairSectionLinks += missing.length;
  }
}

// Prepare all locales before writes so a missing input cannot leave a partial repair.
for (const [outputPath, output] of updates) await writeGeneratedFile(outputPath, output);

console.log(
  `Localized link repair sections: ${repairSectionPages} pages, ${repairSectionLinks} links. Updated files: ${updates.size}.`,
);
