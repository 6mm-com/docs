(function () {
  if (window.__sixmmLocaleDirection) return;
  window.__sixmmLocaleDirection = true;
  var lastPathname;
  var firstSegment;
  var lastLocaleSignature = [];

  function syncLocale() {
    var locales = window.__sixmmDocsLocales || [];
    var pathname = window.location.pathname;
    var changed = pathname !== lastPathname || locales.length !== lastLocaleSignature.length;
    if (pathname !== lastPathname) {
      firstSegment = window.__sixmmDocsHost.firstPathSegment(pathname);
      lastPathname = pathname;
    }

    // Definitions can arrive late or change in place on the same route.
    var selected;
    var fallback = "en";
    for (var i = 0; i < locales.length; i++) {
      var code = locales[i].code;
      var lang = locales[i].htmlLang || code || "en";
      var previous = lastLocaleSignature[i];
      if (!previous || previous.code !== code || previous.lang !== lang) {
        lastLocaleSignature[i] = { code: code, lang: lang };
        changed = true;
      }
      if (code === firstSegment) selected = lang;
      if (code === "") fallback = lang;
    }
    if (!changed) return;
    lastLocaleSignature.length = locales.length;
    var locale = selected || fallback;
    var direction = locale === "ar" ? "rtl" : "ltr";
    if (document.documentElement.lang !== locale) document.documentElement.lang = locale;
    if (document.documentElement.dir !== direction) document.documentElement.dir = direction;
  }

  syncLocale();
  window.addEventListener("popstate", syncLocale);
  window.addEventListener("pageshow", syncLocale);
  document.addEventListener("DOMContentLoaded", syncLocale);
  document.addEventListener("astro:page-load", syncLocale);
})();
