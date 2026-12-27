var WIDGET_SRC = 'https://widget.chatvow.com/widget/widget.js';
// Public SaaS tenant identifier, not a signing secret.
var APP_KEY = 'app_-ofLSy2QTO0xAI4pkAiQ3Jch';
var locales = window.__sixmmDocsLocales || [];
var host = window.__sixmmDocsHost;
var widgetLanguages = new Map();
var widgetLanguageRoutes = new Map();
locales.forEach(function (locale) {
  if (locale.code && !widgetLanguages.has(locale.code)) {
    widgetLanguages.set(locale.code, locale.widget || locale.code);
  }
  (locale.aliases || [locale.widget || locale.code]).forEach(function (alias) {
    widgetLanguageRoutes.set(String(alias).toLowerCase(), locale.code);
  });
});
var lastWidgetLanguage = null;
var lastTheme = null;
var pendingWidgetNavigation = null;
var pendingWidgetTheme = null;
var retainedWidgetNodes = [];
var retainedModalStyles = null;
var supportFrame = null;
var supportFrameWindow = null;
var supportStatus = null;
var supportMessage = null;
var supportRetry = null;
var supportClose = null;
var supportFrameReady = false;
var supportFrameFailed = false;
var supportDeadline = null;
var sdkDeadline = null;
var sdkFailed = false;
var sdkFallback = null;
var modalProperties = ['overflow', 'position', 'top', 'left', 'right', 'width', 'background', 'padding-right'];
