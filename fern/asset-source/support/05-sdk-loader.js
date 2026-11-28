function loadWidget() {
  if (document.querySelector('script[data-sixmm-support-widget="true"]')) return;

  var initialLang = currentLang();
  var initialTheme = currentTheme();
  var script = document.createElement('script');
  script.src = WIDGET_SRC;
  script.async = true;
  script.dataset.sixmmSupportWidget = 'true';
  // This script starts executing when appended. Astro must not execute the
  // retained SDK again after swapping pages, which would duplicate listeners.
  script.dataset.astroExec = '';
  script.dataset.lang = initialLang;
  script.dataset.theme = initialTheme;
  script.dataset.color = currentAccentColor();
  script.dataset.appKey = APP_KEY;
  script.onload = function () {
    // The host may have changed while widget.js was loading.
    syncWidgetLanguageFromHost(20, true);
    syncWidgetThemeFromHost(20, true);
    syncWidgetAccessibility();
  };
  script.onerror = function () {
    script.remove();
  };
  lastTheme = initialTheme;
  document.body.appendChild(script);
}

function syncHostNavigation() {
  if (pendingWidgetDocsLocale !== null) { confirmPendingWidgetDocsNavigation(); return; }
  syncWidgetLanguageFromHost(20, false);
}

function boot() {
  window.addEventListener('message', onSupportFrameMessage);
  window.addEventListener('cs-widget-lang-change', onWidgetLanguageChange);
  window.addEventListener('cs-widget-theme-change', onWidgetThemeChange);
  document.addEventListener('astro:before-swap', prepareWidgetSwap);
  document.addEventListener('astro:page-load', restoreWidgetAfterSwap);

  window.addEventListener('popstate', syncHostNavigation);
  window.addEventListener('pageshow', syncHostNavigation);
  // The SDK mounts the controls asynchronously as direct body children.
  observeWidgetBody();
  // Initialize in the background on every fresh page load, so the iframe can
  // mount before the user opens support. Astro navigation retains this SDK.
  loadWidget();

  var observer = new MutationObserver(function () {
    syncWidgetThemeFromHost(20, false);
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme']
  });

  document.addEventListener('astro:page-load', syncHostNavigation);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
