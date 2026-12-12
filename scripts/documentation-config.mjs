import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const fernRoot = path.join(projectRoot, "fern");
export const translationsRoot = path.join(fernRoot, "translations");
export const manifestPath = path.join(translationsRoot, ".translation-manifest.json");

export function translationPath(locale, relativePath = "") {
  return path.join(translationsRoot, locale, relativePath);
}

export async function readDocsConfig(root = fernRoot) {
  // Commands that only use the paths do not need a YAML parser.
  const { parse } = await import("yaml");
  return parse(await readFile(path.join(root, "docs.yml"), "utf8"));
}
