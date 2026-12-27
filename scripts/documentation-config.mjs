import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const fernRoot = path.join(projectRoot, "fern");
export const translationsRoot = path.join(fernRoot, "translations");
export const manifestPath = path.join(translationsRoot, ".translation-manifest.json");

// Check the two explicit directives required by the docs site. A rule for a
// named crawler alone does not open the site to the default group.
export function hasPublicRobotsRules(text) {
  let wildcard = false;
  let hasRules = false;
  let allowsRoot = false;
  let sitemap = false;
  for (const line of text.split(/\r?\n/)) {
    const field = line.split("#", 1)[0].trim();
    const colon = field.indexOf(":");
    if (colon < 0) continue;
    const name = field.slice(0, colon).trim().toLowerCase();
    const value = field.slice(colon + 1).trim();
    if (name === "user-agent") {
      // Consecutive User-agent fields share the rules that follow them.
      if (hasRules) wildcard = false;
      wildcard ||= value === "*";
      hasRules = false;
    } else if (name === "allow" || name === "disallow") {
      hasRules = true;
      if (wildcard && name === "allow" && value === "/") allowsRoot = true;
    } else if (name === "sitemap" && value === "https://docs.6mm.com/sitemap.xml") {
      sitemap = true;
    }
  }
  return allowsRoot && sitemap;
}

// docs.yml lists local files. Keep literal # and percent escapes in their names.
export function fernPath(file) {
  return path.join(fernRoot, file);
}

// Validate the same robots file that Fern is configured to serve.
export function robotsPath(config) {
  const file = config.agents?.["robots-txt"];
  if (typeof file !== "string" || path.normalize(file) !== "robots.txt") {
    throw new Error("Configure agents.robots-txt as ./robots.txt in fern/docs.yml");
  }
  return fernPath(file);
}

export function translationPath(locale, relativePath = "") {
  return path.join(translationsRoot, locale, relativePath);
}

// Use the repository's line endings for page hashes, Markdown parsing and
// comparisons. Reading a CRLF checkout must not invalidate reviewed pages.
export function readPageTextSync(file) {
  return readFileSync(file, "utf8").replaceAll("\r\n", "\n");
}

export async function readPageText(file) {
  return (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
}

export async function readDocsConfig(root = fernRoot) {
  // Commands that only use the paths do not need a YAML parser.
  const { parse } = await import("yaml");
  return parse(await readFile(path.join(root, "docs.yml"), "utf8"));
}
