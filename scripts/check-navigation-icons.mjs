import { readFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const scriptPath = realpathSync(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(path.dirname(scriptPath), "..");
const iconClasses = /^\s*fa-(?:duotone|brands|solid|regular|light|thin)\s+(fa-[a-z0-9-]+)\s*$/;

// Translation overlays inherit icons by position, just as they inherit paths.
// Reject shape changes rather than silently dropping or misaligning pages.
export function mergeNavigationOverlay(base, overlay, location = "navigation") {
  if (overlay === undefined) return base;
  if (!base || typeof base !== "object") return overlay;
  if (Array.isArray(base)) {
    if (!Array.isArray(overlay) || base.length !== overlay.length) {
      throw new Error(`${location}: translation navigation shape differs from the source`);
    }
    return base.map((item, index) => mergeNavigationOverlay(item, overlay[index], `${location}[${index}]`));
  }
  if (!overlay || typeof overlay !== "object" || Array.isArray(overlay)) {
    throw new Error(`${location}: expected a translation navigation object`);
  }
  const merged = { ...base };
  for (const key of Object.keys(overlay)) {
    merged[key] = mergeNavigationOverlay(base[key], overlay[key], `${location}.${key}`);
  }
  return merged;
}

export function inspectNavigationIcons(navigation) {
  const errors = [];
  const tabs = new Map();
  let pageCount = 0;
  for (const item of navigation ?? []) {
    // A tab may be split into multiple navigation blocks. Share its icon set.
    const tab = item.tab;
    if (!tab) {
      errors.push("Navigation block has no tab; cannot determine icon uniqueness scope");
      continue;
    }
    if (!tabs.has(tab)) tabs.set(tab, new Map());
    const seen = tabs.get(tab);
    function visit(nodes, parent) {
      for (const node of nodes) {
        const section = node.section ? `${parent} / ${node.section}` : parent;
        if (Object.hasOwn(node, "page")) {
          pageCount++;
          const label = `${section} / ${node.page}`;
          // Families and weights do not distinguish repeated glyphs.
          const glyph = typeof node.icon === "string" && iconClasses.exec(node.icon)?.[1];
          if (!glyph) {
            errors.push(`${label}: missing or invalid Font Awesome icon; use a family and one glyph, e.g. fa-duotone fa-book-open`);
          } else if (seen.has(glyph)) {
            errors.push(`${label}: duplicate ${glyph}; already used by ${seen.get(glyph)}`);
          } else {
            seen.set(glyph, label);
          }
        }
        if (node.contents != null) visit(node.contents, section);
        if (node.layout != null) visit(node.layout, section);
      }
    }
    if (item.layout != null) visit(item.layout, tab);
  }
  return { errors, tabCount: tabs.size, pageCount };
}

async function main() {
  const fernRoot = path.join(projectRoot, "fern");
  const config = parse(await readFile(path.join(fernRoot, "docs.yml"), "utf8"));
  const allErrors = [];
  let checked = 0;
  let summary;
  for (const locale of config.translations ?? []) {
    const code = locale.lang;
    try {
      const overlay = locale.default ? null : parse(await readFile(path.join(fernRoot, "translations", code, "docs.yml"), "utf8"));
      const navigation = overlay ? mergeNavigationOverlay(config.navigation, overlay.navigation) : config.navigation;
      const result = inspectNavigationIcons(navigation);
      summary ??= result;
      allErrors.push(...result.errors.map((message) => `[${code}] ${message}`));
      checked++;
    } catch (error) {
      allErrors.push(`[${code}] ${error.message}`);
    }
  }
  if (!checked) allErrors.push("No configured navigation locales were checked");
  if (allErrors.length) {
    console.error(`Navigation icon checks failed with ${allErrors.length} issue(s):\n${allErrors.map((message) => `- ${message}`).join("\n")}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Navigation icons verified: ${summary.tabCount} top-level tabs, ${summary.pageCount} sidebar entries per locale, ${checked} locales. Glyphs are unique within each tab across all sections; reuse across different tabs is allowed.`);
}

let isMain = false;
if (process.argv[1]) {
  try {
    isMain = realpathSync(process.argv[1]) === scriptPath;
  } catch {
    // Imports from stdin or eval may have no executable file to resolve.
  }
}
if (isMain) await main();
