function createSidebarPrefetch() {
  var staticSidebarId = "fern-sidebar-static";
  var earlyPrefetchSelector = 'a[data-astro-prefetch="viewport"], a[data-astro-prefetch="load"]';

  function tunePrefetchLink(link) {
    // Leave React-owned links to the existing post-hydration bridge.
    if (!link.closest("astro-island")) link.setAttribute("data-astro-prefetch", "hover");
  }

  function tuneDescendants(root) {
    if (root.firstElementChild) root.querySelectorAll(earlyPrefetchSelector).forEach(tunePrefetchLink);
  }

  function tuneStaticSidebarPrefetch(root) {
    var sidebar = root && root.getElementById && root.getElementById(staticSidebarId);
    if (sidebar) tuneDescendants(sidebar);
  }

  function tuneAddedSidebarLinks(records) {
    var sidebar = document.getElementById(staticSidebarId);
    if (!sidebar) return;
    var added;
    for (var index = 0; index < records.length; index++) {
      var nodes = records[index].addedNodes;
      for (var offset = 0; offset < nodes.length; offset++) {
        var node = nodes[offset];
        if (node.nodeType !== 1 || (!node.firstElementChild && node.localName !== "a")) continue;
        // The parser may attach the entire sidebar (or a wrapper) in one batch.
        if (node === sidebar || node.contains(sidebar)) {
          tuneDescendants(sidebar);
          return;
        }
        if (!sidebar.contains(node)) continue;
        if (!added) added = new Set();
        added.add(node);
      }
    }
    if (!added) return;
    added.forEach(function (node) {
      // The same batch may report both a new branch and individual children.
      for (var parent = node.parentElement; parent !== sidebar; parent = parent.parentElement) {
        if (added.has(parent)) return;
      }
      if (node.matches(earlyPrefetchSelector)) tunePrefetchLink(node);
      tuneDescendants(node);
    });
  }

  // Fern registers viewport links before the next animation frame. Both
  // portals mount outside SSR islands, sometimes before their content arrives.
  function tunePortalPrefetch(record) {
    if (record.target === document.body) {
      record.addedNodes.forEach(function (node) {
        if (node.nodeType !== 1 || !node.hasAttribute("data-radix-popper-content-wrapper")) return;
        node.querySelectorAll('.fern-language-dropdown-content a.fern-language-dropdown-item[data-astro-prefetch="viewport"]')
          .forEach(tunePrefetchLink);
      });
      return;
    }
    var parent = record.target.parentElement;
    if (record.target.id !== "fern-sidebar" && (!parent || parent.id !== "fern-mobile-menu-portal")) return;
    var area = document.getElementById("fern-sidebar-mobile-scroll-area");
    if (!area || !area.closest("#fern-mobile-menu-portal")) return;
    // Scope the scan to a newly inserted mobile scroll area, never the desktop sidebar.
    if (Array.prototype.some.call(record.addedNodes, function (node) { return node.contains(area); })) {
      area.querySelectorAll('a.fern-sidebar-link[data-astro-prefetch="viewport"]').forEach(tunePrefetchLink);
    }
  }

  return { tuneStaticSidebarPrefetch, tuneAddedSidebarLinks, tunePortalPrefetch };
}
