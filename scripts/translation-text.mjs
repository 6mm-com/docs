const protectedTerms = [
  "auth.tokenProvider",
  "auth_exchange_failed",
  "token_provider_missing",
  "partner-token",
  "agent-sso",
  "Orange Bit Technologies Limited",
  "Embedded API / SDK",
  "Developer API",
  "Trading Widget SDK",
  "Trading Widget",
  "6MM Docs",
  "Agent Java SDK",
  "Agent PHP SDK",
  "Agent SDKs",
  "Agent SDK",
  "6 Market Maker",
  "Telegram",
  "API Key",
  "REST API",
  "WebSocket",
  "Streamable HTTP",
  "Webhooks",
  "Webhook",
  "webhooks",
  "webhook",
  "Java",
  "PHP",
  "OAuth",
  "OpenAPI",
  "Postman",
  "JWT",
  "HMAC",
  "SHA-256",
  "SDKs",
  "SDK",
  "APIs",
  "API",
  "6MM",
  "USDT",
  "KYC",
  "AML",
  "IP",
  "JSON",
  "HTTP",
  "HTTPS",
  "GET",
  "POST",
  "PUT",
  "DELETE",
  "PATCH",
  "OPTIONS",
  "listenKey",
];
const protectedTermPattern = new RegExp(
  `\\b(?:${protectedTerms
    .sort((left, right) => right.length - left.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})\\b`,
  "g",
);

const validateRestoredText = (restored) => {
  if (restored.includes("[[[ph") && /\[\[\[ph\d+\]\]\]/.test(restored)) {
    throw new Error(`Unrestored placeholder in translated text: ${restored}`);
  }
  return restored;
};

function placeholder(kind, index) {
  return `[[[${kind}${String(index).padStart(6, "0")}]]]`;
}

export function protectText(value) {
  const protectedValues = [];
  let text = value;
  const protect = (match) => {
    const token = placeholder("ph", protectedValues.length);
    protectedValues.push({ token, value: match });
    return token;
  };

  if (text.includes("`")) text = text.replace(/`[^`\n]+`/g, protect);
  if (text.includes("TradingWidget.")) text = text.replace(/\bTradingWidget\.create\(\)/g, protect);
  if (text.includes("{")) text = text.replace(/\{[^{}\n]*\}/g, protect);
  if (text.includes("](/")) text = text.replace(/(?<=\]\()\/[^)\s]+(?=\))/g, protect);
  if (text.includes("http")) text = text.replace(/https?:\/\/[^\s)>"']+/g, protect);
  if (text.includes("@")) text = text.replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, protect);
  if (text.includes("|")) text = text.replace(/\|/g, protect);
  if (text.includes("<")) text = text.replace(/<[^>\n]+>/g, protect);

  // Translate the surrounding prose without splitting an amount from its unit.
  if (text.includes("USDT")) text = text.replace(/[+−-]?\d[\d,]*(?:\.\d+)?[ \u00a0\u202f]+USDT\b/g, protect);
  text = text.replace(protectedTermPattern, protect);
  text = text.replace(/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g, protect);
  text = text.replace(/\b[A-Z][A-Z0-9_-]{2,}\b/g, protect);

  if (protectedValues.length === 0) return { text, restore: validateRestoredText };

  return {
    text,
    restore(translated) {
      let restored = translated;
      for (let index = protectedValues.length - 1; index >= 0; index--) {
        const { token, value } = protectedValues[index];
        // Protected source text is literal, including JavaScript replacement tokens.
        restored = restored.replaceAll(token, () => value);
      }
      return validateRestoredText(restored);
    },
  };
}

function shouldTranslateLine(line) {
  // Empty lines and table separators contain no translatable letters.
  return /[A-Za-z]/.test(line) && !/^\s*(?:slug|layout|icon|canonical-url|hide-[\w-]+):/.test(line);
}

// Markdown authors may escape the opening bracket in a type such as string[].
export function isTableType(value) {
  return /^(?:string|bool|boolean|int(?:32|64)?|float|double|integer|number|object|array|null)(?:\\?\[\])?$/i.test(value);
}

export function extractDocumentRecords(content, relativePagePath = "") {
  const lines = content.split("\n");
  const records = [];
  if (lines[0].trim() !== "---") return { lines, records };
  let attributeSequence = 0;
  let inFence = false;
  let inFrontmatter = true;
  const widgetGuide = relativePagePath.startsWith("docs/pages/sdk/trading-widget/");
  let widgetTable = "";

  function translationToken(value, index) {
    const token = placeholder("attr", attributeSequence++);
    records.push({
      kind: "attribute",
      index,
      token,
      ...protectText(value),
    });
    return token;
  }

  function tokenizeTextFragment(fragment, index, tableCell = false) {
    if (!/[A-Za-z]/.test(fragment)) return fragment;
    const core = fragment.trim();
    if (tableCell && isTableType(core)) return fragment;
    const start = fragment.search(/\S/);
    const linked = tableCell ? tokenizeMarkdownLinks(core, index) : null;
    const token = linked ?? translationToken(core, index);
    return fragment.slice(0, start) + token + fragment.slice(start + core.length);
  }

  function tokenizeMarkdownLinks(value, index) {
    if (!value.includes("](")) return null;
    const linkPattern = /(!?)\[([^\]]+)\]\(([^)]+)\)/g;
    let cursor = 0;
    let output = "";
    for (const match of value.matchAll(linkPattern)) {
      output += tokenizeTextFragment(value.slice(cursor, match.index), index);
      output += `${match[1]}[${translationToken(match[2], index)}](${match[3]})`;
      cursor = match.index + match[0].length;
    }
    if (cursor === 0) return null;
    output += tokenizeTextFragment(value.slice(cursor), index);
    return output;
  }

  for (let index = 1; index < lines.length; index += 1) {
    let line = lines[index];
    if (inFrontmatter) {
      if (line.trim() === "---") {
        inFrontmatter = false;
        continue;
      }
      const frontmatterMatch = line.match(
        /^(\s*(?:title|headline|subtitle|description):\s*)(["']?)(.*?)(\2)\s*$/,
      );
      if (frontmatterMatch && frontmatterMatch[3]) {
        const protectedRecord = protectText(frontmatterMatch[3]);
        records.push({
          kind: "line",
          index,
          prefix: `${frontmatterMatch[1]}${frontmatterMatch[2]}`,
          suffix: frontmatterMatch[4],
          ...protectedRecord,
        });
      }
      continue;
    }

    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !shouldTranslateLine(line)) continue;
    if (widgetGuide && /^## \w+\([^()]*\)\s*$/.test(line)) continue;

    if (line.includes('="')) {
      line = line.replace(
        /\b(title|alt|aria-label|label|placeholder)="([^"]+)"/g,
        (match, attribute, value) => {
          if (!/[A-Za-z]/.test(value)) return match;
          return `${attribute}="${translationToken(value, index)}"`;
        },
      );
      lines[index] = line;
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      // Widget reference tables use plain text for literal SDK values.
      // Keep escaped pipes inside an enum in the same cell.
      const cells = line.split(/(?<!\\)\|/);
      const header = !/^\s*\|/.test(lines[index - 1]);
      if (widgetGuide && header) widgetTable = cells.slice(1, -1).map(cell => cell.trim()).join("|");
      lines[index] = cells.map((cell, column) => {
        if (widgetGuide && !header) {
          if (widgetTable === "Field|Type|Default|Notes") {
            if (column <= 2 || (column === 3 && /^(?:BTCUSDT|dark|default|false|\[\])$/.test(cell.trim()))) return cell;
          } else if (column === 1 && /^(?:Event\|Trigger|Value\|Container|Method\|Purpose|Field\|Direction\|Description)$/.test(widgetTable)) {
            return cell;
          }
        }
        return tokenizeTextFragment(cell, index, true);
      }).join("|");
      continue;
    }

    if (/^\s*<\/?(?:h[1-6]|div|span|p|Card|CardGroup|Button|Frame|Tabs|Tab|Accordion|AccordionGroup|Note|Warning|Tip|Info|img)\b/i.test(line)) {
      const parts = line.split(/(<[^>\n]+>)/g);
      // Captured tags occupy odd indexes. Only text fragments need translation.
      for (let i = 0; i < parts.length; i += 2) parts[i] = tokenizeTextFragment(parts[i], index);
      lines[index] = parts.join("");
      continue;
    }

    const blockPrefix = line.match(/^(\s*(?:(?:>\s*)+|#{1,6}\s+|\d+\.\s+|[-*]\s+))/)?.[0] ?? "";
    const body = line.slice(blockPrefix.length);
    const linkedLine = tokenizeMarkdownLinks(body, index);
    if (linkedLine != null) {
      lines[index] = blockPrefix + linkedLine;
      continue;
    }

    // Protect both delimiters of a blockquote title. Translating the stars
    // can insert spaces that leave them visible instead of rendering bold.
    const title = blockPrefix.includes(">") && body.match(/^\*\*([^*]+)\*\*([ \t\r]*)$/);
    const protectedRecord = protectText(title ? title[1] : body);
    const prose = protectedRecord.text.includes("[[[ph")
      ? protectedRecord.text.replace(/\[\[\[ph\d+\]\]\]/g, "")
      : protectedRecord.text;
    if (!/[A-Za-z]/.test(prose)) continue;
    if (title) {
      const { text, restore } = protectedRecord;
      records.push({ kind: "line", index, prefix: blockPrefix + "**", suffix: "**" + title[2],
        text, restore: value => restore(value).trim() });
    } else {
      records.push({ kind: "line", index, prefix: blockPrefix, suffix: "", ...protectedRecord });
    }
  }

  return { lines, records };
}
