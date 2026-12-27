import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { minify_sync } from "terser";
import { browserLocales } from "./locale-config.mjs";
import { fernPath, readDocsConfig, robotsPath, translationPath } from "./documentation-config.mjs";
import { documentationIndex } from "./documentation-index.mjs";
import { orderedBatches } from "./ordered-batches.mjs";
import { readOptionalText } from "./read-optional-text.mjs";
import { writeGeneratedFile } from "./write-generated-file.mjs";

const option = process.argv.slice(2);
if (option.length > 1 || (option.length && option[0] !== "--check")) {
  throw new Error("Usage: node scripts/build-frontend-assets.mjs [--check]");
}

const fern = new URL("../fern/", import.meta.url);
const sourceRoot = new URL("asset-source/", fern);
const cssFiles = (await readdir(new URL("css/", sourceRoot))).filter(name => name.endsWith(".css")).sort();
if (!cssFiles.length || cssFiles.some((name, index) =>
  !/^\d{2}-[a-z-]+\.css$/.test(name) || (index > 0 && name.slice(0, 2) === cssFiles[index - 1].slice(0, 2)))) {
  throw new Error("CSS sources must have unique two-digit cascade prefixes (for example, 01-theme.css)");
}

// Keep generated assets stable even on checkouts using CRLF.
function normalizeLines(text) {
  return text?.replace(/\r\n/g, "\n");
}

const sources = {
  css: cssFiles,
  shared: ["locale-route.js"],
  js: ["host-state.js", "host-navigation.js", "sidebar-prefetch.js", "code-toolbar.js", "labels.json", "language-menu.js"],
  support: ["labels.json", "01-state.js", "02-status-and-accessibility.js", "03-navigation-persistence.js",
    "04-language-and-theme.js", "05-sdk-loader.js"],
  interface: ["labels.json", "sync.js"],
  seo: ["structured-data.js"],
  standalone: ["card-effects.js", "locale-direction.js", "safari-hydration.js"],
};

const labelBundles = {
  js: labels => bundleDictionaries("interfaceLabels", labels),
  support: labels => bundleDictionaries("supportLabels", labels),
  interface: ({ dictionaries, aliases }) => [
    bundleDictionaries("interfaceDictionaries", dictionaries),
    `var interfaceAliases = ${JSON.stringify(aliases)};`,
  ].join("\n"),
};

// Limit concurrent file reads while preserving source order within each asset.
const files = Object.entries(sources).flatMap(([folder, names]) =>
  names.map(name => ({ folder, name, url: new URL(`${folder}/${name}`, sourceRoot) })));
const parts = {};
let hostState;
for await (const [{ folder, name }, text] of orderedBatches(files, file => readFile(file.url, "utf8"))) {
  const source = normalizeLines(text);
  let part = name === "labels.json" ? labelBundles[folder](JSON.parse(source)) : source.trimEnd();
  if (folder === "js" && name === "host-state.js") {
    hostState = [
      "var locales = window.__sixmmDocsLocales || [",
      ...browserLocales.map(locale => `  ${JSON.stringify(locale)},`),
      "];",
      ...parts.shared,
      part,
      "window.__sixmmDocsLocales = locales;",
      'window.dispatchEvent(new Event("sixmm:host-ready"));',
    ].join("\n");
    part = hostState;
  }
  (parts[folder] ??= []).push(part);
}

// A failed language-menu download must not disable support or the interface.
// The fallback reuses the same helpers and mappings without another request.
// Fern loads this local script after locale-direction.js, before the SDK.
// Reuse its guarded initializer if the independent request failed.
const direction = parts.standalone[sources.standalone.indexOf("locale-direction.js")];
parts.support.unshift([
  "if (!window.__sixmmDocsHost || !window.__sixmmDocsLocales) {",
  "  (function () {",
  hostState.replace(/^(?!$)/gm, "    "),
  "  })();",
  "}",
].join("\n"), direction);

// Keep named stack frames and all property names. Only compact syntax and
// local bindings, without rewriting control flow or folding expressions.
function browserScript(name, source, origin) {
  const result = minify_sync({ [name]: source }, {
    compress: false,
    mangle: true,
    keep_fnames: true,
    safari10: true,
    format: {
      max_line_len: 1024,
      preamble: `/* Generated from fern/asset-source/${origin} by npm run assets:build. */`,
    },
  });
  const content = result.code + "\n";
  new Script(content, { filename: `fern/${name}` });
  return [name, content];
}

function bundle(name, guard, sourceFolder) {
  return browserScript(name, [
    "(function () {",
    `if (window.${guard}) return;`,
    `window.${guard} = true;`,
    ...parts[sourceFolder],
    "})();",
  ].join("\n\n"), sourceFolder);
}

// Reuse identical ordered key lists. Keeping each locale's insertion order
// matters when the reverse lookup encounters the same label more than once.
function bundleDictionaries(variable, dictionaries) {
  const factories = new Map();
  const entries = Object.entries(dictionaries).map(([locale, labels]) => {
    const keys = Object.keys(labels);
    const signature = JSON.stringify(keys);
    if (!factories.has(signature)) {
      const name = `labels${factories.size}`;
      const fields = keys.map((key, i) => `${JSON.stringify(key)}:v[${i}]`);
      factories.set(signature, { name, code: `function ${name}(v) { return {${fields.join(",")}}; }` });
    }
    return `  ${JSON.stringify(locale)}: ${factories.get(signature).name}(${JSON.stringify(Object.values(labels))}),`;
  });
  return [
    ...Array.from(factories.values(), factory => factory.code),
    `var ${variable} = {`, ...entries, "};",
  ].join("\n");
}

// Use the same tab names as the navigation, including when a locale changes
// its terminology. Missing translations must not silently become empty crumbs.
const config = await readDocsConfig();
robotsPath(config);
if (typeof config.css !== "string" || fernPath(config.css) !== fernPath("styles.css")) {
  throw new Error("Configure css in fern/docs.yml to load the generated styles.css");
}
const localizedTabs = {};
for await (const [{ lang }, overlay] of orderedBatches(config.translations, locale =>
  locale.default ? config : readDocsConfig(translationPath(locale.lang)))) {
  localizedTabs[lang] = Object.fromEntries(Object.keys(config.tabs).map(key => {
    const label = overlay.tabs?.[key]?.["display-name"];
    if (typeof label !== "string" || !label.trim()) throw new Error(`Missing tab name: ${lang}/${key}`);
    return [key, label];
  }));
}
parts.seo.unshift(...parts.shared, bundleDictionaries("breadcrumbLabelsByLocale", localizedTabs));

const assets = [
  ["llms.txt", await documentationIndex(config, page => readFile(fernPath(page), "utf8"))],
  ["styles.css", parts.css.join("\n\n") + "\n"],
  bundle("seo-structured-data.js", "__sixmmSeoStructuredData", "seo"),
  bundle("language-modal.js", "__sixmmLanguageModalInitialized", "js"),
  bundle("support-widget.js", "__sixmmSupportWidgetLoader", "support"),
  bundle("docs-interface.js", "__sixmmDocsInterface", "interface"),
  ...sources.standalone.map((name, i) => browserScript(name, parts.standalone[i], `standalone/${name}`)),
];

const readExisting = ([name]) => readOptionalText(new URL(name, fern));
const stale = [];
for await (const [[name, content], previous] of orderedBatches(assets, readExisting)) {
  if (normalizeLines(previous) === content) continue;
  if (option.length) stale.push(`fern/${name}`);
  else await writeGeneratedFile(fileURLToPath(new URL(name, fern)), content);
}

if (stale.length) {
  console.error(`Regenerate stale assets with npm run assets:build: ${stale.join(", ")}`);
  process.exitCode = 1;
} else {
  const jsCount = files.filter(file => file.url.pathname.endsWith(".js")).length;
  console.log(`Docs assets ${option.length ? "verified" : "built"}: ${cssFiles.length} CSS sections, ${jsCount} JS sources, ${assets.length} assets including llms.txt.`);
}
