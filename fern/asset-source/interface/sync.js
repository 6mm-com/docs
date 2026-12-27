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
var linkSelector = editLinkSelector + ', ' + eagerPrefetchSelector;
var discoverySelector = uiSelector + ', ' + linkSelector;
var scheduled = false;
var uiObserver;
var waitingForAI;
var dirtyRoots = new Set();
var fullSyncRequested = false;
var reactBindingKeys = new WeakMap();
var pendingBindings = new Set();
var dirtyElements = new Set();
var bindingRetry = 0;
var bindingRound = 0;
var headerBindingLimits = new WeakMap();
var translatedAttributes = ['aria-label', 'title', 'placeholder'];
var translatedSelector = '[' + translatedAttributes.join('], [') + ']';
var observationOptions = {
  childList: true, subtree: true, characterData: true, attributes: true,
  attributeFilter: translatedAttributes.concat('data-fern-hydrated'),
};
function locale() {
  var host = window.__sixmmDocsHost;
  var first = host.firstPathSegment(host.restoringPath || window.location.pathname);
  return (window.__sixmmDocsLocales || []).some(function (entry) { return entry.code === first && first; }) ? first : 'en';
}
function dictionary(lang) {
  return interfaceDictionaries[lang] || interfaceDictionaries[lang.split('-')[0]] || interfaceDictionaries.en;
}
function translate(value, selected, labelledElement) {
  var text = value.trim();
  if (!text) return value;
  // Fern labels footer links as "Next: page title". Preserve the entire title,
  // including further colons, when changing only the accessible direction.
  if (labelledElement && labelledElement.tagName === 'A') {
    var direction = labelledElement.classList.contains('fern-footer-prev') ? 'Previous' :
      labelledElement.classList.contains('fern-footer-next') ? 'Next' : null;
    if (direction) {
      var separator = text.indexOf(': ');
      var prefix = separator < 0 ? text : text.slice(0, separator);
      return labelIndex().get(prefix) === direction && selected[direction] ? value.replace(prefix, selected[direction]) : value;
    }
  }
  var suffix = text.endsWith(':') ? ':' : '';
  var label = suffix ? text.slice(0, -1) : text;
  var key = labelIndex().get(label);
  // Several languages share a label for the footer region and its Next link.
  // On a later language switch the region still needs its own accessible name.
  if (key === 'Next' && labelledElement && labelledElement.matches('nav.fern-footer-nav')) key = 'Up next';
  var replacement = key && selected[key];
  return replacement && replacement !== label ? value.replace(text, replacement + suffix) : value;
}
function pauseBindingChecks() {
  if (bindingRetry) window.clearTimeout(bindingRetry);
  bindingRetry = 0;
}
function checkPendingBindings() {
  bindingRetry = 0;
  bindingRound++;
  var pending = Array.from(pendingBindings);
  pendingBindings.clear();
  pending.forEach(function (element) {
    if (element.isConnected && isHydrated(element)) dirtyElements.add(element);
  });
  if (dirtyElements.size) queueSync();
}
function pendingHeaderBranch(element, island, key) {
  // React can bind a button before the surrounding Suspense branch has
  // hydrated. A premature translation can replace the entire header.
  var component = island.getAttribute('component-url') || '';
  if (!/\/(?:CustomHeaderIsland|PageHeaderIsland)\./.test(component)) return;
  var branch = element;
  while (branch.parentElement && branch.parentElement !== island) branch = branch.parentElement;
  if (!Object.prototype.hasOwnProperty.call(branch, key)) return branch;
}
function isHydrated(element) {
  var island = element.closest && element.closest('astro-island');
  var bindingKey = null;
  var bindingIsland;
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
        if (element !== island) {
          bindingKey = key;
          bindingIsland = island;
        }
      }
    }
    island = island.parentElement && island.parentElement.closest('astro-island');
  }
  if (!bindingKey) return true;
  var branch = pendingHeaderBranch(element, bindingIsland, bindingKey);
  if (branch) {
    // Bound checks per branch, not per button. Later lifecycle events can
    // still translate a slow branch without polling a static wrapper forever.
    var limit = headerBindingLimits.get(branch);
    if (limit === undefined) headerBindingLimits.set(branch, bindingRound + 40);
    else if (bindingRound >= limit) return false;
  }
  if (branch || !Object.prototype.hasOwnProperty.call(element, bindingKey)) {
    pendingBindings.add(element);
    if (!bindingRetry && !document.hidden) bindingRetry = window.setTimeout(checkPendingBindings, 50);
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
  var writes;
  function updateLabel(node, attribute, value) {
    if (roots) {
      if (!writes) writes = [];
      writes.push(node, attribute);
    }
    if (attribute) node.setAttribute(attribute, value);
    else node.nodeValue = value;
  }
  function syncAttributes(element) {
    var canWrite = false;
    for (var index = 0; index < translatedAttributes.length; index++) {
      var name = translatedAttributes[index];
      var value = element.getAttribute(name);
      if (value === null) continue;
      var next = translate(value, selected, name === 'aria-label' ? element : null);
      if (next === value) continue;
      if (!canWrite && !eligible(element)) return;
      canWrite = true;
      updateLabel(element, name, next);
    }
  }

  var processedRoots = new WeakSet();
  var observedRoots = roots ? null : new Set();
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
    if (observedRoots && !alreadyObserved) observedRoots.add(root);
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
      if (next !== value && eligible(node.parentElement)) updateLabel(node, null, next);
    }
    var elements = root.querySelectorAll(translatedSelector);
    syncAttributes(root);
    elements.forEach(syncAttributes);
  });
  // Incremental roots stay observed. Ignore only the exact sequence we
  // wrote. A custom element may synchronously change other labels as well.
  if (writes) {
    var records = uiObserver.takeRecords();
    if (records.length * 2 !== writes.length || records.some(function (record, index) {
      return record.target !== writes[index * 2] || record.attributeName !== writes[index * 2 + 1];
    })) collectLabelChanges(records);
  }
  // After full discovery, observe the same roots without queuing a second
  // pass for the translations just written. Incremental updates stay observed.
  if (observedRoots) observedRoots.forEach(function (root) {
    uiObserver.observe(root, observationOptions);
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
  if (document.readyState !== 'complete') return;
  var ai = document.getElementById('fern-ask-ai-button');
  if (ai && ai.getAttribute('aria-disabled') === 'true') {
    // This readiness flag can change after the last island event. Reuse the
    // panel observer for the flag until a full discovery is safe again.
    if (waitingForAI !== ai) {
      waitingForAI = ai;
      pauseBindingChecks();
      pendingBindings.clear();
      dirtyElements.clear();
      dirtyRoots.clear();
      uiObserver.disconnect();
      uiObserver.observe(ai, { attributes: true, attributeFilter: ['aria-disabled'] });
    }
    return;
  }
  if (waitingForAI) {
    waitingForAI = null;
    fullSyncRequested = true;
  }
  var lang = locale();
  if (!fullSyncRequested && (dirtyRoots.size || dirtyElements.size)) {
    // Late links and deferred React bindings only need local updates.
    // A page or locale change still takes the full path.
    dirtyElements.forEach(function (element) {
      if (!element.isConnected) return;
      var root = element.closest(uiSelector);
      if (root) dirtyRoots.add(root);
    });
    var changed = [];
    dirtyRoots.forEach(function (root) { if (root.isConnected) changed.push(root); });
    dirtyRoots.clear();
    syncLabels(lang, changed);
    dirtyElements.forEach(function (element) {
      if (!element.isConnected) return;
      if (element.matches(editLinkSelector)) syncEditLink(element, lang);
      if (element.matches(eagerPrefetchSelector)) syncPrefetchLink(element);
    });
    dirtyElements.clear();
    return;
  }
  fullSyncRequested = false;
  dirtyRoots.clear();
  dirtyElements.clear();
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
function discoverAddedControls(record) {
  var nodes = record.addedNodes;
  if (!nodes.length) return false;
  var parent = record.target && record.target.nodeType === 1 && record.target;
  if (parent && parent.closest(excludedSelector)) return false;
  var matches = window.__sixmmDocsHost.containsMatchingElement;
  if (!matches(nodes, discoverySelector)) return false;
  // Nested controls are already covered by the panel's subtree observer.
  // Only a new, independent panel needs a fresh set of observation roots.
  if (parent === document.body && nodes.length === 1 && nodes[0].nodeType === 1 &&
      nodes[0].hasAttribute('data-radix-popper-content-wrapper')) {
    // A tooltip or menu has its own root. Its later changes can use the
    // same observer without rediscovering all page controls.
    uiObserver.observe(nodes[0], observationOptions);
    dirtyRoots.add(nodes[0]);
  } else if ((!parent || !parent.closest(uiSelector)) && matches(nodes, uiSelector)) return true;
  nodes.forEach(function (node) {
    if (node.nodeType !== 1) return;
    if (node.matches(linkSelector)) dirtyElements.add(node);
    if (node.firstElementChild) node.querySelectorAll(linkSelector).forEach(function (link) {
      dirtyElements.add(link);
    });
  });
  return false;
}
function collectLabelChanges(records) {
  if (scheduled && fullSyncRequested) return;
  if (waitingForAI) {
    if (waitingForAI.getAttribute('aria-disabled') !== 'true') schedule();
    return;
  }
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
}
function startInterface() {
  uiObserver = new MutationObserver(collectLabelChanges);
  // Discover new portals and controls only. Article text updates do not require
  // another whole-document text walk or repeated observers.
  new MutationObserver(function (records) {
    if (scheduled && fullSyncRequested) return;
    if (waitingForAI) {
      if (!waitingForAI.isConnected) schedule();
      return;
    }
    if (records.some(discoverAddedControls)) schedule();
    else if (dirtyRoots.size || dirtyElements.size) queueSync();
  }).observe(document.documentElement, { childList:true, subtree:true });
  window.addEventListener('load', schedule);
  window.addEventListener('pageshow', schedule);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseBindingChecks();
    else if (pendingBindings.size && !bindingRetry) checkPendingBindings();
  });
  document.addEventListener('astro:page-load', schedule);
  document.addEventListener('fern:island-hydrated', schedule);
  schedule();
}

if (window.__sixmmDocsHost) startInterface();
else window.addEventListener('sixmm:host-ready', startInterface, { once: true });
