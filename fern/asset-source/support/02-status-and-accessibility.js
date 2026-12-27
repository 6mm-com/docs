function labelsForSupport(locale) {
  return supportLabels[locale] || supportLabels.en;
}

function renderSupportStatus(labels) {
  if (!supportStatus) return;
  labels = labels || labelsForSupport(currentDocsLocale());
  if (supportStatus.hidden !== supportFrameReady) supportStatus.hidden = supportFrameReady;
  var state = supportFrameFailed ? 'error' : 'loading';
  if (supportStatus.dataset.state !== state) supportStatus.dataset.state = state;
  host.setTextIfChanged(supportMessage, labels[state]);
  host.setTextIfChanged(supportRetry, labels.retry);
  if (supportRetry.hidden !== !supportFrameFailed) supportRetry.hidden = !supportFrameFailed;
  host.setTextIfChanged(supportClose, labels.close);
}

function clearSupportDeadline() {
  if (supportDeadline !== null) window.clearTimeout(supportDeadline);
  supportDeadline = null;
}

function startSupportDeadline(labels) {
  clearSupportDeadline();
  supportFrameWindow = supportFrame.contentWindow;
  supportFrameReady = false;
  supportFrameFailed = false;
  renderSupportStatus(labels);
  supportDeadline = window.setTimeout(function () {
    supportDeadline = null;
    if (!supportFrameReady) { supportFrameFailed = true; renderSupportStatus(); }
  }, 12000);
}

function onSupportFrameError(event) {
  if (supportFrame !== event.currentTarget || supportFrameReady) return;
  clearSupportDeadline();
  supportFrameFailed = true;
  renderSupportStatus();
}

function releaseSupportFrame() {
  if (!supportFrame) return;
  clearSupportDeadline();
  supportFrame.removeEventListener('error', onSupportFrameError);
  supportStatus.remove();
  supportFrame = supportFrameWindow = supportStatus = supportMessage = supportRetry = supportClose = null;
}

function ensureSupportStatus(container, frame, labels) {
  if (supportFrame === frame) {
    if (supportStatus.parentNode !== container) container.appendChild(supportStatus);
    // A swap without moveBefore reuses the iframe element but loads a new window.
    if (supportFrameWindow !== frame.contentWindow) startSupportDeadline(labels);
    else renderSupportStatus(labels);
    return;
  }
  releaseSupportFrame();
  // An SDK replacement may have copied the markup without its listeners.
  var copiedStatus = container.querySelector('.sixmm-support-status');
  if (copiedStatus) copiedStatus.remove();
  supportFrame = frame;
  supportStatus = document.createElement('div');
  supportStatus.className = 'sixmm-support-status';
  supportStatus.setAttribute('role', 'status');
  supportStatus.setAttribute('aria-live', 'polite');
  var spinner = document.createElement('span');
  spinner.className = 'sixmm-support-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  supportMessage = document.createElement('p');
  supportRetry = document.createElement('button');
  supportRetry.type = 'button';
  supportRetry.addEventListener('click', function () {
    if (supportFrame !== frame || supportFrameReady) return;
    startSupportDeadline();
    // Retry only on explicit request. Never reload an active conversation.
    frame.src = frame.src;
  });
  supportClose = document.createElement('button');
  supportClose.type = 'button';
  supportClose.addEventListener('click', function () { callWidget('close'); });
  [spinner, supportMessage, supportRetry, supportClose].forEach(function (node) { supportStatus.appendChild(node); });
  container.appendChild(supportStatus);
  frame.addEventListener('error', onSupportFrameError);
  startSupportDeadline(labels);
}

function onSupportFrameMessage(event) {
  if (!supportFrame || !event.source || event.source !== supportFrame.contentWindow) return;
  var origin;
  try { origin = new URL(supportFrame.src).origin; } catch (_) { return; }
  if (event.origin !== origin || !event.data) return;
  if (event.data.type !== 'cs-widget-ready' && event.data.type !== 'cs-widget-browser-theme') return;
  // A restored frame can report readiness before astro:page-load.
  supportFrameWindow = event.source;
  supportFrameReady = true;
  clearSupportDeadline();
  renderSupportStatus();
}

function createAccessibilityObserver(options, callback) {
  var current = null;
  var observer;
  return function (target) {
    if (current === target) return;
    if (current) observer.disconnect();
    current = target;
    if (!target) return;
    if (!observer) observer = new MutationObserver(callback);
    observer.observe(target, options);
  };
}

var boundSupportBubbles = new WeakSet();
var mountedControls = null;
var observeWidgetBody = createAccessibilityObserver({ childList: true }, function () {
  // Portals and navigation links also mount directly under the body.
  if (mountedControls && mountedControls.bubble.isConnected && mountedControls.container.isConnected &&
      mountedControls.locale === currentDocsLocale()) return;
  syncWidgetAccessibility();
});
var observeWidgetContainer = createAccessibilityObserver({
  attributes: true, attributeFilter: ['style'], childList: true, subtree: true
}, function (records) {
  // The SDK can insert or replace a frame without toggling the panel.
  // Ignore status text updates and style changes inside the panel.
  var panel = supportStatus && supportStatus.parentNode;
  if (!panel || !panel.contains(supportFrame) || records.some(function (record) {
    return record.type === 'attributes' && record.target === panel;
  })) syncWidgetAccessibility();
});

function syncWidgetAccessibility() {
  var bubble = document.getElementById('cs-widget-bubble');
  if (bubble && (sdkDeadline !== null || sdkFallback)) removeSdkFallback();
  var container = document.getElementById('cs-widget-container');
  var locale = currentDocsLocale();
  mountedControls = bubble && container ? { bubble, container, locale } : null;
  observeWidgetContainer(container);
  if (!container) {
    releaseSupportFrame();
    return;
  }
  var frame = container.querySelector('iframe');
  var labels = labelsForSupport(locale);
  if (frame) {
    ensureSupportStatus(container, frame, labels);
    host.setAttributeIfChanged(frame, 'title', labels.open);
  } else releaseSupportFrame();
  if (!bubble) return;
  var open = container.style.display !== 'none';
  host.setAttributeIfChanged(bubble, 'role', 'button');
  host.setAttributeIfChanged(bubble, 'tabindex', open ? '-1' : '0');
  host.setAttributeIfChanged(bubble, 'aria-label', labels.open);
  host.setAttributeIfChanged(bubble, 'aria-controls', 'cs-widget-container');
  host.setAttributeIfChanged(bubble, 'aria-expanded', open ? 'true' : 'false');
  if (!boundSupportBubbles.has(bubble)) {
    boundSupportBubbles.add(bubble);
    bubble.dataset.sixmmKeyboardSupport = 'true';
    bubble.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) bubble.click();
    });
  }
}
