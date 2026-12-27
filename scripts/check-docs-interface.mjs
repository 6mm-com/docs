import assert from "node:assert/strict";
import { readBrowserScript } from "./test-browser-host.mjs";

const [script, localeRoute, hostState] = await Promise.all([
  readBrowserScript("docs-interface.js"),
  readBrowserScript("asset-source/shared/locale-route.js"),
  readBrowserScript("asset-source/js/host-state.js"),
]);
const callbacks = [];
const tasks = [];
const listeners = {};
const observerCallbacks = [];
let fullWalks = 0;
let labelIndexWrites = 0;
let islandReady = false;
let layoutReady = false;
const layoutIsland = { hasAttribute: () => layoutReady };
const island = { hasAttribute: () => islandReady, parentElement: { closest: () => layoutIsland } };
const hydratedAncestor = (selector) => selector === "astro-island" ? island : null;
const link = { href: "https://github.com/6mm-com/docs/blob/main/fern/docs/pages/prediction/overview.mdx?plain=1" };
const heading = { tagName: "H2", id: "رحلة-المشاركة", dataset: {} };
const marker = { nextElementSibling: heading, getAttribute: () => "the-participation-journey" };
let sectionHref = "#" + encodeURIComponent(heading.id);
const sectionLink = { getAttribute: () => sectionHref, setAttribute: (_, value) => { sectionHref = value; } };
link.closest = heading.closest = sectionLink.closest = hydratedAncestor;
const nodes = [
  { nodeValue: "Search", parentElement: { closest: hydratedAncestor } },
  { nodeValue: "Copy page", parentElement: { closest: hydratedAncestor } },
  { nodeValue: "Search", parentElement: { closest: (selector) => selector === "main article" ? {} : null } },
  { nodeValue: "Copy to clipboard", parentElement: { closest: (selector) => selector === "main article" || selector === "button, .fern-page-actions" ? {} : null } },
  { nodeValue: "编辑此页面", parentElement: { closest: hydratedAncestor } },
];
const attributes = new Map([["aria-label", "Search"]]);
const input = {
  closest: hydratedAncestor,
  getAttribute: (name) => attributes.get(name) ?? null,
  setAttribute: (name, value) => attributes.set(name, value),
};
const uiRoot = { isConnected: true, closest: hydratedAncestor, querySelectorAll: () => [input], getAttribute: () => null };
let disabled = "true";
const window = {
  location: { pathname: "/ar/prediction/overview" },
  __sixmmDocsLocales: [{ code: "" }, { code: "ar" }, { code: "zh-CN" }, { code: "ja" }],
  requestAnimationFrame: (callback) => callbacks.push(callback),
  setTimeout: (callback) => tasks.push(callback),
  addEventListener: (name, callback) => { listeners[name] = callback; },
};
const document = {
  readyState: "complete", documentElement: {},
  getElementById: () => ({ getAttribute: () => disabled }),
  querySelectorAll: (selector) => {
    if (selector.startsWith('#fern-header')) { fullWalks++; return [uiRoot]; }
    if (selector.startsWith('a[data-astro-prefetch')) return [];
    if (selector === "[data-sixmm-canonical-anchor]") return [marker];
    if (selector === 'a[href^="#"]') return [sectionLink];
    return selector.startsWith("a[") ? [link] : [input];
  },
  createTreeWalker() { let index = 0; return { nextNode: () => nodes[index++] ?? null }; },
  addEventListener: (name, callback) => { listeners[name] = callback; },
};
const sandbox = {
  window, document, URL, NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 },
  Map: class extends Map {
    set(key, value) { labelIndexWrites++; return super.set(key, value); }
  },
  MutationObserver: class {
    constructor(callback) { observerCallbacks.push(callback); }
    observe() {} disconnect() {} takeRecords() { return []; }
  },
};
function flushFrames() { while (callbacks.length) callbacks.shift()(); }
function flush() {
  while (callbacks.length || tasks.length) {
    flushFrames();
    while (tasks.length) tasks.shift()();
  }
}
function loadPage(pathname) {
  window.location.pathname = pathname;
  listeners["astro:page-load"]();
  flush();
}
// Count label-index writes only in the interface, not in its host.
const host = { window, locales: window.__sixmmDocsLocales };
localeRoute.runInNewContext(host);
hostState.runInNewContext(host);
script.runInNewContext(sandbox);
flush();
assert.equal(labelIndexWrites, 0, "Do not index all languages on the initial, not-ready pass");
assert.equal(nodes[0].nodeValue, "Search", "Do not mutate text while React hydration is pending");
disabled = "false";
listeners.load();
flush();
assert.equal(nodes[0].nodeValue, "Search", "An incoming locale island must finish mounting before text changes");
assert.equal(attributes.get("aria-label"), "Search");
assert.equal(sectionHref, "#" + encodeURIComponent(heading.id), "TOC server markup must survive pending island hydration");
islandReady = true;
listeners["fern:island-hydrated"]();
flush();
assert.equal(nodes[0].nodeValue, "Search", "A child island cannot alter markup while its parent layout is still hydrating");
layoutReady = true;
listeners["fern:island-hydrated"]();
flushFrames();
assert.equal(nodes[0].nodeValue, "Search", "An outer island effect must not rewrite labels in React's current render/paint turn");
assert.equal(attributes.get("aria-label"), "Search", "Accessibility labels also wait for the post-render task");
flush();
assert.equal(nodes[0].nodeValue, "بحث");
const initialIndexWrites = labelIndexWrites;
assert.ok(initialIndexWrites > 0, "The first eligible pass builds the label index");
assert.equal(nodes[1].nodeValue, "نسخ الصفحة");
assert.equal(nodes[2].nodeValue, "Search", "Article, code and embedded applications must remain unchanged");
assert.equal(nodes[3].nodeValue, "نسخ إلى الحافظة", "Code toolbar controls inside articles must be localized");
assert.equal(attributes.get("aria-label"), "بحث");
assert.equal(heading.dataset.sixmmAnchorTarget, undefined);
assert.equal(sectionHref, "#" + encodeURIComponent(heading.id), "Keep Fern's native TOC markup and click handlers unchanged");
assert.equal(link.href, "https://github.com/6mm-com/docs/blob/main/fern/translations/ar/docs/pages/prediction/overview.mdx?plain=1");
for (const [prefix, expected] of [["zh-CN", "translations/zh-CN/"], ["ja", "translations/ja/"], ["", ""]]) {
  loadPage("/" + (prefix ? prefix + "/" : "") + "prediction/overview");
  assert.equal(link.href, "https://github.com/6mm-com/docs/blob/main/fern/" + expected + "docs/pages/prediction/overview.mdx?plain=1");
}
script.runInNewContext(sandbox);
assert.equal(observerCallbacks.length, 2, 'Keep one scoped UI observer and one portal discovery observer');
loadPage('/zh-CN/sdk/overview');
assert.equal(nodes[0].nodeValue, '搜索', 'Cross-locale navigation updates previously localized labels');
assert.equal(nodes[2].nodeValue, 'Search', 'Article text is never translated by the UI bridge');
loadPage('/sdk/overview');
assert.equal(nodes[0].nodeValue, 'Search', 'Returning to English must restore labels');
for (const label of ['编辑此页面', '在仪表板中编辑']) {
  nodes[4].nodeValue = label;
  loadPage('/sdk/overview');
  assert.equal(nodes[4].nodeValue, 'Edit this page', 'Both edit label variants remain localized after hydration');
}
nodes.push({ nodeValue: 'Light', parentElement: { closest: hydratedAncestor } });
window.__sixmmDocsLocales.push({ code: 'de' }, { code: 'id' }, { code: 'uk' }, { code: 'vi' });
loadPage('/de/sdk/overview');
assert.equal(nodes.at(-1).nodeValue, 'Hell', 'Hydrated theme controls use the selected locale');
loadPage('/sdk/overview');
assert.equal(nodes.at(-1).nodeValue, 'Light', 'Returning to English restores hydrated theme labels');
for (const [lang, expected] of [['id', 'Asisten'], ['uk', 'Помічник'], ['vi', 'Trợ lý']]) {
  nodes[1].nodeValue = 'Assistant';
  loadPage('/' + lang + '/sdk/overview');
  assert.equal(nodes[1].nodeValue, expected);
}
const previousWalks = fullWalks;
nodes[0].nodeValue = 'Search';
let rootLookups = 0;
const control = {
  nodeType: 1,
  closest(selector) {
    if (!selector.includes('#fern-header')) return null;
    rootLookups++;
    return uiRoot;
  },
};
const mutations = [{ target: control }, { target: { nodeType: 3, parentElement: control } }];
observerCallbacks[0](mutations);
flush();
assert.equal(rootLookups, 1, 'Adjacent attribute and text changes share the same root lookup');
assert.equal(fullWalks, previousWalks, 'A changed control must not trigger another whole-document lookup');
assert.equal(nodes[0].nodeValue, 'Tìm kiếm');
const excludedElement = { nodeType: 1, closest: selector => selector.startsWith('pre,') ? {} : uiRoot };
observerCallbacks[0]([
  { target: excludedElement },
  { target: { nodeType: 3, parentElement: excludedElement } },
]);
assert.equal(callbacks.length, 0, 'Changes within excluded content must not schedule a UI translation pass');
const leaf = {
  nodeType: 1, firstElementChild: null, matches: () => false,
  querySelector: () => assert.fail('Leaf nodes cannot contain controls'),
};
observerCallbacks[1]([{ addedNodes: [leaf, { nodeType: 3 }] }, { addedNodes: [] }]);
assert.equal(callbacks.length, 0);
const branch = { ...leaf, firstElementChild: uiRoot, querySelector: () => uiRoot };
observerCallbacks[1]([{ addedNodes: [leaf, branch] }]);
assert.equal(callbacks.length, 1, 'Nested controls must schedule a full pass');
flush();
const beforeLocaleWalks = fullWalks;
window.location.pathname = '/zh-CN/sdk/overview';
listeners['astro:page-load']();
observerCallbacks[0](mutations);
observerCallbacks[1]([{ addedNodes: [{ ...leaf, matches: () => assert.fail('Full sync already covers new controls') }] }]);
assert.equal(rootLookups, 1, 'A queued full sync already covers the changed control');
flush();
assert.ok(fullWalks > beforeLocaleWalks, 'A control mutation cannot downgrade a pending full locale update');
assert.equal(nodes[0].nodeValue, '搜索');
let unrelatedOwnershipChecks = 0;
nodes.push({
  nodeValue: 'Untranslated navigation heading',
  parentElement: {
    closest(selector) {
      if (selector === 'astro-island') unrelatedOwnershipChecks++;
      return hydratedAncestor(selector);
    },
  },
});
listeners['astro:page-load']();
flush();
assert.equal(nodes.at(-1).nodeValue, 'Untranslated navigation heading');
assert.equal(unrelatedOwnershipChecks, 0, 'Unchanged labels must not visit React ownership');
assert.equal(labelIndexWrites, initialIndexWrites, "Navigation and late controls reuse one label index");
console.log(`Docs interface regression checks passed: hydration, scoped synchronization and label index reuse (0 startup writes; ${initialIndexWrites} deferred writes).`);
