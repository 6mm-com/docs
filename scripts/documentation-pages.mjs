import { readdir } from "node:fs/promises";
import path from "node:path";

export function activeDocumentationPages(config) {
  const pages = new Set();
  for (const navigationItem of config.navigation ?? []) {
    for (const section of navigationItem.layout ?? []) {
      for (const { path: page } of section.contents ?? []) {
        if (page?.startsWith("docs/pages/")) pages.add(page);
      }
    }
  }
  if (pages.size === 0) throw new Error("English navigation does not list any documentation pages");
  return [...pages];
}

// Overlays inherit destinations by position. Review and release checks need
// the same set of translated labels, including repeated sidebar entries.
export function navigationOverlayError(config, overlay) {
  const labeled = value => typeof value === "string" && value.trim() !== "";
  const aligned = (base, translated) => Array.isArray(translated) && base.length === translated.length;
  const tabs = Object.keys(config.tabs);
  if (Object.keys(overlay?.tabs ?? {}).length !== tabs.length) return "navigation tab count does not match the English source";
  for (const key of tabs) {
    if (!labeled(overlay.tabs[key]?.["display-name"])) return `missing navigation tab label: ${key}`;
  }
  if (!aligned(config.navigation, overlay?.navigation)) return "navigation group count does not match the English source";
  for (const [i, { tab, layout }] of config.navigation.entries()) {
    const group = overlay.navigation[i];
    if (group?.tab !== tab || !aligned(layout, group.layout)) return `misaligned navigation for tab: ${tab}`;
    for (const [j, { section, contents }] of layout.entries()) {
      const translated = group.layout[j];
      if (!labeled(translated?.section) || !aligned(contents, translated.contents)) {
        return `missing or misaligned navigation section: ${tab} / ${section}`;
      }
      for (const [k, item] of contents.entries()) {
        if (!labeled(translated.contents[k]?.page)) return `missing navigation label for ${item.path}`;
      }
    }
  }
}

// Keep paths in navigation format on every platform, in directory traversal order.
export async function listDocumentationFiles(root, include, start = "") {
  const files = [];
  async function scan(directory) {
    for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
      const relative = directory ? `${directory}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await scan(relative);
      else if (include(entry.name)) files.push(relative);
    }
  }
  await scan(start);
  return files;
}

export async function assertSourcePagesListed(fernRoot, activePages, directory = "docs/pages") {
  const listed = new Set(activePages);
  const files = await listDocumentationFiles(fernRoot, name => /\.mdx?$/.test(name), directory);
  const unlisted = files.filter(file => !listed.has(file));
  if (unlisted.length) {
    throw new Error(`English documentation pages missing from navigation:\n${unlisted.sort().join("\n")}`);
  }
}
