export function frontmatter(content, parseYaml) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  // Only unusual indexing fields need YAML quoting, comments and boolean
  // normalization. Keep the common flat headers on the simple path.
  if (parseYaml && /^[ \t]*(?:noindex|nofollow|["'](?:noindex|nofollow|canonical-url)["'])[ \t]*:/m.test(match[1])) {
    return Object.fromEntries(Object.entries(parseYaml(match[1])).map(([key, value]) => [key, String(value ?? "")]));
  }
  const result = {};
  for (const line of match[1].split("\n")) {
    const field = line.match(/^([a-z][\w-]*):\s*(.*)$/i);
    if (field) result[field[1]] = field[2].replace(/^["']|["']$/g, "");
  }
  return result;
}

// Match each icon to its destination even when translated cards are reordered.
export function cardDestinations(content, locale = "", readProse = withoutExamples) {
  const pairs = new Map();
  if (!content.includes("<Card")) return pairs;
  const prefix = "/" + locale + "/";
  for (const [, props] of readProse(content).matchAll(/<Card\s([^>]*)>/g)) {
    const icon = props.match(/(?:^|\s)icon\s*=\s*["']([^"']+)["']/)?.[1];
    const href = props.match(/(?:^|\s)href\s*=\s*["']([^"']+)["']/)?.[1];
    if (!icon || !href) continue;
    const target = locale && href.startsWith(prefix) ? href.slice(prefix.length - 1) : href;
    const key = icon + " → " + target;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  return pairs;
}

export function indexingDisabled(meta) {
  return meta.noindex === "true" || meta.nofollow === "true";
}

export function hasPageMetadata(meta) {
  return Boolean(meta.title?.trim() && (meta.description || meta.subtitle)?.trim() && meta.slug?.trim() &&
    (meta.headline === undefined || meta.headline.trim()));
}

// A damaged page can retain all its bookmarks and SEO fields even if
// every paragraph, table and code sample has disappeared.
export function hasPageBody(content) {
  const end = content.indexOf("\n---\n", 4);
  if (end === -1) return false;
  for (const [line] of content.slice(end + 5).matchAll(/[^\n]+/g)) {
    const text = line.trim();
    if (text && !/^(?:#{1,6}(?:\s|$)|<span\b[^>]*\bdata-sixmm-[^>]*><\/span>$|\*{3,}$|-{3,}$|_{3,}$)/.test(text)) return true;
  }
  return false;
}

export function internalDestinations(content) {
  const destinations = [];
  // Keep href targets before Markdown links, including duplicates, for repair output.
  if (content.includes("href=")) {
    for (const match of content.matchAll(/\bhref=["'](\/[^"']+)["']/g)) destinations.push(match[1]);
  }
  if (content.includes("](/")) {
    for (const match of content.matchAll(/\]\((\/[^)\s]+)[^)]*\)/g)) destinations.push(match[1]);
  }
  return destinations;
}

function withoutExamples(content) {
  if (!content.includes("`") && !content.includes("~~~")) return content;
  return content.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*\r?$|`[^`\n]+`/gm, "");
}

// Each check keeps its cheap guard on the original MDX. Only strip examples
// when needed, and share the result for this page alone.
export function inspectPageLinks(content, currentPath, pages, bookmarks, locale = "") {
  let prose;
  const readProse = () => prose ??= withoutExamples(content);
  return {
    missing: unresolvedPageLinks(content, currentPath, pages, bookmarks, readProse),
    malformed: malformedPageLinks(content, readProse),
    examples: linkedExampleUrls(content, readProse),
    external: externalDestinations(content, readProse),
    cards: cardDestinations(content, locale, readProse),
  };
}

// Matching a translation to its source does not prove the destination exists.
// Resolve local bookmarks too, and only load a target's IDs for a fragment.
export function unresolvedPageLinks(content, currentPath, pages, bookmarks, readProse = withoutExamples) {
  if (!content.includes("](") && !content.includes("href")) return [];
  const missing = [];
  const links = /\bhref\s*=\s*["']((?:[/#]|\.\.?\/)[^"'\s]*)["']|\]\(((?:[#\/]|\.\.?\/)[^\s)]*)/g;
  for (const [, attribute, markdown] of readProse(content).matchAll(links)) {
    const href = attribute ?? markdown;
    const hash = href.indexOf("#");
    // Resolve ./ and ../ against the public route, not the MDX source directory.
    const target = href.startsWith(".") ? new URL(href, "https://docs.6mm.com" + currentPath).pathname : href;
    if (/^\/(?:\/|docs\/|assets\/)/.test(target)) continue;
    const path = target.startsWith("#") ? currentPath : target.split(/[?#]/, 1)[0].replace(/\/$/, "") || "/";
    const page = pages.get(path);
    if (!page) {
      missing.push(href);
    } else if (hash !== -1 && hash < href.length - 1) {
      let id;
      try { id = decodeURIComponent(href.slice(hash + 1)); }
      catch { missing.push(href); continue; }
      if (!bookmarks(page).has(id)) missing.push(href);
    }
  }
  return missing;
}

// Fern's Markdown keeps Button and Download labels but drops their targets.
// Keep the external destinations in the index. Internal pages have entries
// of their own, and code examples must not create actionable links.
export function externalActions(content) {
  if (!/<(?:Button|Download)\b/.test(content)) return [];
  const targets = new Map();
  for (const [, tag, props, label] of withoutExamples(content).matchAll(/<(Button|Download)\b([^>]*)>([^<>]+)<\/\1>/g)) {
    const attribute = tag === "Button" ? /\shref=["'](https:\/\/[^"'()<>\s]+)["']/ : /\ssrc=["'](https:\/\/[^"'()<>\s]+)["']/;
    const href = props.match(attribute)?.[1];
    if (href && label.trim()) targets.set(href, label.trim().replace(/\s+/g, " "));
  }
  return [...targets];
}

// Fern turns bare example endpoints in tables and prose into clickable links.
// Quotation marks and trailing text can become part of an autolink's host.
// Protect literals as code, or specify an explicit link for real destinations.
export function linkedExampleUrls(content, readProse = withoutExamples) {
  if (!/example\.(?:com|org|net)|baseUrl|webhookUrl/i.test(content)) return [];
  const urls = [];
  // Translations can place a verb after the option, or use a nonbreaking space.
  const pattern = /(?:(\b(?:baseUrl|webhookUrl))[\p{L}\p{M}\p{Zs}\t]*[:：=][\p{Zs}\t]*["'„“‘「]?)?(https?:\/\/[^\s<>"'`|)“”‘’」]+)/giu;
  for (const [, option, url] of readProse(content).matchAll(pattern)) {
    if (option || /^https?:\/\/(?:[\w-]+\.)*example\.(?:com|org|net)(?=[:/?#]|[.,。]?$)/i.test(url)) {
      urls.push(url);
    }
  }
  return urls;
}

// A valid link in a related-pages section can hide broken Markdown in the
// article. Check the damaged delimiters separately from destination parity.
export function malformedPageLinks(content, readProse = withoutExamples) {
  if (!content.includes("(/") && !content.includes("（/")) return [];
  const links = [];
  const prose = readProse(content);
  // A bare "](/path)" is counted by destination checks but is rendered as
  // text. Track nested label brackets, including labels with inline code.
  let depth = 0;
  for (const [token] of prose.matchAll(/\n|[\[【]|[\]】](?:\(\/(?!\/)[^\s)]+\))?/g)) {
    if (token === "\n") depth = 0;
    else if (token === "[" || token === "【") depth++;
    else if (depth) depth--;
    else if (token.length > 1) links.push(token);
  }
  for (const match of prose.matchAll(/[\[【][^\[\]【】\n]+?(?:[\]】][ \t]*|[ \t]+)[(（]\/(?!\/)[^\s)）]+[)）]/g)) {
    const link = match[0];
    if (!link.startsWith("[") || !link.includes("](/") || !link.endsWith(")")) links.push(link);
  }
  return links;
}

// Compare the literal targets, including fragments. Translated labels and
// punctuation outside a link must never change its address.
export function externalDestinations(content, readProse = withoutExamples) {
  if (!content.includes("](") && !content.includes("href=")) return [];
  const prose = readProse(content);
  const targets = [];
  for (const match of prose.matchAll(/\bhref=["']((?:https?:\/\/|mailto:)[^"'\s]+)["']|\]\(((?:https?:\/\/|mailto:)[^\s)]+)(?:\s+["'][^"']*["'])?\)/gi)) {
    targets.push(match[1] ?? match[2]);
  }
  return targets.sort();
}

// Prediction examples use whole USDT amounts. Normalize thousands separators
// across locales while preserving signs, repeated values and the order of cells.
export function predictionAmounts(content) {
  return Array.from(
    content.matchAll(/([+−-]?\d+(?:[.,\u00a0\u202f ]\d{3})*)[ \u00a0\u202f]*USDT/g),
    ([, amount]) => amount.replace(/[.,\u00a0\u202f ]/g, "").replace("−", "-"),
  );
}
