import { fernRoot, translationPath, readDocsConfig } from "./documentation-config.mjs";
import { readFile } from "node:fs/promises";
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
const pattern = /^(?:<span[^\r\n]*data-sixmm-canonical-anchor="([^"]+)"[^\r\n]*><\/span>\r?\n(?:\r?\n)?)?(#{2,6}) ([^\r\n]+)\r?$|^<h([2-6]) id="([^"]+)">([^\r\n]*)<\/h[2-6]>\r?$/gm;
function slug(text) {
  if (text.includes("<")) text = text.replace(/<[^>]*>/g, "");
  return text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/ /g, "-");
}
function decode(text) {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}
function unique(base, seen) {
  let id = base, suffix = 0;
  while (seen.has(id)) id = base + "-" + (++suffix);
  seen.add(id);
  return id;
}
function sections(content) {
  const fences = content.includes("```") || content.includes("~~~")
    ? content.matchAll(/^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:`{3,}|~{3,})[ \t]*\r?$/gm)
    : null;
  let fence = fences?.next().value;
  const headings = [];
  for (const match of content.matchAll(pattern)) {
    // Both matches and fence intervals arrive in document order.
    while (fence && fence.index + fence[0].length <= match.index) fence = fences.next().value;
    if (fence && match.index >= fence.index) continue;
    let text = match[3] || decode(match[6]);
    if (text.includes("<a")) text = text.replace(/\s*<a\b[^>]*><\/a>/g, "");
    const target = match[1] && match[0].includes("data-sixmm-anchor-target=")
      ? match[0].split("\n", 1)[0].match(/data-sixmm-anchor-target="([^"]+)"/)?.[1]
      : undefined;
    headings.push({
      match, level: match[2]?.length || Number(match[4]),
      id: match[1] || match[5], text, target,
      hasAlias: check && match[1] && match[0].includes('id="' + match[1] + '"'),
    });
  }
  // Explicit aliases suffice for validation. If any heading needs a native ID,
  // all earlier headings must still participate in duplicate numbering.
  if (!check || headings.some(heading => !heading.hasAlias)) {
    const nativeIds = new Set();
    for (const heading of headings) heading.nativeId = unique(slug(heading.text), nativeIds);
  }
  return headings;
}
const updates = [];
let checkedFiles = 0;
for (const file of files) {
  const sourcePath = path.join(fernRoot, file);
  // Read one page across all locales together, including the source. Inspect
  // the source first, then report translation failures in configuration order.
  const source = readFile(sourcePath, "utf8");
  const targets = Promise.allSettled(config.translations.map(async locale => {
    const targetPath = locale.default ? sourcePath : translationPath(locale.lang, file);
    const content = await (locale.default ? source : readFile(targetPath, "utf8"));
    return { locale, targetPath, content };
  }));
  const sourceHeadings = sections(await source);
  const seen = new Set();
  const canonical = sourceHeadings.map(heading => unique(heading.id || heading.nativeId, seen));
  for (const target of await targets) {
    if (target.status === "rejected") throw target.reason;
    const { locale, targetPath, content } = target.value;
    const headings = locale.default ? sourceHeadings : sections(content);
    const ids = new Set();
    let sharedIndex = 0;
    for (const heading of headings) {
      // A translated article can subdivide a source section or append its
      // own related links. Neither should shift the next shared heading.
      const localOnly = !locale.default && (heading.target || heading.id === "localized-page-links");
      if (heading.target && (!seen.has(heading.target) || seen.has(heading.id))) {
        throw new Error("Invalid section target: " + locale.lang + ":" + file + "#" + heading.target);
      }
      const expected = localOnly ? heading.id : canonical[sharedIndex++];
      heading.id ||= expected;
      const { id } = heading;
      if (!id || ids.has(id)) throw new Error("Missing or duplicate section ID: " + locale.lang + ":" + file);
      if (id !== expected) {
        throw new Error("Section mismatch: " + locale.lang + ":" + file +
          " expected #" + expected + ", got #" + id);
      }
      ids.add(id);
    }
    if (sharedIndex < canonical.length) {
      throw new Error("Missing shared section: " + locale.lang + ":" + file + "#" + canonical[sharedIndex]);
    }
    checkedFiles++;
    if (check) {
      for (const heading of headings) {
        const { id } = heading;
        if (!heading.match[1]) throw new Error("Non-native or unstable heading: " + locale.lang + ":" + file);
        if (!heading.hasAlias && heading.nativeId !== id) throw new Error("Missing canonical alias: " + locale.lang + ":" + file);
      }
      continue;
    }
    const parts = [];
    let cursor = 0;
    for (const heading of headings) {
      const { id } = heading;
      const alias = heading.nativeId !== id ? ' id="' + id + '"' : "";
      const target = heading.target ? ' data-sixmm-anchor-target="' + heading.target + '"' : "";
      const replacement = "<span" + alias + ' data-sixmm-canonical-anchor="' + id + '"' + target + ' aria-hidden="true"></span>\n\n'
        + "#".repeat(heading.level) + " " + heading.text;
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
