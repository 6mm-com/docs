import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { browserLocales } from "./locale-config.mjs";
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
  js: ["host-state.js", "host-navigation.js", "sidebar-prefetch.js", "labels.json", "language-menu.js"],
  support: ["labels.json", "01-state.js", "02-status-and-accessibility.js", "03-navigation-persistence.js",
    "04-language-and-theme.js", "05-sdk-loader.js"],
  interface: ["labels.json", "sync.js"],
};

const labelBundles = {
  js: labels => [
    `var locales = [\n${browserLocales.map(locale => `  ${JSON.stringify(locale)},`).join("\n")}\n];`,
    bundleDictionaries("interfaceLabels", labels),
  ].join("\n\n"),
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
for await (const [{ folder, name }, text] of orderedBatches(files, file => readFile(file.url, "utf8"))) {
  const source = normalizeLines(text);
  const part = name === "labels.json" ? labelBundles[folder](JSON.parse(source)) : source.trimEnd();
  (parts[folder] ??= []).push(part);
}

function bundle(name, guard, sourceFolder) {
  const content = [
    `/* Generated from fern/asset-source/${sourceFolder} by npm run assets:build. */`,
    "(function () {",
    `  if (window.${guard}) return;`,
    `  window.${guard} = true;`,
    "",
    parts[sourceFolder].map(part => part.replace(/^(?!$)/gm, "  ")).join("\n\n"),
    "})();",
    "",
  ].join("\n");
  new Script(content, { filename: `fern/${name}` });
  return [name, content];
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

const assets = [
  ["styles.css", parts.css.join("\n\n") + "\n"],
  bundle("language-modal.js", "__sixmmLanguageModalInitialized", "js"),
  bundle("support-widget.js", "__sixmmSupportWidgetLoader", "support"),
  bundle("docs-interface.js", "__sixmmDocsInterface", "interface"),
];

const readExisting = ([name]) => readOptionalText(new URL(name, fern));
const stale = [];
for await (const [[name, content], previous] of orderedBatches(assets, readExisting)) {
  if (normalizeLines(previous) === content) continue;
  if (option.length) stale.push(`fern/${name}`);
  else await writeGeneratedFile(fileURLToPath(new URL(name, fern)), content);
}

if (stale.length) {
  console.error(`Regenerate stale front-end assets with npm run assets:build: ${stale.join(", ")}`);
  process.exitCode = 1;
} else {
  const jsCount = files.filter(file => file.url.pathname.endsWith(".js")).length;
  console.log(`Front-end assets ${option.length ? "verified" : "built"}: ${cssFiles.length} CSS sections, ${jsCount} JS sources, ${assets.length} assets.`);
}
