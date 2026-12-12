import { createHash } from "node:crypto";

export const generatorVersion = 4;

// Hash the same bytes without copying the full source into each locale's prefix.
function sha256(prefix, source) {
  return createHash("sha256").update(prefix).update(source).digest("hex");
}

export function translationPageHash(locale, source) {
  return sha256(`${generatorVersion}\0${locale.code}\0${locale.targetLanguage ?? "copy"}\0`, `${source}`);
}

// Each run uses the same English navigation for every generated locale.
export function createNavigationHasher(config) {
  let source;
  return locale => {
    source ??= Buffer.from(JSON.stringify([config.tabs ?? {}, config.navigation ?? []]));
    const prefix = [generatorVersion, locale.code, locale.sourceLanguage ?? "", locale.targetLanguage ?? "copy", ""].join("\0");
    return sha256(prefix, source);
  };
}

export const locales = [
  { code: "en", label: "English", default: true, widgetAliases: ["en", "en-us", "en-gb", "en-Asia", "en-sg"] },
  { code: "ja", label: "日本語", sourceLanguage: "en", targetLanguage: "ja", widgetAliases: ["ja", "ja-jp"] },
  { code: "ru", label: "Русский", sourceLanguage: "en", targetLanguage: "ru", widgetAliases: ["ru", "ru-ru"] },
  { code: "es-419", label: "Español (Latinoamérica)", sourceLanguage: "en", targetLanguage: "es-MX", widgetAliases: ["es-419", "es-AR"] },
  { code: "it", label: "Italiano", sourceLanguage: "en", targetLanguage: "it", widgetAliases: ["it", "it-it"] },
  { code: "fr", label: "Français", sourceLanguage: "en", targetLanguage: "fr", widgetAliases: ["fr", "fr-fr"] },
  { code: "de", label: "Deutsch", sourceLanguage: "en", targetLanguage: "de", widgetAliases: ["de", "de-de"] },
  { code: "zh-CN", label: "简体中文", manual: true, widgetAliases: ["zh", "zh-cn", "zh-hans"] },
  { code: "zh-TW", label: "繁體中文", sourceLanguage: "en", targetLanguage: "zh-TW", widgetAliases: ["zh-tw", "zh-hant"] },
  { code: "pt-BR", label: "Português (Brasil)", sourceLanguage: "en", targetLanguage: "pt-BR", widgetAliases: ["pt-br"] },
  { code: "id", label: "Bahasa Indonesia", sourceLanguage: "en", targetLanguage: "id", widgetAliases: ["id", "id-id"] },
  { code: "pl", label: "Polski", sourceLanguage: "en", targetLanguage: "pl", widgetAliases: ["pl", "pl-pl"] },
  { code: "vi", label: "Tiếng Việt", sourceLanguage: "en", targetLanguage: "vi", widgetAliases: ["vi", "vi-vn"] },
  { code: "uk", label: "Українська", sourceLanguage: "en", targetLanguage: "uk", widgetAliases: ["uk", "uk-ua"] },
  { code: "pt-PT", label: "Português (Internacional)", sourceLanguage: "en", targetLanguage: "pt-PT", widget: "pt", widgetAliases: ["pt", "pt-pt"] },
  { code: "es-ES", label: "Español (Internacional)", sourceLanguage: "en", targetLanguage: "es-ES", widget: "es", widgetAliases: ["es", "es-es"] },
  { code: "tr", label: "Türkçe", sourceLanguage: "en", targetLanguage: "tr", widget: "en", widgetAliases: ["tr", "tr-tr"] },
  { code: "ko", label: "한국어", sourceLanguage: "en", targetLanguage: "ko", widget: "en", widgetAliases: ["ko", "ko-kr"] },
  { code: "el", label: "Ελληνικά", sourceLanguage: "en", targetLanguage: "el", widget: "en", widgetAliases: ["el", "el-gr"] },
  { code: "ar", label: "العربية", sourceLanguage: "en", targetLanguage: "ar", widgetAliases: ["ar", "ar-sa"] },
];

export const expectedLocales = locales.map((locale) => locale.code);
export const generatedLocaleSpecs = locales.filter(
  (locale) => !locale.default && !locale.manual,
);

export const generatedLocaleCodes = new Set(generatedLocaleSpecs.map(locale => locale.code));

// The checker accepts every configured language. Generation excludes the
// English source and manually maintained translations.
export function parseLocaleSelection(args, { generatedOnly = false } = {}) {
  const options = [...args].filter(argument => argument.startsWith("--locales="));
  if (!options.length) return null;
  if (options.length > 1) {
    const example = generatedOnly ? ", for example --locales=ja,fr" : "";
    throw new Error("Specify --locales once with comma-separated codes" + example);
  }
  const codes = new Set(options[0].slice("--locales=".length).split(",").filter(Boolean));
  if (!codes.size) {
    const scope = generatedOnly ? "to generate all locales" : "for the full check";
    throw new Error("At least one locale is required in --locales; omit the option " + scope);
  }
  if (generatedOnly) {
    const unknown = [...codes].filter(code => !generatedLocaleCodes.has(code));
    if (unknown.length) throw new Error(`Unknown locale(s): ${unknown.join(", ")}`);
  } else if ([...codes].some(code => !expectedLocales.includes(code))) {
    throw new Error("Unknown locale in --locales; use the configured Docs locale codes");
  }
  return codes;
}

export const browserLocales = locales.map(locale => ({
  code: locale.default ? "" : locale.code,
  label: locale.label,
  ...(locale.default ? { htmlLang: locale.code } : {}),
  widget: locale.widget || locale.code,
  aliases: locale.widgetAliases.map(alias => alias.toLowerCase()),
}));

// Only cross-region and generic language aliases that need redirect checks.
export const widgetLocaleAliases = Object.fromEntries(
  ["en-Asia", "es-AR", "pt", "es"].map(alias => [
    alias, locales.find(locale => locale.widgetAliases.includes(alias)).code,
  ]),
);
