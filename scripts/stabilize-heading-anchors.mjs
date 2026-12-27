import { createHeadingValidator, sections } from "./heading-anchors.mjs";
import { fernRoot, translationPath, readDocsConfig, readPageTextSync } from "./documentation-config.mjs";
import { internalDestinations } from "./documentation-text.mjs";
import { writeGeneratedFile } from "./write-generated-file.mjs";
import path from "node:path";

const args = process.argv.slice(2);
if (args.some((argument) => argument !== "--check")) {
  throw new Error("Unknown argument; use --check for validation or no arguments to update anchors");
}
const check = args.includes("--check");
const config = await readDocsConfig();
const files = new Set();
function collect(value) {
  if (!value || typeof value !== "object") return;
  if (value.path?.startsWith("docs/pages/")) files.add(value.path);
  Object.values(value).forEach(collect);
}
collect(config.navigation);
// Related pages can be present in just a few translations. Only map them
// to a shared chapter when exactly one contains all the same destinations.
function relatedChapters(content, headings, related, lang) {
  const prefix = "/" + lang + "/";
  const linksAt = index => internalDestinations(content.slice(
    headings[index].match.index, headings[index + 1]?.match.index,
  )).map(link => link.startsWith(prefix) ? link.slice(prefix.length - 1) : link);
  const index = headings.indexOf(related);
  const links = linksAt(index);
  const chapters = new Map();
  const matches = [];
  for (let i = 0; links.length && i < index; i++) {
    if (headings[i].target) continue;
    const destinations = linksAt(i);
    chapters.set(headings[i].id, destinations);
    if (links.every(link => destinations.includes(link))) matches.push(headings[i].id);
  }
  return { lang, links, chapters, fallback: matches.length === 1 ? matches[0] : undefined };
}

function relatedAttributes({ links, fallback }, translations) {
  // Two translated lists can share an ID but have no links in common.
  // Prefer the shared chapter only if it covers the entire original list.
  const locales = translations.filter(target => {
    if (!fallback || links.some(link => target.links.includes(link))) return true;
    const shared = target.chapters.get(fallback);
    return !shared || !links.every(link => shared.includes(link));
  }).map(target => target.lang);
  const chapter = fallback ? ' data-sixmm-related-fallback="' + fallback + '"' : "";
  return ' data-sixmm-related-locales="' + locales.join(" ") + '"' + chapter;
}

const updates = [];
let checkedFiles = 0;
for (const file of files) {
  const sourcePath = path.join(fernRoot, file);
  // These small files are checked in order in a standalone CLI. Read each
  // directly, so the first failure stops both validation and further reads.
  const source = readPageTextSync(sourcePath);
  const sourceSections = sections(source);
  const validate = createHeadingValidator(sourceSections, file, { check });
  const documents = [];
  const relatedTranslations = [];
  for (const locale of config.translations) {
    const targetPath = locale.default ? sourcePath : translationPath(locale.lang, file);
    const content = locale.default ? source : readPageTextSync(targetPath);
    const parsed = locale.default ? sourceSections : sections(content);
    validate(parsed, locale);
    checkedFiles++;
    const { headings } = parsed;
    const related = !locale.default && headings.find(heading => heading.id === "localized-page-links");
    if (related) {
      related.details = relatedChapters(content, headings, related, locale.lang);
      relatedTranslations.push(related.details);
    }
    if (!check || related) documents.push({ targetPath, content, headings, related });
  }
  for (const { targetPath, content, headings, related } of documents) {
    const parts = [];
    let cursor = 0;
    for (const heading of headings) {
      const { id } = heading;
      const alias = heading.nativeId !== id ? ' id="' + id + '"' : "";
      const target = heading.target ? ' data-sixmm-anchor-target="' + heading.target + '"' : "";
      const extra = heading === related ? relatedAttributes(related.details, relatedTranslations) : "";
      const marker = "<span" + alias + ' data-sixmm-canonical-anchor="' + id + '"' + target + extra + ' aria-hidden="true"></span>';
      if (check) {
        if (heading === related && heading.match[0].split(/\r?\n/, 1)[0] !== marker) {
          throw new Error("Stale related page anchors: " + targetPath);
        }
        continue;
      }
      const replacement = marker + "\n\n" + "#".repeat(heading.level) + " " + heading.text;
      if (heading.match[0] === replacement) continue;
      const offset = heading.match.index;
      parts.push(content.slice(cursor, offset), replacement);
      cursor = offset + heading.match[0].length;
    }
    let output = content;
    if (parts.length) {
      parts.push(content.slice(cursor));
      output = parts.join("");
    }
    if (output !== content) updates.push({ targetPath, output });
  }
}
// Validate all translations before writing any documents.
for (const update of updates) await writeGeneratedFile(update.targetPath, update.output);
console.log(check
  ? "Native TOC and stable anchors verified for " + files.size + " pages, " + checkedFiles + " files in 20 locales."
  : "Updated " + updates.length + " documentation files.");
