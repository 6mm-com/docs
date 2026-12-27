const pattern = /^(?:<span\b[^\r\n]*[ \t]data-sixmm-canonical-anchor="([^"\r\n]+)"[^\r\n]*><\/span>\r?\n(?:\r?\n)?)?(#{2,6}) ([^\r\n]+)\r?$|^<h([2-6]) id="([^"]+)">([^\r\n]*)<\/h[2-6]>\r?$|^<span\b[^\r\n]*[ \t]data-sixmm-anchor-target="([^"\r\n]*)"[^\r\n]*><\/span>\r?$/gm;
function slug(text) {
  if (text.includes("<")) text = text.replace(/<[^>]*>/g, "");
  return text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "").replace(/[ \u00a0]/g, "-");
}
function decode(text) {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}
export function unique(base, seen) {
  let id = base, suffix = 0;
  while (seen.has(id)) id = base + "-" + (++suffix);
  seen.add(id);
  return id;
}
const fencedCode = /^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:`{3,}|~{3,})[ \t]*\r?$/gm;
export function sections(content) {
  const fences = content.includes("```") || content.includes("~~~")
    ? content.matchAll(fencedCode)
    : null;
  let fence = fences?.next().value;
  const headings = [];
  const aliases = [];
  for (const match of content.matchAll(pattern)) {
    // Both matches and fence intervals arrive in document order.
    while (fence && fence.index + fence[0].length <= match.index) fence = fences.next().value;
    if (fence && match.index >= fence.index) continue;
    // Read only a real id attribute on the marker. Heading text and data-id
    // attributes can contain the same string without defining a bookmark.
    let markerId, target;
    if (match[1] || match[7] !== undefined) {
      const marker = match[0].split("\n", 1)[0];
      for (const [, name, value] of marker.matchAll(/[ \t]([^\s=<>"']+)=("[^"]*"|'[^']*')/g)) {
        if (name === "id") markerId = value.slice(1, -1);
        if (name === "data-sixmm-anchor-target") target = value.slice(1, -1);
      }
    }
    if (match[7] !== undefined) {
      aliases.push({ id: markerId, target, before: headings.length });
      continue;
    }
    let text = match[3] || decode(match[6]);
    if (text.includes("<a")) text = text.replace(/\s*<a\b[^>]*><\/a>/g, "");
    headings.push({
      match, level: match[2]?.length || Number(match[4]),
      id: match[1] || match[5], text, target,
      markerId,
    });
  }
  const nativeIds = new Set();
  for (const heading of headings) heading.nativeId = unique(slug(heading.text), nativeIds);
  return { headings, aliases };
}

export function pageBookmarks(content) {
  const { headings, aliases } = sections(content);
  const ids = new Set(aliases.map(alias => alias.id));
  for (const heading of headings) {
    ids.add(heading.nativeId);
    if (heading.markerId) ids.add(heading.markerId);
    if (heading.id) ids.add(heading.id);
  }
  if (content.includes("<Accordion ")) {
    const body = content.replace(fencedCode, "").replace(/`[^`\n]+`/g, "");
    for (const [, title, id] of body.matchAll(/<Accordion title="([^"]+)"(?: id="([^"]+)")?>/g)) {
      ids.add(id || slug(decode(title)));
    }
  }
  return ids;
}

export function checkLegacyAliases({ headings, aliases }, file) {
  if (!aliases.length) return;
  const used = new Set(headings.flatMap(heading => [heading.id, heading.nativeId]));
  for (const { id, target, before } of aliases) {
    if (!target || headings[before]?.id !== target || headings[before].target) {
      throw new Error("Invalid legacy alias target: " + file + "#" + target);
    }
    if (!id || /[\s<>"&]/.test(id)) throw new Error("Invalid legacy alias ID: " + file);
    if (used.has(id)) throw new Error("Duplicate legacy alias: " + file + "#" + id);
    used.add(id);
  }
}

// Each locale shares the source IDs, but validates its own headings and aliases.
export function createHeadingValidator(sourceSections, file, { check }) {
  const seen = new Set();
  const canonical = sourceSections.headings.map(heading => unique(heading.id || heading.nativeId, seen));
  return (parsed, locale) => {
    const { headings } = parsed;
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
    checkLegacyAliases(parsed, locale.lang + ":" + file);
    if (check) {
      for (const heading of headings) {
        const { id } = heading;
        if (!heading.match[1]) throw new Error("Non-native or unstable heading: " + locale.lang + ":" + file);
        if (heading.markerId !== id && heading.nativeId !== id) throw new Error("Missing canonical alias: " + locale.lang + ":" + file);
        if (heading.markerId && heading.markerId !== id) throw new Error("Wrong canonical alias: " + locale.lang + ":" + file);
      }
    }
    // Resolve missing markers first. Rebuilding can drop a redundant marker
    // but cannot resolve a native ID that points to a different chapter.
    for (const { nativeId, id, markerId } of headings) {
      if (ids.has(nativeId) && (nativeId !== id || (check && markerId))) {
        throw new Error("Duplicate section ID: " + locale.lang + ":" + file + "#" + nativeId);
      }
    }
  };
}

// Legacy IDs are locale-specific. A newly translated page only contains the
// English section markers, so restore reviewed IDs at those markers by name.
export function retainLegacyAliases(previous, translated, file) {
  if (!previous?.includes("data-sixmm-anchor-target=")) return translated;
  const prior = sections(previous);
  const { aliases } = prior;
  if (!aliases.length) return translated;
  checkLegacyAliases(prior, file);
  const next = sections(translated);
  const insertions = new Map();
  for (const { id, target } of aliases) {
    const before = next.headings.findIndex(heading => heading.id === target);
    if (before === -1) throw new Error("Invalid legacy alias target: " + file + "#" + target);
    const heading = next.headings[before];
    if (heading.nativeId === id || next.aliases.some(alias => alias.id === id && alias.target === target)) continue;
    next.aliases.push({ id, target, before });
    const offset = heading.match.index;
    const tag = '<span id="' + id + '" data-sixmm-anchor-target="' + target + '" aria-hidden="true"></span>';
    insertions.set(offset, (insertions.get(offset) || "") + tag + "\n\n");
  }
  checkLegacyAliases(next, file);
  // The source may reorder sections. Work backwards to keep offsets valid.
  for (const offset of [...insertions.keys()].sort((a, b) => b - a)) {
    translated = translated.slice(0, offset) + insertions.get(offset) + translated.slice(offset);
  }
  return translated;
}
