import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import { fernPath } from "./documentation-config.mjs";

// Compile once per check. Each run still receives its own browser fixture.
export async function readBrowserScript(file) {
  const source = await readFile(fernPath(file), "utf8");
  return new Script(source, { filename: `fern/${file}` });
}

export function inspectLanguageHost(source, location) {
  const script = new Script(source, { filename: "fern/language-modal.js" });
  const window = { location, addEventListener() {}, dispatchEvent() {}, requestAnimationFrame() {} };
  script.runInNewContext({
    window, Event,
    document: {
      readyState: "loading",
      addEventListener() {},
      documentElement: { dataset: {} },
    },
    MutationObserver: class { observe() {} },
    URL,
  });
  return { script, window };
}

// Start the direction script before its dependency, as can happen on a slow
// connection. Exercise the same root again on subsequent route changes.
export function inspectLocaleDirection(source, host) {
  const listeners = new Map();
  function addEventListener(type, listener) { listeners.set(type, listener); }
  const root = {};
  const window = { location: { pathname: "/" }, addEventListener };
  new Script(source, { filename: "fern/locale-direction.js" }).runInNewContext({
    window, document: { documentElement: root, addEventListener },
  });
  window.__sixmmDocsHost = host.__sixmmDocsHost;
  window.__sixmmDocsLocales = host.__sixmmDocsLocales;
  listeners.get("sixmm:host-ready")();
  return pathname => {
    window.location.pathname = pathname;
    listeners.get("astro:page-load")();
    return root;
  };
}

// Exercise the generated script on every real route without a browser or a
// second copy of its routing logic. Playwright covers actual head mutations.
export function inspectStructuredData(source) {
  const tags = new Map();
  const location = { pathname: "/" };
  let navigate;
  const document = {
    title: "Page title | 6MM Docs",
    documentElement: {},
    addEventListener(type, listener) { if (type === "astro:page-load") navigate = listener; },
    createElement() { return { dataset: {}, remove() { tags.delete(this.dataset.sixmmSchema); } }; },
    head: {
      querySelector(selector) { return tags.get(selector.match(/data-sixmm-schema="([^"]+)"/)?.[1]); },
      querySelectorAll() { return []; },
      appendChild(node) { tags.set(node.dataset.sixmmSchema, node); },
    },
  };
  new Script(source, { filename: "fern/seo-structured-data.js" }).runInNewContext({
    window: { location, addEventListener() {}, requestAnimationFrame(callback) { callback(); } },
    document, MutationObserver: class { observe() {} disconnect() {} },
  });
  return pathname => {
    location.pathname = pathname;
    navigate();
    return Object.fromEntries(Array.from(tags, ([key, node]) => [key, JSON.parse(node.textContent)]));
  };
}
