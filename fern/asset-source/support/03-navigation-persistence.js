function prepareWidgetSwap(event) {
  var incoming = event.newDocument;
  if (!incoming || !incoming.body || !incoming.head) return;

  var container = document.getElementById('cs-widget-container');
  retainedModalStyles = null;
  if (container && container.style.display !== 'none') {
    retainedModalStyles = {};
    ['body', 'documentElement'].forEach(function (part) {
      var style = document[part].style;
      retainedModalStyles[part] = modalProperties.map(function (property) {
        return [property, style.getPropertyValue(property), style.getPropertyPriority(property)];
      });
      applyModalStyles(incoming[part], retainedModalStyles[part]);
    });
  }
  var nodes = [
    document.getElementById('cs-widget-bubble'),
    container,
    document.getElementById('cs-bubble-style'),
    document.querySelector('script[data-sixmm-support-widget="true"]'),
    document.getElementById('cs-widget-overlay'),
    document.getElementById('cs-widget-greeting'),
    document.getElementById('cs-widget-image-preview'),
  ];
  retainedWidgetNodes = [];
  nodes.forEach(function (node, index) {
    if (!node) return;
    var key = 'sixmm-support-' + index;
    var inHead = node.parentNode === document.head;
    var target = inHead ? incoming.head : incoming.body;
    host.setAttributeIfChanged(node, 'data-astro-transition-persist', key);
    retainedWidgetNodes.push({ node: node, inHead: inHead });

    // Astro only preserves nodes that have a matching incoming placeholder.
    // Its state-preserving move keeps an open iframe connected where supported.
    var placeholder = incoming.querySelector(
      '[data-astro-transition-persist="' + key + '"]',
    );
    if (!placeholder) {
      placeholder = incoming.createElement(node.tagName.toLowerCase());
      placeholder.setAttribute('data-astro-transition-persist', key);
      target.appendChild(placeholder);
    }
  });
}

function applyModalStyles(element, entries) {
  entries.forEach(function (entry) {
    if (entry[1]) element.style.setProperty(entry[0], entry[1], entry[2]);
  });
}

function restoreWidgetAfterSwap() {
  observeWidgetBody(document.body);
  retainedWidgetNodes.forEach(function (entry) {
    if (entry.node.isConnected) return;
    // A request may have failed between before-swap and page-load.
    if (sdkFailed && entry.node.dataset.sixmmSupportWidget === 'true') return;
    // Fallback for hosts that did not preserve the marked nodes during a swap.
    var target = entry.inHead ? document.head : document.body;
    target.appendChild(entry.node);
  });
  // These references belong only to the completed swap, not later SDK mounts.
  retainedWidgetNodes = [];
  if (retainedModalStyles) {
    ['body', 'documentElement'].forEach(function (part) {
      applyModalStyles(document[part], retainedModalStyles[part]);
    });
    retainedModalStyles = null;
  }
  if (sdkFallback) showSdkFallback();
  else loadWidget();
  syncWidgetAccessibility();
  syncHostNavigation();
  syncWidgetThemeFromHost(20, false);
}
