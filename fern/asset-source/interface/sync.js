var reverseLabels;
function labelIndex() {
  if (reverseLabels) return reverseLabels;
  reverseLabels = new Map();
  Object.values(interfaceDictionaries).forEach(function (labels) {
    Object.keys(labels).forEach(function (key) {
      if (labels[key] !== key) reverseLabels.set(labels[key], key);
      // A translation can also be another label's key. Keep the original precedence.
      if (reverseLabels.get(key) !== key) reverseLabels.set(key, key);
    });
  });
  interfaceAliases.forEach(function (entry) { reverseLabels.set(entry[0], entry[1]); });
  return reverseLabels;
}
var uiSelector = '#fern-header, #fern-toc, .fern-page-actions, #fern-footer, astro-island[component-url*="/FooterIsland."], #fern-search-dialog, #fern-search-panel, #fern-ask-ai-panel, [data-radix-popper-content-wrapper], .fern-code-block button, .fern-copy-button, #fern-sidebar button, .sixmm-mobile-menu-trigger, button[aria-label="Open menu"], button[aria-label="Close menu"]';
var excludedSelector = 'pre, code, script, style, textarea, .fern-language-selector, .fern-language-dropdown-content, .sixmm-mobile-language-dialog, #cs-widget-container, .sixmm-header-links';
var skippedSubtrees = excludedSelector + ', astro-island:not([data-fern-hydrated])';
var labelFilter = {
  acceptNode: function (node) {
    if (node.nodeType !== 1) return NodeFilter.FILTER_ACCEPT;
    return node.matches(skippedSubtrees) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  },
};
var editLinkSelector = 'a[href^="https://github.com/6mm-com/docs/blob/main/fern/"]';
var eagerPrefetchSelector = 'a[data-astro-prefetch="viewport"], a[data-astro-prefetch="load"]';
var scheduled = false;
var uiObserver;
var dirtyRoots = new Set();
var fullSyncRequested = false;
var reactBindingKeys = new WeakMap();
var pendingBindings = new Set();
var readyBindings = new Set();
var bindingRetry = 0;
var translatedAttributes = ['aria-label', 'title', 'placeholder'];
var translatedSelector = '[' + translatedAttributes.join('], [') + ']';
var observationOptions = {
  childList: true, subtree: true, characterData: true, attributes: true,
  attributeFilter: translatedAttributes.concat('data-fern-hydrated'),
};
function locale() {
  var first = window.__sixmmDocsHost.firstPathSegment(window.location.pathname);
  return (window.__sixmmDocsLocales || []).some(function (entry) { return entry.code === first && first; }) ? first : 'en';
}
function dictionary(lang) {
  return interfaceDictionaries[lang] || interfaceDictionaries[lang.split('-')[0]] || interfaceDictionaries.en;
}
function translate(value, selected) {
  var text = value.trim();
  if (!text) return value;
  var suffix = text.endsWith(':') ? ':' : '';
  var label = suffix ? text.slice(0, -1) : text;
  var key = labelIndex().get(label);
  var replacement = key && selected[key];
  return replacement && replacement !== label ? value.replace(text, replacement + suffix) : value;
}
function retryPendingBindings() {
  if (bindingRetry) return;
  bindingRetry = window.setTimeout(function () {
    bindingRetry = 0;
    var pending = Array.from(pendingBindings);
    pendingBindings.clear();
    pending.forEach(function (element) {
      if (element.isConnected && isHydrated(element)) readyBindings.add(element);
    });
    if (readyBindings.size) queueSync();
  }, 50);
}
function isHydrated(element) {
  var island = element.closest && element.closest('astro-island');
  var bindingKey = null;
  var bindingRootFound = false;
  while (island) {
    if (!island.hasAttribute('data-fern-hydrated')) return false;
    if (!bindingRootFound) {
      var key = reactBindingKeys.get(island);
      if (!key) {
        // Read-only React DOM ownership check. The outer Fern readiness effect
        // can run while a nested Suspense boundary still contains untouched SSR.
        var containerKey = Object.keys(island).find(function (name) { return name.indexOf('__reactContainer$') === 0; });
        if (containerKey) {
          key = containerKey.replace('__reactContainer$', '__reactProps$');
          reactBindingKeys.set(island, key);
        }
      }
      if (key) {
        bindingRootFound = true;
        if (element !== island) bindingKey = key;
      }
    }
    island = island.parentElement && island.parentElement.closest('astro-island');
  }
  if (bindingKey && !Object.prototype.hasOwnProperty.call(element, bindingKey)) {
    pendingBindings.add(element);
    retryPendingBindings();
    return false;
  }
  return true;
}
function eligible(element) {
  if (!element || element.closest(excludedSelector)) return false;
  if (element.closest('main article') && !element.closest('button, .fern-page-actions')) return false;
  return isHydrated(element);
}
// Preserve server-rendered labels until Fern hydrates each island. Its native
// renderer already uses the target locale; translating earlier causes #418.
function syncLabels(lang, roots) {
  var selected = dictionary(lang);
  function syncAttributes(element) {
    var canWrite = false;
    for (var index = 0; index < translatedAttributes.length; index++) {
      var name = translatedAttributes[index];
      var value = element.getAttribute(name);
      if (value === null) continue;
      var next = translate(value, selected);
      if (next === value) continue;
      if (!canWrite && !eligible(element)) return;
      canWrite = true;
      element.setAttribute(name, next);
    }
  }

  var processedRoots = new WeakSet();
  var observedRoots = roots ? null : new WeakSet();
  (roots || document.querySelectorAll(uiSelector)).forEach(function (root) {
    var alreadyObserved = false;
    var alreadyProcessed = false;
    for (var parent = root.parentElement; parent; parent = parent.parentElement) {
      if (observedRoots && observedRoots.has(parent)) alreadyObserved = true;
      if (processedRoots.has(parent)) {
        alreadyProcessed = true;
        if (roots || alreadyObserved) break;
      }
    }
    // Full discovery returns roots in DOM order. A parent's subtree
    // observation already delivers the same records for nested controls.
    if (observedRoots && !alreadyObserved) {
      observedRoots.add(root);
      uiObserver.observe(root, observationOptions);
    }
    // Keep observing pending islands so they are synchronized when ready.
    if (root.closest(excludedSelector) || !isHydrated(root) || alreadyProcessed) return;
    processedRoots.add(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, labelFilter);
    var node;
    // Most navigation and article labels are already in the right language.
    // Check React ownership only before a write, when it can affect behavior.
    while ((node = walker.nextNode())) {
      var value = node.nodeValue;
      var next = translate(value, selected);
      if (next !== value && eligible(node.parentElement)) node.nodeValue = next;
    }
    var elements = root.querySelectorAll(translatedSelector);
    syncAttributes(root);
    elements.forEach(syncAttributes);
  });
}
function syncEditLink(link, lang) {
  if (!isHydrated(link)) return;
  var url = new URL(link.href);
  url.pathname = url.pathname.replace(/\/fern\/(?:translations\/[^/]+\/)?docs\//, '/fern/' + (lang !== 'en' ? 'translations/' + lang + '/' : '') + 'docs/');
  if (link.href !== url.href) link.href = url.href;
}
function syncPrefetchLink(link) {
  if (isHydrated(link)) link.setAttribute('data-astro-prefetch','hover');
}
function sync() {
  scheduled = false;
  var ai = document.getElementById('fern-ask-ai-button');
  if (document.readyState !== 'complete' || (ai && ai.getAttribute('aria-disabled') === 'true')) return;
  var lang = locale();
  if (!fullSyncRequested && (dirtyRoots.size || readyBindings.size)) {
    // React can attach bindings without any DOM mutation. Retry only those
    // controls and links; a page or locale change still takes the full path.
    readyBindings.forEach(function (element) {
      if (!element.isConnected) return;
      var root = element.closest(uiSelector);
      if (root) dirtyRoots.add(root);
    });
    var changed = [];
    dirtyRoots.forEach(function (root) { if (root.isConnected) changed.push(root); });
    dirtyRoots.clear();
    syncLabels(lang, changed);
    readyBindings.forEach(function (element) {
      if (!element.isConnected) return;
      if (element.matches(editLinkSelector)) syncEditLink(element, lang);
      if (element.matches(eagerPrefetchSelector)) syncPrefetchLink(element);
    });
    readyBindings.clear();
    return;
  }
  fullSyncRequested = false;
  dirtyRoots.clear();
  readyBindings.clear();
  uiObserver.disconnect();
  syncLabels(lang);
  document.querySelectorAll(editLinkSelector).forEach(function (link) { syncEditLink(link, lang); });
  document.querySelectorAll(eagerPrefetchSelector).forEach(syncPrefetchLink);
}
function schedule() {
  fullSyncRequested = true;
  dirtyRoots.clear();
  queueSync();
}
function queueSync() {
  if (scheduled) return;
  scheduled = true;
  // Fern's outer island effect can precede hydration of its Suspense content.
  // Leave React's current render/paint turn before updating localized labels.
  window.requestAnimationFrame(function () { window.setTimeout(sync, 0); });
}
uiObserver = new MutationObserver(function (records) {
  if (scheduled && fullSyncRequested) return;
  var lastElement;
  records.forEach(function (record) {
    var element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    // Text and attribute changes often arrive together for one control.
    if (!element || element === lastElement) return;
    lastElement = element;
    if (element.closest(excludedSelector)) return;
    var root = element.closest(uiSelector);
    if (root) dirtyRoots.add(root);
  });
  if (dirtyRoots.size) queueSync();
});
// Discover new portals and controls only. Article text updates do not require
// another whole-document text walk or repeated observers.
new MutationObserver(function (records) {
  if (scheduled && fullSyncRequested) return;
  if (records.some(function (record) {
    if (!record.addedNodes.length) return false;
    if (record.target && record.target.nodeType === 1 && record.target.closest(excludedSelector)) return false;
    return window.__sixmmDocsHost.containsMatchingElement(record.addedNodes, uiSelector);
  })) schedule();
}).observe(document.documentElement, { childList:true, subtree:true });
window.addEventListener('load', schedule);
window.addEventListener('pageshow', schedule);
document.addEventListener('astro:page-load', schedule);
document.addEventListener('fern:island-hydrated', schedule);
schedule();
