function clearSdkDeadline() {
  if (sdkDeadline !== null) window.clearTimeout(sdkDeadline);
  sdkDeadline = null;
}

function removeSdkFallback() {
  clearSdkDeadline();
  if (sdkFallback) sdkFallback.element.remove();
  sdkFallback = null;
  sdkFailed = false;
}

// A slow script can still execute after its tag is removed. Only offer a
// second request after onerror. Until then keep a direct support link.
function showSdkFallback() {
  if (document.getElementById('cs-widget-bubble')) {
    removeSdkFallback();
    return;
  }
  if (!sdkFallback) {
    var element = document.createElement('div');
    element.className = 'sixmm-support-fallback';
    var link = document.createElement('a');
    element.appendChild(link);
    var retry = document.createElement('button');
    retry.type = 'button';
    retry.addEventListener('click', function () {
      if (!sdkFailed) return;
      sdkFailed = false;
      retry.hidden = true;
      link.focus();
      loadWidget();
    });
    element.appendChild(retry);
    sdkFallback = { element: element, link: link, retry: retry };
  }
  var locale = currentDocsLocale();
  var labels = labelsForSupport(locale);
  var contact = sdkFallback.link;
  host.setAttributeIfChanged(contact, 'href', (locale ? '/' + locale : '') + '/resources/contact/support');
  host.setTextIfChanged(contact, labels.contact);
  var button = sdkFallback.retry;
  host.setTextIfChanged(button, labels.retry);
  if (button.hidden !== !sdkFailed) button.hidden = !sdkFailed;
  host.setAttributeIfChanged(button, 'aria-label', labels.retry + ' · ' + labels.open);
  if (!sdkFallback.element.isConnected) document.body.appendChild(sdkFallback.element);
}

function loadWidget() {
  if (document.querySelector('script[data-sixmm-support-widget="true"]')) return false;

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
    clearSdkDeadline();
    script.remove();
    sdkFailed = true;
    // Only explicit retry can load the SDK after a script error. A slow
    // script that merely exceeded the deadline can still complete normally.
    syncWidgetLanguageFromHost.cancel();
    syncWidgetThemeFromHost.cancel();
    showSdkFallback();
  };
  sdkDeadline = window.setTimeout(function () {
    sdkDeadline = null;
    showSdkFallback();
  }, 12000);
  lastTheme = initialTheme;
  document.body.appendChild(script);
  return true;
}

function syncHostNavigation() {
  if (pendingWidgetNavigation) { confirmPendingWidgetDocsNavigation(); return; }
  syncWidgetLanguageFromHost(20, false);
}

function boot() {
  window.addEventListener('message', onSupportFrameMessage);
  window.addEventListener('cs-widget-lang-change', onWidgetLanguageChange);
  window.addEventListener('cs-widget-theme-change', onWidgetThemeChange);
  document.addEventListener('astro:before-swap', prepareWidgetSwap);
  document.addEventListener('astro:after-swap', restoreRetainedWidgetState);
  document.addEventListener('astro:page-load', restoreWidgetAfterSwap);

  window.addEventListener('popstate', syncHostNavigation);
  window.addEventListener('pageshow', syncHostNavigation);
  // The SDK mounts the controls asynchronously as direct body children.
  observeWidgetBody(document.body);
  // Initialize in the background on every fresh page load, so the iframe can
  // mount before the user opens support. Astro navigation retains this SDK.
  // An existing launcher may have mounted before our body observer.
  if (!loadWidget()) syncWidgetAccessibility();

  var observer = new MutationObserver(function () {
    syncWidgetThemeFromHost(20, false);
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme']
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
