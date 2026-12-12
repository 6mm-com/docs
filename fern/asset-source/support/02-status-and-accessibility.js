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

function startSupportDeadline(labels) {
  if (supportDeadline !== null) window.clearTimeout(supportDeadline);
  supportFrameFailed = false;
  renderSupportStatus(labels);
  supportDeadline = window.setTimeout(function () {
    supportDeadline = null;
    if (!supportFrameReady) { supportFrameFailed = true; renderSupportStatus(); }
  }, 12000);
}

function ensureSupportStatus(container, frame, labels) {
  if (supportFrame === frame) { renderSupportStatus(labels); return; }
  if (supportStatus) supportStatus.remove();
  supportFrame = frame;
  supportFrameReady = false;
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
    if (supportFrameReady) return;
    startSupportDeadline();
    // Retry only on explicit request. Never reload an active conversation.
    frame.src = frame.src;
  });
  supportClose = document.createElement('button');
  supportClose.type = 'button';
  supportClose.addEventListener('click', function () { callWidget('close'); });
  [spinner, supportMessage, supportRetry, supportClose].forEach(function (node) { supportStatus.appendChild(node); });
  container.appendChild(supportStatus);
  frame.addEventListener('error', function () {
    if (supportFrame !== frame || supportFrameReady) return;
    supportFrameFailed = true;
    renderSupportStatus();
  });
  startSupportDeadline(labels);
}

function onSupportFrameMessage(event) {
  if (!supportFrame || event.source !== supportFrame.contentWindow) return;
  var origin;
  try { origin = new URL(supportFrame.src).origin; } catch (_) { return; }
  if (event.origin !== origin || !event.data) return;
  if (event.data.type !== 'cs-widget-ready' && event.data.type !== 'cs-widget-browser-theme') return;
  supportFrameReady = true;
  if (supportDeadline !== null) window.clearTimeout(supportDeadline);
  supportDeadline = null;
  renderSupportStatus();
}

function createAccessibilityObserver(options) {
  var current = null;
  var observer;
  return function (target) {
    if (current === target) return;
    if (current) observer.disconnect();
    current = target;
    if (!target) return;
    if (!observer) observer = new MutationObserver(syncWidgetAccessibility);
    observer.observe(target, options);
  };
}

var observeWidgetBody = createAccessibilityObserver({ childList: true });
var observeWidgetContainer = createAccessibilityObserver({ attributes: true, attributeFilter: ['style'] });

function syncWidgetAccessibility() {
  var bubble = document.getElementById('cs-widget-bubble');
  if (bubble && (sdkDeadline !== null || sdkFallback)) removeSdkFallback();
  var container = document.getElementById('cs-widget-container');
  if (!bubble || !container) {
    observeWidgetContainer(null);
    return;
  }
  var frame = container.querySelector('iframe');
  var labels = labelsForSupport(currentDocsLocale());
  if (frame) ensureSupportStatus(container, frame, labels);
  var open = container.style.display !== 'none';
  host.setAttributeIfChanged(bubble, 'role', 'button');
  host.setAttributeIfChanged(bubble, 'tabindex', open ? '-1' : '0');
  host.setAttributeIfChanged(bubble, 'aria-label', labels.open);
  host.setAttributeIfChanged(bubble, 'aria-controls', 'cs-widget-container');
  host.setAttributeIfChanged(bubble, 'aria-expanded', open ? 'true' : 'false');
  if (frame) host.setAttributeIfChanged(frame, 'title', labels.open);
  if (bubble.dataset.sixmmKeyboardSupport !== 'true') {
    bubble.dataset.sixmmKeyboardSupport = 'true';
    bubble.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) bubble.click();
    });
  }
  observeWidgetContainer(container);
}
