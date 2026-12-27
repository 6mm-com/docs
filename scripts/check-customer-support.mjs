import assert from 'node:assert/strict';
import { projectRoot, fernRoot, readDocsConfig, readPageText } from './documentation-config.mjs';
import path from 'node:path';
import { assertSourcePagesListed } from './documentation-pages.mjs';

// Multiple checks share each guide's text until its locale is complete.
const contents = new Map();
const read = relative => {
 let pending = contents.get(relative);
 if (!pending) {
  pending = readPageText(path.join(projectRoot, relative));
  contents.set(relative, pending);
 }
 return pending;
};
const config = await readDocsConfig();
const nav=config.navigation.find(item=>item.tab==='customerSupport');
assert(nav, 'AI Support must have a top-level navigation entry');
const pages=nav.layout.flatMap(group=>group.contents.map(page=>page.path));
const supportDirectory = 'docs/pages/customer-support';
assert(pages.length && pages.every(page => page?.startsWith(supportDirectory + '/')), 'AI Support navigation must point to tenant guide pages');
assert.equal(new Set(pages).size, pages.length, 'Duplicate tenant guide page in AI Support navigation');
await assertSourcePagesListed(fernRoot, pages, supportDirectory);
// Protocol examples are read-only and normally identical across all locales.
const parsedExamples = new Map();
const examples=content=>Array.from(content.matchAll(/```json\n([\s\S]*?)```/g), match => {
 const text = match[1];
 if (!parsedExamples.has(text)) parsedExamples.set(text, JSON.parse(text));
 return parsedExamples.get(text);
});
const expected = examples(await read(`fern/${supportDirectory}/mcp-calls.mdx`));
assert.deepEqual(expected.map(message => message.params.name), [
 'mcp_workspaces', 'mcp_discover', 'mcp_read', 'mcp_write', 'mcp_write', 'mcp_write', 'mcp_operation',
]);
const [directory, discover, readCall, create, preview, update, status] = expected.map(message => message.params.arguments);
assert.deepEqual(directory, {});
assert(Number.isSafeInteger(discover.workspaceId) && discover.workspaceId > 0);
for (const message of expected.slice(1)) assert.equal(message.params.arguments.workspaceId, discover.workspaceId);
assert.deepEqual(discover.names, [readCall.tool, create.tool, update.tool]);
assert.equal(readCall.tool, 'knowledge_get_categories');
assert.equal(create.tool, 'knowledge_create_article');
assert.equal(create.arguments.body.status, 'draft');
assert(Number.isInteger(create.arguments.body.categoryId));
assert.equal(update.tool, 'knowledge_update_article');
assert.equal(preview.tool, update.tool);
assert.equal(preview.preview, true);
const { expectedVersion, ...submitted } = update.arguments;
assert(expectedVersion);
assert.deepEqual(preview.arguments, submitted);
assert(status.operationId);
for (const message of expected) {
 assert.equal(message.jsonrpc, '2.0');
 assert.equal(message.method, 'tools/call');
}
const countMatches = (body, pattern) => body.match(pattern)?.length ?? 0;
const headingCount = body => countMatches(body, /^## /gm);
const sourceHeadingCounts = new Map();
const entryPages = ['docs/pages/home.mdx', 'docs/pages/solutions/overview.mdx'];
const workflowGuides = ['workbench', 'tickets', 'history', 'team', 'settings', 'analytics', 'billing', 'logs'];
const supportLinks = [
 ['https://admin.chatvow.com/admin/', 'fa-globe', /\S/],
 ['https://admin.chatvow.com/downloads/ChatVow.dmg', 'fa-apple', /Mac/],
 ['https://admin.chatvow.com/downloads/ChatVow.exe', 'fa-windows', /Windows/],
];
const localeFiles = [...pages, ...entryPages];
for(const locale of config.translations){
 const base=locale.default?'fern':`fern/translations/${locale.lang}`;
 const prefix=locale.default?'':`/${locale.lang}`;
 const readPage = file => read(`${base}/${file}`);
 const readGuide = slug => readPage(`${supportDirectory}/${slug}.mdx`);
 // Read guides and entry pages together, then validate in the original order.
 // Settle failures here so a later missing file cannot mask an earlier assertion.
 await Promise.allSettled(localeFiles.map(readPage));
 for(const file of pages) {
  const body = await readPage(file);
  assert(body.length>200,`${locale.lang}: missing tenant guide content`);
  assert(!/^#{1,6}[ \t]*$/m.test(body),`${locale.lang}: empty heading in ${file}`);
  const count = headingCount(body);
  if (!sourceHeadingCounts.has(file)) {
   sourceHeadingCounts.set(file, locale.default ? count : headingCount(await read(`fern/${file}`)));
  }
  assert.equal(count, sourceHeadingCounts.get(file), `${locale.lang}: missing heading in ${file}`);
 }
 for (const slug of workflowGuides) {
  const guide = await readGuide(slug);
  assert(guide.includes('className="sixmm-support-flow"'),`${locale.lang}/${slug}: missing workflow diagram`);
  // Translations preserve the two question slots in line order. Their
  // native IDs are localized, so language navigation uses the shared group.
  const questions = guide.match(/data-sixmm-canonical-anchor="common-questions"[^>]*><\/span>\s*## [^\n]+\s*<AccordionGroup>([\s\S]*?)<\/AccordionGroup>/);
  assert(questions, `${locale.lang}/${slug}: missing shared question group`);
  const items = [...questions[1].matchAll(/<Accordion title="([^"]+)"(?: id="([^"\s]+)")?>/g)];
  const titles = items.map(match => match[1]);
  if (locale.lang === 'zh-TW' && slug === 'tickets') {
   // These two published bookmarks predate the corrected question titles.
   assert.deepEqual(items.map(match => match[2]), ['解決票證是否會自動通知訪客', '為什麼我找不到票'],
    'zh-TW/tickets: published question bookmarks must stay in order');
  }
  assert.equal(new Set(titles).size, 2, `${locale.lang}/${slug}: expected two distinct questions`);
  assert.equal(countMatches(guide, /<Accordion\b/g), 2, `${locale.lang}/${slug}: unexpected question count`);
  assert(!/<Card\b[^>]*>\s*<\/Card>/.test(guide), `${locale.lang}/${slug}: empty related guide card`);
  assert.equal(countMatches(guide, /<Card title="[^"]+" href="/g), 2, `${locale.lang}/${slug}: missing related guide card`);
 }
 const calls = await readGuide('mcp-calls');
 assert.deepEqual(examples(calls),expected,`${locale.lang}: protocol examples changed`);
 const overview = await readGuide('overview');
 // A list of URLs alone cannot detect swapped Mac and Windows downloads.
 const buttons = [...overview.matchAll(/<Button\b([^>]*)>([^<]+)<\/Button>/g)];
 for (const [url, icon, label] of supportLinks) {
  const matches = buttons.filter(([, props]) => props.match(/\shref="([^"]+)"/)?.[1] === url);
  const context = locale.lang + ': support button for ' + url;
  assert.equal(matches.length, 1, context);
  const [, props, text] = matches[0];
  assert(props.match(/\sicon="([^"]+)"/)?.[1].split(/\s+/).includes(icon), context);
  assert.match(text, label, context);
 }
 const integration = await readGuide('integration');
 const snippets = Array.from(integration.matchAll(/```html\n([\s\S]*?)```/g), match => match[1]);
 assert.equal(snippets.length, 2, `${locale.lang}: expected a floating button and a custom trigger example`);
 for (const snippet of snippets) {
  assert(snippet.includes('src="https://widget.chatvow.com/widget/widget.js"'));
  assert(snippet.includes('data-app-key="YOUR_TENANT_APP_KEY"'));
 }
 const connect = await readGuide('mcp-connect');
 assert(connect.includes('https://admin.chatvow.com/api/v1/mcp?profile=workflow'),`${locale.lang}: wrong MCP endpoint`);
 for (const file of entryPages) {
  const entry = await readPage(file);
  assert(entry.includes(`href="${prefix}/customer-support/overview"`),`${locale.lang}: missing product entry`);
  assert(entry.includes(`href="${prefix}/customer-support/mcp-connect"`),`${locale.lang}: missing MCP entry`);
 }
 // Only the source counts and parsed examples are needed by later locales.
 contents.clear();
}
console.log(`Customer support docs verified: ${pages.length} pages, ${config.translations.length} locales, tenant entry points and valid MCP examples.`);
