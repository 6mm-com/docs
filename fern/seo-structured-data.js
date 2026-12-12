(function () {
  if (window.__sixmmSeoStructuredData) return;
  window.__sixmmSeoStructuredData = true;

  var siteUrl = "https://docs.6mm.com";
  var productBreadcrumbLabels = {
    developerApi: "Developer API",
    restApi: "REST API",
    websocket: "WebSocket",
    sdk: "SDKs",
    tradingWidget: "Trading Widget SDK",
    agentSdk: "Agent SDK",
    javaSdk: "Java SDK",
    phpSdk: "PHP SDK",
  };

  function breadcrumbLabels(home, solutions, trading, security, resources) {
    return { home, solutions, trading, security, resources };
  }

  var breadcrumbLabelsByLocale = {
    en: breadcrumbLabels(
      "Home",
      "Solutions",
      "Trading",
      "Security & Compliance",
      "Integration & Support",
    ),
    ja: breadcrumbLabels(
      "ホーム",
      "ソリューション",
      "取引ガイド",
      "セキュリティとコンプライアンス",
      "連携とサポート",
    ),
    ru: breadcrumbLabels(
      "Главная",
      "Решения",
      "Торговля",
      "Безопасность и соответствие требованиям",
      "Интеграция и поддержка",
    ),
    "es-419": breadcrumbLabels(
      "Inicio",
      "Soluciones",
      "Operaciones",
      "Seguridad y cumplimiento normativo",
      "Integración y soporte",
    ),
    it: breadcrumbLabels(
      "Pagina iniziale",
      "Soluzioni",
      "Operatività",
      "Sicurezza e conformità",
      "Integrazione e supporto",
    ),
    fr: breadcrumbLabels(
      "Accueil",
      "Solutions",
      "Opérations de marché",
      "Sécurité et conformité",
      "Intégration et assistance",
    ),
    de: breadcrumbLabels(
      "Startseite",
      "Lösungen",
      "Handel",
      "Sicherheit und Compliance",
      "Integration und Support",
    ),
    "zh-CN": breadcrumbLabels(
      "首页",
      "解决方案",
      "交易指南",
      "安全与合规",
      "集成与支持",
    ),
    "zh-TW": breadcrumbLabels(
      "首頁",
      "解決方案",
      "交易指南",
      "安全與合規",
      "整合與支援",
    ),
    "pt-BR": breadcrumbLabels(
      "Início",
      "Soluções",
      "Negociação",
      "Segurança e conformidade",
      "Integração e suporte",
    ),
    id: breadcrumbLabels(
      "Beranda",
      "Solusi",
      "Perdagangan",
      "Keamanan dan Kepatuhan",
      "Integrasi dan Dukungan",
    ),
    pl: breadcrumbLabels(
      "Strona główna",
      "Rozwiązania",
      "Handel",
      "Bezpieczeństwo i zgodność",
      "Integracja i wsparcie",
    ),
    vi: breadcrumbLabels(
      "Trang chủ",
      "Giải pháp",
      "Giao dịch",
      "Bảo mật và tuân thủ",
      "Tích hợp và hỗ trợ",
    ),
    uk: breadcrumbLabels(
      "Головна",
      "Рішення",
      "Торгівля",
      "Безпека та відповідність вимогам",
      "Інтеграція та підтримка",
    ),
    "pt-PT": breadcrumbLabels(
      "Início",
      "Soluções",
      "Negociação",
      "Segurança e conformidade",
      "Integração e suporte",
    ),
    "es-ES": breadcrumbLabels(
      "Inicio",
      "Soluciones",
      "Operativa",
      "Seguridad y cumplimiento normativo",
      "Integración y asistencia",
    ),
    ko: breadcrumbLabels(
      "홈",
      "솔루션",
      "거래",
      "보안 및 준수",
      "통합 및 지원",
    ),
    tr: breadcrumbLabels(
      "Ana Sayfa",
      "Çözümler",
      "Ticaret",
      "Güvenlik ve Uyum",
      "Entegrasyon ve Destek",
    ),
    el: breadcrumbLabels(
      "Αρχική",
      "Λύσεις",
      "Συναλλαγές",
      "Ασφάλεια & Συμμόρφωση",
      "Ενσωμάτωση & Υποστήριξη",
    ),
    ar: breadcrumbLabels(
      "الرئيسية",
      "الحلول",
      "التداول",
      "الأمان والامتثال",
      "التكامل والدعم",
    ),
  };

  var localeRoutes = new Map();
  function registerRoute(route) {
    var key = route.toLowerCase();
    if (!localeRoutes.has(key)) localeRoutes.set(key, route);
  }
  var configuredLocales = window.__sixmmDocsLocales;
  if (configuredLocales && configuredLocales.length) {
    configuredLocales.forEach(function (locale) { registerRoute(locale.code || ""); });
  } else {
    // Standalone loads use the built-in breadcrumb languages. English has no URL prefix.
    Object.keys(breadcrumbLabelsByLocale).forEach(function (code) { registerRoute(code === "en" ? "" : code); });
  }

  function pageRoute(pathname) {
    var route = "";
    var pagePath = "";
    // Keep the first locale and skip repeated locale prefixes only at the start.
    for (var segment of (pathname || "/").split("/")) {
      if (!segment) continue;
      var locale = !pagePath && localeRoutes.get(segment.toLowerCase());
      if (locale) route = route || locale;
      else pagePath += "/" + segment;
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
    ["developer-api", "developerApi", "/developer-api/overview"],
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

    append(labels.home, baseUrl);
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
    var canonicalUrl = siteUrl + locale.prefix + (isHome ? "" : locale.pagePath);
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
      website: website,
      webpage: webpage,
      breadcrumb: isHome ? null : serializeBreadcrumbs(locale, canonicalUrl, title),
    };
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

  function isTitle(node) {
    return node && node.nodeName === "TITLE";
  }

  function shouldResync(mutations) {
    if (document.head !== observedHead || !schemas || window.location.pathname !== schemas.pathname) return true;

    return mutations.some(function (mutation) {
      var target = mutation.type === "characterData" ? mutation.target.parentNode : mutation.target;
      return isTitle(target) ||
        Array.prototype.some.call(mutation.addedNodes, isTitle) ||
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
})();
