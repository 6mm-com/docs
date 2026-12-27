var siteUrl = "https://docs.6mm.com";
var productBreadcrumbLabels = {
  restApi: "REST API",
  websocket: "WebSocket",
  tradingWidget: "Trading Widget SDK",
  agentSdk: "Agent SDK",
  javaSdk: "Java SDK",
  phpSdk: "PHP SDK",
};

// Standalone loads use the built-in breadcrumb languages.
var matchLocale = createLocaleMatcher(window.__sixmmDocsLocales, breadcrumbLabelsByLocale);

function pageRoute(pathname) {
  var route;
  var pagePath = "";
  // Keep the first locale and skip repeated locale prefixes only at the start.
  for (var segment of (pathname || "/").split("/")) {
    if (!segment) continue;
    var locale = pagePath ? undefined : matchLocale(segment);
    if (locale === undefined) pagePath += "/" + segment;
    else if (route === undefined) route = locale;
  }
  return {
    code: route || "en",
    prefix: route ? "/" + route : "",
    pagePath: pagePath || "/",
  };
}

function upsertStructuredData(key, serialized) {
  var selector = 'script[data-sixmm-schema="' + key + '"]';
  var script = document.head.querySelector(selector);

  if (!serialized) {
    if (script) script.remove();
    return;
  }

  if (!script) {
    script = document.createElement("script");
    script.type = "application/ld+json";
    script.dataset.sixmmSchema = key;
    document.head.appendChild(script);
  }

  if (script.textContent !== serialized) script.textContent = serialized;
}

function pageTitle() {
  return document.title.replace(/\s*\|\s*6MM Docs\s*$/i, "").trim();
}

var breadcrumbLevels = [
  ["solutions", "solutions", "/solutions/overview"],
  ["trading", "trading", "/trading/overview"],
  ["prediction", "prediction", "/prediction/overview"],
  ["ai-hub", "aiHub", "/ai-hub/overview"],
  ["mpc-wallet", "mpcWallet", "/mpc-wallet/overview"],
  ["customer-support", "customerSupport", "/customer-support/overview"],
  ["developer-api", "developers", "/developer-api/overview"],
  ["developer-api/rest-api", "restApi", "/developer-api/rest-api"],
  ["developer-api/websocket", "websocket", "/developer-api/websocket"],
  ["sdk", "sdk", "/sdk/overview"],
  ["sdk/trading-widget", "tradingWidget", "/sdk/trading-widget/overview"],
  ["sdk/agent-sdk", "agentSdk", "/sdk/agent-sdk/overview"],
  ["sdk/agent-sdk/java", "javaSdk", "/sdk/agent-sdk/java/overview"],
  ["sdk/agent-sdk/php", "phpSdk", "/sdk/agent-sdk/php/overview"],
  ["security-compliance", "security", "/security-compliance/overview"],
  ["resources", "resources", "/resources/overview"],
];

function serializeBreadcrumbs(locale, canonicalUrl, title) {
  var route = locale.pagePath.slice(1);
  var baseUrl = siteUrl + locale.prefix;
  var labels = breadcrumbLabelsByLocale[locale.code] || breadcrumbLabelsByLocale.en;
  var items = [];

  function append(name, url) {
    items.push({
      "@type": "ListItem",
      position: items.length + 1,
      name: name,
      item: url,
    });
  }

  append(labels.home, baseUrl + (locale.prefix ? "" : "/"));
  breadcrumbLevels.forEach(function (level) {
    var prefix = level[0];
    if (route === prefix || route.startsWith(prefix + "/")) {
      var key = level[1];
      append(labels[key] || productBreadcrumbLabels[key], baseUrl + level[2]);
    }
  });

  var last = items[items.length - 1];
  if (last.item === canonicalUrl) last.name = title;
  else append(title, canonicalUrl);

  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items,
  });
}

function pageSchemas(pathname, title) {
  var locale = pageRoute(pathname);
  var isHome = locale.pagePath === "/";
  var canonicalUrl = siteUrl + (isHome ? locale.prefix || "/" : locale.prefix + locale.pagePath);
  var websiteId = siteUrl + "/#website";

  var website = isHome && locale.code === "en" ? JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": websiteId,
    name: "6MM Docs",
    alternateName: ["6MM", "6MM Documentation", "docs.6mm.com"],
    url: siteUrl + "/",
    inLanguage: "en",
  }) : null;
  var webpage = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": canonicalUrl + "#webpage",
    name: title,
    url: canonicalUrl,
    inLanguage: locale.code,
    isPartOf: {
      "@id": websiteId,
    },
  });

  return {
    pathname: pathname,
    title: title,
    canonicalUrl: canonicalUrl,
    website: website,
    webpage: webpage,
    breadcrumb: isHome ? null : serializeBreadcrumbs(locale, canonicalUrl, title),
  };
}

// Fern sends a two-entry graph. Its breadcrumb uses unlocalized section
// slugs, some of which are not page URLs. Keep the TechArticle intact and
// let our canonical trail be the only one for this document.
function reconcileFernGraph(canonicalUrl) {
  document.head.querySelectorAll('script[type="application/ld+json"]:not([data-sixmm-schema])').forEach(function (node) {
    var text = node.textContent;
    if (!text.includes('"BreadcrumbList"') || !text.includes('"TechArticle"')) return;
    var graph;
    try { graph = JSON.parse(text); } catch (_) { return; }
    if (!Array.isArray(graph) || graph.length !== 2 || !graph[0] || graph[0]["@type"] !== "BreadcrumbList") return;
    var article = graph[1];
    if (!article || article["@type"] !== "TechArticle" || !article.isPartOf ||
        article.isPartOf.name !== "6MM Docs" || article.isPartOf.url !== siteUrl ||
        (article.url === siteUrl ? siteUrl + "/" : article.url) !== canonicalUrl) return;
    node.textContent = JSON.stringify([article]).replace(/</g, "\\u003c");
  });
}

// Keep just the current page's strings. Even unchanged routes can replace
// the head, so always reconcile the script elements with the current DOM.
var schemas;
function syncStructuredData() {
  var pathname = window.location.pathname;
  var title = pageTitle();
  if (!schemas || pathname !== schemas.pathname || title !== schemas.title) {
    schemas = pageSchemas(pathname, title);
  }
  reconcileFernGraph(schemas.canonicalUrl);
  upsertStructuredData("website", schemas.website);
  upsertStructuredData("webpage", schemas.webpage);
  upsertStructuredData("breadcrumb", schemas.breadcrumb);
}

var observedHead;
var observer;
var scheduled = false;
var syncing = false;

function observeChanges() {
  observedHead = document.head;
  // Watch the root for replacement of the head. Astro notifies us directly
  // when navigation finishes, so body content need not be observed.
  observer.observe(document.documentElement, { childList: true });
  if (observedHead) {
    observer.observe(observedHead, { childList: true, subtree: true, characterData: true });
  }
}

function runSync() {
  if (syncing) return;
  syncing = true;
  scheduled = false;
  observer.disconnect();
  try {
    if (document.head) syncStructuredData();
  } finally {
    observeChanges();
    syncing = false;
  }
}

function scheduleSync() {
  if (scheduled || syncing) return;
  scheduled = true;
  window.requestAnimationFrame(runSync);
}

function isMetadata(node) {
  return node && (node.nodeName === "TITLE" ||
    (node.nodeName === "SCRIPT" && node.type === "application/ld+json"));
}

function shouldResync(mutations) {
  if (document.head !== observedHead || !schemas || window.location.pathname !== schemas.pathname) return true;

  return mutations.some(function (mutation) {
    var target = mutation.type === "characterData" ? mutation.target.parentNode : mutation.target;
    return isMetadata(target) ||
      Array.prototype.some.call(mutation.addedNodes, isMetadata) ||
      Array.prototype.some.call(mutation.removedNodes, function (node) {
        return node.nodeType === 1 && node.matches("title, script[data-sixmm-schema]");
      });
  });
}

observer = new MutationObserver(function (mutations) {
  if (!scheduled && shouldResync(mutations)) scheduleSync();
});
runSync();
window.addEventListener("popstate", scheduleSync);
window.addEventListener("pageshow", scheduleSync);
document.addEventListener("DOMContentLoaded", scheduleSync);
document.addEventListener("astro:page-load", scheduleSync);
