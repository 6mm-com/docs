export function frontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const result = {};
  for (const line of match[1].split("\n")) {
    const field = line.match(/^([a-z][\w-]*):\s*(.*)$/i);
    if (field) result[field[1]] = field[2].replace(/^["']|["']$/g, "");
  }
  return result;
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

// Prediction examples use whole USDT amounts. Normalize thousands separators
// across locales while preserving signs, repeated values and the order of cells.
export function predictionAmounts(content) {
  return Array.from(
    content.matchAll(/([+−-]?\d+(?:[.,\u00a0\u202f ]\d{3})*)[ \u00a0\u202f]*USDT/g),
    ([, amount]) => amount.replace(/[.,\u00a0\u202f ]/g, "").replace("−", "-"),
  );
}
