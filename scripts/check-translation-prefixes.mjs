import assert from "node:assert/strict";
import { extractDocumentRecords, protectText } from "./translation-text.mjs";

// Exercise the shared implementation without a provider or file writes.
const input = ["---", "title: Example", "---", "> Read [the guide](/sdk/overview).",
  "> > Keep nested quotes.", "## Read [the guide](/sdk/overview)",
  "- Read [the guide](/sdk/overview)", "1. Read [the guide](/sdk/overview)",
  "```js", "const comparison = a > b;", "```"].join("\n");
const { lines, records } = extractDocumentRecords(input);
assert.equal(lines[3].startsWith("> "), true);
for (const record of records) {
  if (record.kind === "line") lines[record.index] = record.prefix + "TRANSLATED" + record.suffix;
  else lines[record.index] = lines[record.index].replace(record.token, "TRANSLATED");
  assert.doesNotMatch(record.text, /^(?:>\s*|#{1,6}\s+|[-*]\s+|\d+\.\s+)/,
    "Markdown prefixes must never reach the translation provider");
}
assert.equal(lines[3], "> TRANSLATED [TRANSLATED](/sdk/overview).");
assert.equal(lines[4], "> > TRANSLATED");
assert.match(lines[5], /^## /);
assert.match(lines[6], /^- /);
assert.match(lines[7], /^1\. /);
assert.equal(lines[9], "const comparison = a > b;", "Fenced code stays untouched");
const titles = extractDocumentRecords([
  "---", "---", "> **Planned — not yet launched**", "> > **Check SDK access**  \r", "> **SDK**",
  "> **See** the other section.",
].join("\n"));
const [planned, nested, inline] = titles.records;
assert.equal(planned.text, "Planned — not yet launched");
assert.equal(planned.prefix + planned.restore("  لم يتم الإطلاق بعد  ") + planned.suffix, "> **لم يتم الإطلاق بعد**");
assert.equal(nested.prefix + nested.restore(nested.text) + nested.suffix, titles.lines[3]);
assert.equal(inline.text, "**See** the other section.");
assert.deepEqual(extractDocumentRecords("Title\n---\nBody").records, [], "A later separator cannot open frontmatter");
const indented = extractDocumentRecords(" ---\r\ntitle: Example\r\n---\r\n  ```js\r\nHidden\r\n  ```\r\nVisible");
assert.deepEqual(indented.records.map(record => record.text), ["Example", "Visible"]);
for (const text of ["SDK API WebSocket", "`API` and <b>SDK</b>", "Plain text", "<b title='{`$$`}'>SDK</b>",
  '<b data-label="{API}">SDK</b>', 'Visit https://example.com/API or mail sdk@example.com | `SDK`']) {
  const protectedText = protectText(text);
  assert.equal(protectedText.restore(protectedText.text), text);
  assert.equal(protectedText.restore(`${protectedText.text} / ${protectedText.text}`), `${text} / ${text}`);
}
for (const source of ["SDK", "Plain text"]) {
  assert.throws(() => protectText(source).restore("[[[ph999999]]]"), /Unrestored placeholder/);
}
for (const text of ['`$$`', '`$&`', "`$'`", '<b data-value="$`">API</b>', 'https://example.com/$$']) {
  const protectedText = protectText(text);
  assert.equal(protectedText.restore(`before ${protectedText.text} after`), `before ${text} after`);
  assert.equal(protectedText.restore(`${protectedText.text} / ${protectedText.text}`), `${text} / ${text}`);
}
const mixed = extractDocumentRecords([
  "---", "---", "|  Name  | int64 | [Read](/guide) | 中文 |",
  '<Card title="Guide"><b>  More  </b></Card>',
].join("\n"));
assert.deepEqual(mixed.records.map(record => record.text), ["Name", "Read", "Guide", "More"]);
assert.equal(mixed.lines[2], "|  [[[attr000000]]]  | int64 | [[[[attr000001]]]](/guide) | 中文 |");
assert.equal(mixed.lines[3], '<Card title="[[[attr000002]]]"><b>  [[[attr000003]]]  </b></Card>');
const types = extractDocumentRecords([
  "---", "---", "| int | string\\[] | string[] | bool | An int value |",
].join("\n"));
assert.deepEqual(types.records.map(record => record.text), ["An int value"]);
assert.equal(types.lines[2], "| int | string\\[] | string[] | bool | [[[attr000000]]] |");
const widget = extractDocumentRecords([
  "---", "---", "| Field | Type | Default | Notes |", "| --- | --- | --- | --- |",
  "| theme | dark \\| light | dark | Initial theme |",
  "| showTicker | boolean | false | Market ticker |", "",
  "| Event | Trigger |", "| --- | --- |", "| ready | Loaded |",
].join("\n"), "docs/pages/sdk/trading-widget/options-events.mdx");
assert.deepEqual(widget.records.map(record => record.text), [
  "Field", "Type", "Default", "Notes", "Initial theme", "Market ticker", "Event", "Trigger", "Loaded",
]);
assert.ok(widget.lines[4].startsWith("| theme | dark \\| light | dark |"));
const methods = extractDocumentRecords([
  "---", "---", "## destroy()", "## Summary", "", "| Method | Purpose |",
  "| --- | --- |", "| setTheme(theme) | Change the theme |",
].join("\n"), "docs/pages/sdk/trading-widget/instance-methods.mdx");
assert.deepEqual(methods.records.map(record => record.text), ["Summary", "Method", "Purpose", "Change the theme"]);
for (const term of ["partner-token", "agent-sso", "auth_exchange_failed", "token_provider_missing",
  "auth.tokenProvider", "TradingWidget.create()"]) {
  const protectedTerm = protectText(term);
  assert.equal(protectedTerm.text, "[[[ph000000]]]");
  assert.equal(protectedTerm.restore(protectedTerm.text), term);
}
const contact = extractDocumentRecords([
  "---", "---", "[Telegram](https://t.me/example)", "[Contact](mailto:support@example.com)",
  "[Upgrade](https://example.com/sdk#旧-sdk-升级)",
].join("\n"));
assert.deepEqual(contact.records.map(record => record.text), ["[[[ph000000]]]", "Contact", "Upgrade"]);
assert.equal(contact.records[0].restore(contact.records[0].text), "Telegram");
assert.deepEqual(contact.lines.slice(2), [
  "[[[[attr000000]]]](https://t.me/example)", "[[[[attr000001]]]](mailto:support@example.com)",
  "[[[[attr000002]]]](https://example.com/sdk#旧-sdk-升级)",
]);
console.log("Translation prefix checks passed: linked quotes, nested quotes, headings, lists, contacts and fenced code.");
