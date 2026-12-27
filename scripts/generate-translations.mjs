import { fernRoot, manifestPath, translationPath, readDocsConfig, readPageTextSync } from "./documentation-config.mjs";
import { readFileSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import {
  locales,
  generatedLocaleSpecs as localeSpecs,
  generatorVersion,
  createNavigationHasher,
  translationPageHash,
  generatedLocaleCodes,
  parseLocaleSelection,
} from "./locale-config.mjs";
import { polishMachineTranslation } from "./polish-core-translations.mjs";
import { retainLegacyAliases } from "./heading-anchors.mjs";
import { protectText, extractDocumentRecords } from "./translation-text.mjs";
import { readOptionalText } from "./read-optional-text.mjs";
import { writeGeneratedFile } from "./write-generated-file.mjs";
import { activeDocumentationPages, assertSourcePagesListed, navigationOverlayError } from "./documentation-pages.mjs";

const args = new Set(process.argv.slice(2));
const supportedFlags = new Set(["--force", "--labels-only", "--refresh-manifest", "--refresh-navigation"]);
const unknownArguments = [...args].filter(
  (argument) => !supportedFlags.has(argument) && !argument.startsWith("--locales="),
);
if (unknownArguments.length) {
  throw new Error(`Unknown argument(s): ${unknownArguments.join(", ")}. Supported options: --force, --labels-only, --refresh-manifest, --refresh-navigation, --locales=ja,fr`);
}
const force = args.has("--force");
const refreshNavigation = args.has("--refresh-navigation");
const labelsOnly = args.has("--labels-only");
const refreshManifestOnly = args.has("--refresh-manifest");
const requestedLocales = parseLocaleSelection(args, { generatedOnly: true });
const selectedLocales = requestedLocales
  ? localeSpecs.filter(locale => requestedLocales.has(locale.code))
  : localeSpecs;

if (refreshNavigation && (force || labelsOnly || refreshManifestOnly)) {
  throw new Error("--refresh-navigation cannot be combined with generation or page refresh flags");
}
if (refreshManifestOnly && (force || labelsOnly)) {
  throw new Error("--refresh-manifest cannot be combined with --force or --labels-only");
}

// Every locale in this run uses the same source text; no cache survives the run.
const sourceDocuments = new Map();
function readSource(relativePagePath) {
  const cached = sourceDocuments.get(relativePagePath);
  if (cached !== undefined) return cached;
  const source = readPageTextSync(path.join(fernRoot, relativePagePath));
  if (!source.trim()) throw new Error(`Empty translation source: ${relativePagePath}`);
  sourceDocuments.set(relativePagePath, source);
  return source;
}

function yamlQuote(value) {
  return JSON.stringify(String(value));
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const configuredLocalePrefixes = new Set(locales.filter(locale => !locale.default).map(locale => locale.code));
function localizedPath(value, locale) {
  // All three link patterns capture paths beginning with a single slash.
  const slash = value.indexOf("/", 1);
  const prefix = value.slice(1, slash < 0 ? undefined : slash);
  if (
    configuredLocalePrefixes.has(prefix) ||
    value.startsWith("/docs/") ||
    value.startsWith("/assets/") ||
    value.startsWith("/_next/")
  ) {
    return value;
  }
  return `/${locale}${value}`;
}

function localizeInternalLinks(content, locale) {
  const rewrite = (_, prefix, url, suffix) => `${prefix}${localizedPath(url, locale)}${suffix}`;
  content = content.replace(/(\b(?:href|src)=["'])(\/(?!\/)[^"']*)(["'])/g, rewrite);
  if (content.includes("](/")) content = content.replace(/(\]\()(\/(?!\/)[^)\s]*)(\))/g, rewrite);
  if (content.includes("https://docs.6mm.com/")) {
    content = content.replace(/https:\/\/docs\.6mm\.com(\/(?!\/)[^\s)"']*)/g,
      (_, url) => `https://docs.6mm.com${localizedPath(url, locale)}`);
  }
  return content;
}

function canonicalForLocale(content, locale) {
  const slugMatch = content.match(/^slug:\s*["']?([^"'\n]+)["']?\s*$/m);
  if (!slugMatch) {
    throw new Error("Page is missing a slug in frontmatter");
  }
  const normalizedSlug = slugMatch[1].replace(/^\/+|\/+$/g, "");
  const canonical = `https://docs.6mm.com/${locale}${normalizedSlug ? `/${normalizedSlug}` : ""}`;
  if (/^canonical-url:/m.test(content)) {
    return content.replace(/^canonical-url:.*$/m, `canonical-url: ${canonical}`);
  }
  return content.replace(
    /^slug:.*$/m,
    (line) => `${line}\ncanonical-url: ${canonical}`,
  );
}

let edgeToken;
let lastTranslationRequestAt = 0;

async function fetchTranslation(url, options, context = "Translation service") {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
  if (response.ok) return response;
  const error = new Error(`${context} returned HTTP ${response.status}`);
  error.status = response.status;
  throw error;
}

function validTranslation(input, output) {
  return typeof output === "string" && (!input.trim() || Boolean(output.trim()));
}

// The order may change in translation, but repeated placeholders must survive.
function placeholderSignature(text) {
  if (!text.includes("[[[ph")) return "";
  return text.match(/\[\[\[ph\d+\]\]\]/g)?.sort().join("|") ?? "";
}

// A provider can preserve every placeholder but discard the surrounding sentence.
// A single connector such as "or" can legitimately become punctuation.
function droppedProse(input, output) {
  if (!input.includes("[[[ph")) return false;
  const prose = text => text.replace(/\[\[\[ph\d+\]\]\]/g, " ");
  return !/\p{L}/u.test(prose(output)) && /[a-z]+[^a-z]+[a-z]+/i.test(prose(input));
}

async function getEdgeToken() {
  if (edgeToken) return edgeToken;
  const response = await fetchTranslation("https://edge.microsoft.com/translate/auth", {}, "Translation authorization");
  edgeToken = await response.text();
  return edgeToken;
}

// Source batches are immutable; locale and authorization live outside the body.
const edgeBodiesByTexts = new WeakMap();
function edgeRequestBody(texts) {
  let body = edgeBodiesByTexts.get(texts);
  if (body === undefined) {
    body = JSON.stringify(
      texts.map((text) => ({
        Text: text.includes("[[[ph")
          ? text.replace(/\[\[\[(ph\d+)\]\]\]/g, '<span class="notranslate">$1</span>')
          : text,
      })),
    );
    edgeBodiesByTexts.set(texts, body);
  }
  return body;
}

async function requestEdgeTranslations(texts, sourceLanguage, targetLanguage, attempt = 1) {
  const url = new URL("https://api-edge.cognitive.microsofttranslator.com/translate");
  url.search = new URLSearchParams({
    "api-version": "3.0",
    from: sourceLanguage,
    to: targetLanguage,
    textType: "html",
  });
  try {
    const token = await getEdgeToken();
    const waitForInterval = Math.max(0, 350 - (Date.now() - lastTranslationRequestAt));
    if (waitForInterval > 0) await sleep(waitForInterval);
    lastTranslationRequestAt = Date.now();
    const response = await fetchTranslation(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json;charset=UTF-8",
        "user-agent": "6MM-Docs-Localization/1.0",
      },
      body: edgeRequestBody(texts),
    });
    const data = await response.json();
    if (!Array.isArray(data) || data.length !== texts.length) {
      throw new Error(
        `Translation response mismatch: expected ${texts.length}, got ${data?.length ?? 0}`,
      );
    }
    return data.map((item, index) => {
      const translated = item?.translations?.[0]?.text;
      if (!validTranslation(texts[index], translated)) {
        throw new Error("Translation response contains missing, invalid or empty text");
      }
      const normalized = translated.includes("<span class=")
        ? translated.replace(/<span class=["']notranslate["']>(ph\d+)<\/span>/g, "[[[$1]]]")
        : translated;
      if (placeholderSignature(texts[index]) !== placeholderSignature(normalized) || droppedProse(texts[index], normalized)) {
        throw new Error("Translation service dropped prose or changed a placeholder");
      }
      return normalized;
    });
  } catch (error) {
    const maximumAttempts = error.status === 429 ? 20 : 8;
    if (attempt >= maximumAttempts ||
        (error.status && ![401, 408, 429, 500, 502, 503, 504].includes(error.status))) throw error;
    // Refresh inside the next attempt so authorization shares the retry budget.
    if (error.status === 401) edgeToken = undefined;
    const delay =
      error.status === 429
        ? Math.min(120_000, 15_000 * attempt)
        : Math.min(30_000, 500 * 2 ** (attempt - 1));
    if (error.status === 429) {
      console.warn(`Translation service throttled; retrying in ${Math.round(delay / 1000)}s.`);
    }
    await sleep(delay);
    return requestEdgeTranslations(texts, sourceLanguage, targetLanguage, attempt + 1);
  }
}

// Public Google dictionary translation endpoint; keep Edge available for existing environments.
// This is a machine-translation aid, not a guarantee of editorial review.
const translationProvider = process.env.DOCS_TRANSLATION_PROVIDER ?? "google";
if (!["google", "edge"].includes(translationProvider)) throw new Error("Unknown translation provider");
const googleTargetLanguages = { "es-MX": "es", "es-ES": "es", "pt-BR": "pt", "pt-PT": "pt-PT" };

async function repairMissingPlaceholders(text, sourceLanguage, targetLanguage) {
  // The captured tokens occupy odd positions. Translate only nonempty prose
  // and replace it in place to keep the surrounding whitespace intact.
  const parts = text.split(/(\[\[\[ph\d+\]\]\])/g);
  const prose = [];
  const positions = [];
  for (let i = 0; i < parts.length; i += 2) {
    const value = parts[i].trim();
    if (!value) continue;
    prose.push(value);
    positions.push(i);
  }
  if (!prose.length) return text;
  const output = await requestTranslations(prose, sourceLanguage, targetLanguage);
  positions.forEach((position, i) => {
    parts[position] = parts[position].replace(prose[i], () => output[i].trim());
  });
  return parts.join("");
}

async function requestTranslations(texts, sourceLanguage, targetLanguage, attempt = 1) {
  if (translationProvider === "edge") return requestEdgeTranslations(texts, sourceLanguage, targetLanguage, attempt);
  const url = new URL("https://clients5.google.com/translate_a/t");
  const target = googleTargetLanguages[targetLanguage] ?? targetLanguage;
  const params = new URLSearchParams({ client: "dict-chrome-ex", sl: sourceLanguage, tl: target });
  for (const text of texts) params.append("q", text);
  url.search = params;
  try {
    await sleep(Math.max(0, 650 - (Date.now() - lastTranslationRequestAt)));
    lastTranslationRequestAt = Date.now();
    const response = await fetchTranslation(url);
    const output = await response.json();
    if (!Array.isArray(output) || output.length !== texts.length ||
        output.some((text, index) => !validTranslation(texts[index], text))) {
      throw new Error("Translation response shape mismatch");
    }
    const translated = [];
    // Keep repair requests sequential so they respect the shared request interval.
    for (const [index, text] of output.entries()) {
      const normalized = text.includes("[")
        ? text.replace(/(?:\[\s*)+p\s*h\s*((?:\d\s*)+)(?:\s*\])+/gi, (_, digits) => `[[[ph${digits.replace(/\s/g, "")}]]]`)
        : text;
      const expected = placeholderSignature(texts[index]);
      if (expected !== placeholderSignature(normalized) || droppedProse(texts[index], normalized)) {
        // Splitting plain text would recurse with the same input forever.
        // Let the existing retry budget handle a fabricated placeholder.
        if (!expected) throw new Error("Translation service introduced an unexpected placeholder");
        translated.push(await repairMissingPlaceholders(texts[index], sourceLanguage, targetLanguage));
      } else {
        translated.push(normalized);
      }
    }
    return translated;
  } catch (error) {
    if (attempt >= 4 || (error.status && ![429, 500, 502, 503, 504].includes(error.status))) throw error;
    await sleep(error.status === 429 ? 30_000 : 2_000 * attempt);
    return requestTranslations(texts, sourceLanguage, targetLanguage, attempt + 1);
  }
}

function createBatches(records, maximumCharacters = 1_800, maximumItems = 30) {
  const batches = [];
  let current;
  let currentLength = 0;
  // Records stay contiguous, so one starting index identifies the whole batch.
  records.forEach(({ text }, index) => {
    const size = text.length + 1;
    if (!current || currentLength + size > maximumCharacters || current.texts.length >= maximumItems) {
      current = { start: index, texts: [] };
      batches.push(current);
      currentLength = 0;
    }
    current.texts.push(text);
    currentLength += size;
  });
  return batches;
}

// Prepared document and navigation records are immutable across target locales.
const batchesByRecords = new WeakMap();
async function translateRecords(records, sourceLanguage, targetLanguage) {
  if (!targetLanguage || records.length === 0) {
    return records.map((record) => record.restore(record.text));
  }
  let batches = batchesByRecords.get(records);
  if (!batches) {
    batches = createBatches(records);
    batchesByRecords.set(records, batches);
  }
  const translated = new Array(records.length);
  for (const { start, texts } of batches) {
    const output = await requestTranslations(
      texts,
      sourceLanguage,
      targetLanguage,
    );
    for (let offset = 0; offset < texts.length; offset++) {
      const index = start + offset;
      translated[index] = records[index].restore(output[offset].trimEnd());
    }
  }
  return translated;
}

const brazilianPortugueseReplacements = [
  [/\bficheiros\b/gi, "arquivos"],
  [/\bficheiro\b/gi, "arquivo"],
  [/\butilizadores\b/gi, "usuários"],
  [/\butilizador\b/gi, "usuário"],
  [/\becrãs\b/gi, "telas"],
  [/\becrã\b/gi, "tela"],
  [/\baplicações\b/gi, "aplicativos"],
  [/\baplicação\b/gi, "aplicativo"],
  [/\bequipas\b/gi, "equipes"],
  [/\bequipa\b/gi, "equipe"],
];

function regionalize(value, locale) {
  let output = value;
  if (locale === "es-419") {
    output = output
      .replace(/\bordenador(?:es)?\b/gi, (match) => (match.toLowerCase().endsWith("es") ? "computadoras" : "computadora"))
      .replace(/\bfichero(?:s)?\b/gi, (match) => (match.toLowerCase().endsWith("s") ? "archivos" : "archivo"))
      .replace(/\bvosotros\b/gi, "ustedes");
  }
  if (locale === "pt-BR") {
    brazilianPortugueseReplacements.forEach(([pattern, replacement]) => {
      output = output.replace(pattern, replacement);
    });
  }
  return output;
}

// Source text is fixed for this run. Keep parsed records shared, but never
// share the mutable output lines between locales.
const preparedDocuments = new Map();
function prepareDocument(content, relativePagePath) {
  if (preparedDocuments.has(relativePagePath)) return preparedDocuments.get(relativePagePath);
  const document = extractDocumentRecords(content, relativePagePath);
  if (relativePagePath.startsWith("docs/pages/prediction/")) {
    for (const record of document.records) {
      record.text = { Custom: "Custom Prediction", Grid: "Prediction Grid", "Up/Down": "Up/Down Prediction" }[record.text] ?? record.text;
      record.text = record.text
        .replace(/\bnet PnL\b/gi, "net profit and loss")
        .replace(/\bquoted odds\b/gi, "offered payout multiplier")
        .replace(/\brecorded odds\b/gi, "recorded payout multiplier");
    }
  }
  preparedDocuments.set(relativePagePath, document);
  return document;
}

async function translateDocument(content, locale, relativePagePath) {
  if (!locale.targetLanguage) {
    return canonicalForLocale(localizeInternalLinks(content, locale.code), locale.code);
  }
  const document = prepareDocument(content, relativePagePath);
  const lines = [...document.lines];
  const translated = await translateRecords(
    document.records,
    locale.sourceLanguage,
    locale.targetLanguage,
  );
  document.records.forEach((record, index) => {
    if (record.kind !== "attribute") {
      lines[record.index] = `${record.prefix}${regionalize(translated[index], locale.code)}${record.suffix}`;
    }
  });
  document.records.forEach((record, index) => {
    if (record.kind === "attribute") {
      lines[record.index] = lines[record.index].replace(
        record.token,
        () => regionalize(translated[index], locale.code),
      );
    }
  });
  let output = lines.join("\n");
  output = localizeInternalLinks(output, locale.code);
  output = canonicalForLocale(output, locale.code);
  if (locale.code === "vi" && /^slug:\s*legal\/privacy-policy\s*$/m.test(output)) {
    output = output.replace(/^title:.*$/m, 'title: "Chính sách quyền riêng tư"');
  }
  return polishMachineTranslation(output, locale.code, relativePagePath);
}

function collectNavigationLabels(config) {
  const values = [];
  Object.values(config.tabs ?? {}).forEach((tab) => {
    values.push(tab["display-name"]);
  });
  for (const navigationItem of config.navigation ?? []) {
    for (const section of navigationItem.layout ?? []) {
      values.push(section.section);
      for (const content of section.contents ?? []) {
        if (content.page) values.push(content.page);
      }
    }
  }
  return values;
}

// Navigation comes from the same configuration for every locale in this run.
let navigationLabels;
let navigationRecords;
async function translatedLabelMap(locale) {
  const labels = navigationLabels ??= [...new Set(collectNavigationLabels(config))];
  if (!locale.targetLanguage) {
    return new Map(labels.map((label) => [label, label]));
  }
  const records = navigationRecords ??= labels.map((label) => protectText(label));
  const translated = await translateRecords(records, locale.sourceLanguage, locale.targetLanguage);
  return new Map(
    labels.map((label, index) => [
      label,
      polishMachineTranslation(
        regionalize(translated[index], locale.code),
        locale.code,
        "docs.yml",
      ),
    ]),
  );
}

function renderNavigationOverlay(config, translations) {
  const lines = ["tabs:"];
  for (const [key, tab] of Object.entries(config.tabs ?? {})) {
    lines.push(`  ${key}:`);
    lines.push(`    display-name: ${yamlQuote(translations.get(tab["display-name"]))}`);
    if (tab.icon) lines.push(`    icon: ${tab.icon}`);
    if (tab["skip-slug"] != null) lines.push(`    skip-slug: ${tab["skip-slug"]}`);
  }
  lines.push("", "navigation:");
  for (const navigationItem of config.navigation ?? []) {
    lines.push(`  - tab: ${navigationItem.tab}`);
    lines.push("    layout:");
    for (const section of navigationItem.layout ?? []) {
      lines.push(`      - section: ${yamlQuote(translations.get(section.section))}`);
      lines.push("        contents:");
      for (const content of section.contents ?? []) {
        if (content.page) {
          lines.push(`          - page: ${yamlQuote(translations.get(content.page))}`);
        }
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function loadManifest() {
  const text = await readOptionalText(manifestPath);
  return text === null ? { version: generatorVersion, locales: {} } : JSON.parse(text);
}

async function saveTextFile(destination, content, { keepBookmarks = false } = {}) {
  const previous = await readOptionalText(destination);
  if (keepBookmarks) content = retainLegacyAliases(previous, content, destination);
  if (previous !== content) await writeGeneratedFile(destination, content);
}

async function saveManifest(manifest) {
  await saveTextFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

function hasTranslationOutput(outputPath) {
  try {
    const entry = statSync(outputPath);
    if (!entry.isFile()) {
      throw new Error(`Translation output is not a file: ${outputPath}`);
    }
    return entry.size > 0;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return false;
  }
}

const manifest = await loadManifest();
if (!isRecord(manifest)) throw new Error("Invalid translation manifest: root must be an object");
if (manifest.locales !== undefined && !isRecord(manifest.locales)) {
  throw new Error("Invalid translation manifest: locales must be an object");
}
manifest.version = generatorVersion;
manifest.locales ??= {};
Object.keys(manifest.locales).forEach((locale) => {
  if (!generatedLocaleCodes.has(locale)) {
    delete manifest.locales[locale];
  } else if (!isRecord(manifest.locales[locale]) || !isRecord(manifest.locales[locale].pages)) {
    throw new Error(`Invalid translation manifest: ${locale} must contain a pages object`);
  } else if (Object.values(manifest.locales[locale].pages).some(hash => typeof hash !== "string")) {
    throw new Error(`Invalid translation manifest: ${locale} page hashes must be strings`);
  }
});

// Invalid caches cannot be refreshed or used, so validate before loading YAML.
const config = await readDocsConfig();
const navigationHash = createNavigationHasher(config);
const activePages = activeDocumentationPages(config);

// Accept reviewed label edits independently of article translations. Validate
// every selected overlay first so a missing label cannot advance the cache.
if (refreshNavigation) {
  for (const locale of selectedLocales) {
    const overlay = await readDocsConfig(translationPath(locale.code));
    const issue = navigationOverlayError(config, overlay);
    if (issue || !manifest.locales[locale.code]) {
      throw new Error(`Incomplete navigation or missing locale manifest: ${locale.code}${issue ? " - " + issue : ""}`);
    }
    manifest.locales[locale.code].navigationHash = navigationHash(locale);
  }
  await saveManifest(manifest);
  console.log("Reviewed navigation recorded for " + selectedLocales.length + " locales.");
  process.exit(0);
}

// Load the source snapshot before requesting translations or replacing files.
// Later page generation reuses these reads through the per-run source cache.
if (!labelsOnly && !refreshManifestOnly && selectedLocales.length) {
  for (const page of activePages) readSource(page);
}
if (!labelsOnly && selectedLocales.length) await assertSourcePagesListed(fernRoot, activePages);

console.log(`Generating ${activePages.length} active pages for ${selectedLocales.length} locale(s).`);

for (const locale of selectedLocales) {
  const localeRoot = translationPath(locale.code);
  const localeManifest = (manifest.locales[locale.code] ??= { pages: {} });

  if (refreshManifestOnly) {
    localeManifest.pages = {};
    // The CLI checks small files in page order. Stop at the first read
    // failure without scheduling more work or retaining a batch of outputs.
    for (const relativePagePath of activePages) {
      const source = readSource(relativePagePath);
      const output = readFileSync(path.join(localeRoot, relativePagePath), "utf8");
      if (!output.trim()) throw new Error(`Empty translation output: ${locale.code} / ${relativePagePath}`);
      localeManifest.pages[relativePagePath] = translationPageHash(locale, source);
    }
    localeManifest.manifestRefreshedAt = new Date().toISOString();
    localeManifest.label = locale.label;
    continue;
  }

  await mkdir(localeRoot, { recursive: true });
  const navigationPath = path.join(localeRoot, "docs.yml");
  const currentNavigationHash = navigationHash(locale);
  // Reuse the existing overlay, including edits made after generation. A
  // missing output must be rebuilt even when its input hash still matches.
  const reuseNavigation = !force && !labelsOnly &&
    localeManifest.navigationHash === currentNavigationHash && hasTranslationOutput(navigationPath);
  if (!reuseNavigation) {
    const labels = await translatedLabelMap(locale);
    await saveTextFile(navigationPath, renderNavigationOverlay(config, labels));
    localeManifest.navigationHash = currentNavigationHash;
  }
  if (labelsOnly) {
    console.log(`[${locale.code}] ${locale.label}: navigation labels generated`);
    continue;
  }

  let generatedCount = 0;
  let skippedCount = 0;
  const preparedDirectories = new Set();
  // Avoid scheduling thousands of asynchronous stat calls on cache hits.
  // Check files in page order so earlier repairs survive a later error.
  for (const relativePagePath of activePages) {
    const outputPath = path.join(localeRoot, relativePagePath);
    const source = sourceDocuments.get(relativePagePath);
    const sourceHash = translationPageHash(locale, source);
    if (!force && localeManifest.pages[relativePagePath] === sourceHash && hasTranslationOutput(outputPath)) {
      skippedCount += 1;
      continue;
    }
    const translated = await translateDocument(
      source,
      locale,
      relativePagePath,
    );
    const outputDirectory = path.dirname(outputPath);
    if (!preparedDirectories.has(outputDirectory)) {
      await mkdir(outputDirectory, { recursive: true });
      preparedDirectories.add(outputDirectory);
    }
    await saveTextFile(outputPath, translated, { keepBookmarks: true });
    localeManifest.pages[relativePagePath] = sourceHash;
    generatedCount += 1;
  }

  const retiredPages = Object.keys(localeManifest.pages).filter(page => !sourceDocuments.has(page));
  for (const page of retiredPages) delete localeManifest.pages[page];
  if (!reuseNavigation || generatedCount > 0 || retiredPages.length > 0) {
    localeManifest.generatedAt = new Date().toISOString();
    localeManifest.label = locale.label;
    await saveManifest(manifest);
  }
  console.log(
    `[${locale.code}] ${locale.label}: ${generatedCount} generated, ${skippedCount} unchanged`,
  );
}

// A manual refresh has no generated pages to checkpoint. Record all selected
// locales together only after every source and reviewed output is readable.
if (refreshManifestOnly) {
  await saveManifest(manifest);
  for (const locale of selectedLocales) {
    console.log(`[${locale.code}] ${locale.label}: manifest refreshed`);
  }
}
console.log("Translation generation complete.");
