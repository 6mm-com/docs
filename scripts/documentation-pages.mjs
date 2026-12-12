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
