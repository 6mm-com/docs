import { parse as parseYaml } from "yaml";
import { activeDocumentationPages } from "./documentation-pages.mjs";
import { externalActions, frontmatter, hasPageMetadata, indexingDisabled } from "./documentation-text.mjs";
import { locales } from "./locale-config.mjs";
import { orderedBatches } from "./ordered-batches.mjs";

// The site omits tab slugs. Section indexes consequently share one namespace,
// even though page frontmatter gives articles their own independent paths.
export function sectionIndexPaths(config) {
  const paths = new Map();
  const wildcard = ":slug*";
  for (const { tab, layout } of config.navigation) {
    if (!config.tabs[tab]["skip-slug"]) continue;
    for (const { section, slug } of layout) {
      const segment = slug ?? section.replace(/([a-z0-9])([A-Z])/g, "$1-$2")
        .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!segment) throw new Error(`Missing section slug for ${tab} / ${section}`);
      const path = `/${segment}/llms.txt`;
      if (paths.has(path)) throw new Error(`Duplicate section index ${path} for ${paths.get(path)} and ${tab}`);
      const redirect = config.redirects?.find(({ source }) => source === path ||
        (source.endsWith(`/${wildcard}`) && path.startsWith(source.slice(0, -wildcard.length))));
      if (redirect) throw new Error(`Section index ${path} is shadowed by redirect ${redirect.source}`);
      paths.set(path, tab);
    }
  }
  return paths;
}

// Agents can cite one entry without fetching the article. Carry over the
// opening availability warning, never a quotation later in the page.
function indexSummary(source, summary) {
  const body = source.replace(/^---\n[\s\S]*?\n---\s*/, "");
  const warning = body.match(/^>[ \t]+\*\*(Planned — not yet launched)\*\*[ \t]*(?:\n|$)/);
  if (warning) return `${warning[1]}. ${summary}`;
  // The wallet overview introduces the product before its availability note.
  const note = body.match(/^(?:[^#<>`\n]+\n\n)?<Note>\n([^.<>\n]+ is in development ahead of its public launch\.)[^\n]*\n<\/Note>/);
  return note ? `${note[1]} ${summary}` : summary;
}

// Fern's English homepage is served as /index.md. Appending .md to the
// root or following /home.md produces a "Page Not Found" document with HTTP 200.
export async function documentationIndex(config, readPage) {
  if (config.agents?.["llms-txt"] !== "./llms.txt") {
    throw new Error("Configure agents.llms-txt as ./llms.txt in fern/docs.yml");
  }
  const host = config.metadata?.["canonical-host"];
  if (!host) throw new Error("The documentation index needs a canonical host");
  sectionIndexPaths(config);
  const origin = `https://${host}`;
  const links = new Map();
  const urls = new Set();
  for await (const [page, text] of orderedBatches(activeDocumentationPages(config), readPage)) {
    const source = text.replaceAll("\r\n", "\n");
    const meta = frontmatter(source, parseYaml);
    if (indexingDisabled(meta)) continue;
    const { title, slug } = meta;
    const summary = meta.description || meta.subtitle;
    if (!hasPageMetadata(meta)) throw new Error(`Incomplete index metadata in ${page}`);
    const canonical = origin + (slug === "/" ? "/" : "/" + slug);
    if (meta["canonical-url"] !== undefined && meta["canonical-url"] !== canonical) {
      throw new Error("Canonical URL mismatch in " + page + ": expected " + canonical);
    }
    const url = slug === "/" ? origin + "/index.md" : canonical + ".md";
    if (urls.has(url)) throw new Error(`Duplicate Markdown URL in ${page}: ${url}`);
    urls.add(url);
    const entry = [`- [${title.replaceAll("]", "\\]")}](${url}): ${indexSummary(source, summary)}`];
    for (const [href, label] of externalActions(text)) {
      entry.push(`  - [${label.replaceAll("]", "\\]")}](${href})`);
    }
    links.set(page, entry.join("\n"));
  }

  const lines = [
    `# ${config.title}`, "",
    "> Official 6MM documentation. Each page below links directly to its English Markdown source.",
    "", `MCP server for documentation queries: ${origin}/_mcp/server`,
  ];
  for (const { tab, layout } of config.navigation) {
    const entries = [];
    for (const section of layout) {
      for (const { path } of section.contents) {
        if (!links.has(path)) continue;
        entries.push(links.get(path));
        links.delete(path);
      }
    }
    if (entries.length) lines.push("", `## ${config.tabs[tab]["display-name"]}`, "", ...entries);
  }

  lines.push("", "## Other languages", "",
    "Use the language codes below to read translated articles at `/{lang}/{path}.md`. Keep the English article path. Each translated homepage is at `/{lang}.md`.", "");
  for (const { lang, default: isDefault } of config.translations) {
    if (isDefault) continue;
    const label = locales.find(locale => locale.code === lang)?.label ?? lang;
    lines.push(`- [${label}](${origin}/${lang}/llms.txt) · [${lang} homepage](${origin}/${lang}.md)`);
  }
  return lines.join("\n") + "\n";
}
