(function () {
  if (window.__sixmmLocaleDirection) return;
  window.__sixmmLocaleDirection = true;

  var displayedPath;
  function syncLocale(event) {
    var host = window.__sixmmDocsHost;
    var path = window.location.pathname;
    // On history traversal the URL changes before Astro replaces the body.
    // Keep the old page's labels and text direction until its replacement.
    // A failed request with a fragment can emit another popstate without
    // state even though the old page is still displayed.
    if (event && event.type === "popstate" && path !== displayedPath &&
        (event.state || host.restoringPath) && document.querySelector('meta[name="astro-view-transitions-enabled"]')) {
      host.restoringPath = displayedPath;
      // Astro can signal a fragment fallback with an empty event while the
      // destination history entry still has state. A native hash has neither.
      host.localeRetryPath = !event.state && window.history.state ? displayedPath : null;
      return;
    }
    if (event && event.type === "astro:after-swap" && !host.restoringPath) return;
    host.restoringPath = null;
    host.localeRetryPath = null;
    displayedPath = path;
    var locales = window.__sixmmDocsLocales || [];
    var first = host.firstPathSegment(path);
    var locale = "en";
    for (var i = 0; i < locales.length; i++) {
      var entry = locales[i];
      if (entry.code === first) {
        locale = entry.htmlLang || entry.code || "en";
        break;
      }
      if (entry.code === "") locale = entry.htmlLang || "en";
    }
    // Same-route restores can replace the HTML attributes without changing
    // either the pathname or the locale definitions.
    var direction = locale === "ar" ? "rtl" : "ltr";
    if (document.documentElement.lang !== locale) document.documentElement.lang = locale;
    if (document.documentElement.dir !== direction) document.documentElement.dir = direction;
  }

  function start() {
    syncLocale();
    window.addEventListener("popstate", syncLocale);
    window.addEventListener("pageshow", syncLocale);
    document.addEventListener("DOMContentLoaded", syncLocale);
    document.addEventListener("astro:after-swap", syncLocale);
    document.addEventListener("astro:page-load", syncLocale);
  }

  if (window.__sixmmDocsHost) start();
  else window.addEventListener("sixmm:host-ready", start, { once: true });
})();
