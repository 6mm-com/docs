function routeForWidgetLanguage(lang) {
  var normalized = typeof lang === 'string'
    ? lang.trim().replace(/_/g, '-').toLowerCase()
    : '';
  return widgetLanguageRoutes.get(normalized) || '';
}

function currentSegment() {
  return host.firstPathSegment(window.location.pathname);
}

function currentDocsLocale() {
  var code = currentSegment();
  return widgetLanguages.has(code) ? code : '';
}

function currentLang() {
  return widgetLanguages.get(currentSegment()) || 'en';
}

function currentTheme() {
  return host.readTheme(document.documentElement);
}

function currentAccentColor() {
  var value = window.getComputedStyle(document.documentElement).getPropertyValue('--sixmm-accent');
  return (value || '').trim() || '#00ffda';
}

function callWidget(method, value) {
  if (!window.CSWidget || typeof window.CSWidget[method] !== 'function') return false;
  window.CSWidget[method](value);
  return true;
}

// Each setting has its own timer. A forced update stays forced until the SDK
// accepts it, even when a later host event replaces the scheduled retry.
function createWidgetSync(update) {
  var timer = null;
  var retryForce = false;
  return function sync(retries, force) {
    force = force || retryForce;
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    retryForce = false;
    if (!update(force) && retries > 0) {
      retryForce = force;
      timer = window.setTimeout(function () {
        timer = null;
        sync(retries - 1, force);
      }, 100);
    }
  };
}

var syncWidgetLanguageFromHost = createWidgetSync(function (force) {
  var language = currentLang();
  if (!force && language === lastWidgetLanguage) return true;
  if (!callWidget('setLang', language)) return false;
  lastWidgetLanguage = language;
  return true;
});

var syncWidgetThemeFromHost = createWidgetSync(function (force) {
  var theme = currentTheme();
  var fromWidget = pendingWidgetTheme === theme;
  pendingWidgetTheme = null;
  if (!fromWidget && (force || theme !== lastTheme) && !callWidget('setTheme', theme)) return false;
  lastTheme = theme;
  return true;
});

function confirmPendingWidgetDocsNavigation() {
  var request = pendingWidgetNavigation;
  if (request && request.resolved && request.route === currentDocsLocale()) pendingWidgetNavigation = null;
}

function switchHostLanguage(lang) {
  var route = routeForWidgetLanguage(lang);
  var request = { route, resolved: false };
  var language = widgetLanguages.get(route);

  if (language) lastWidgetLanguage = language;
  pendingWidgetNavigation = request;

  function finish(success) {
    // A later request may target the same locale after an intervening switch.
    if (pendingWidgetNavigation !== request) return;
    if (!success) {
      pendingWidgetNavigation = null;
      return;
    }
    request.resolved = true;
    confirmPendingWidgetDocsNavigation();
  }

  if (typeof window.__sixmmNavigateDocsLocale !== 'function') {
    pendingWidgetNavigation = null;
    return;
  }
  var navigation;
  try {
    navigation = window.__sixmmNavigateDocsLocale(route);
  } catch (error) {
    finish(false);
    return;
  }
  Promise.resolve(navigation).then(finish, function () { finish(false); });
}

function onWidgetLanguageChange(event) {
  var language = event && event.detail ? event.detail.lang : '';
  switchHostLanguage(language);
}

function onWidgetThemeChange(event) {
  var theme = event && event.detail ? event.detail.theme : '';
  if (theme !== 'light' && theme !== 'dark') return;
  pendingWidgetTheme = theme;

  if (typeof window.__sixmmNavigateDocsTheme === 'function') {
    Promise.resolve(window.__sixmmNavigateDocsTheme(theme)).then(function (success) {
      if (pendingWidgetTheme === theme) {
        pendingWidgetTheme = null;
        if (success) lastTheme = theme;
      }
    });
  } else {
    pendingWidgetTheme = null;
  }
}
