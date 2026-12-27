(function () {
  if (window.__sixmmCardEffects) return;
  window.__sixmmCardEffects = true;

  var languageGroups = ".sixmm-language-menu-enhanced .fern-language-selector-radio-group, .sixmm-mobile-language-dialog-options";
  var groupSelector = ".fern-card-group, .sixmm-stat-grid, .fern-layout-footer .fern-footer-nav, " + languageGroups;
  var cardSelector = ".fern-card, .sixmm-stat-grid > div";
  var footerCardSelector = ".fern-layout-footer .fern-footer-nav > a";
  var languageOptionSelector = ".sixmm-language-menu-enhanced .fern-language-dropdown-item, .sixmm-mobile-language-dialog-option";
  // Native menus acquire their enhanced class in the language script's next
  // frame, so discover their insertion before that class is present as well.
  var addedTargetSelector = "article .fern-card, article .sixmm-stat-grid > div, " + footerCardSelector + ", " + languageOptionSelector + ", .fern-language-dropdown-content";
  var registeredTargetSelector = ".sixmm-content-card, .sixmm-language-option-effect";
  var pointerSelector = registeredTargetSelector + ", " + groupSelector;
  var groups = new Map();
  var groupByCard = new Map();
  var hover = window.matchMedia("(hover: hover) and (pointer: fine)");
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var activeGroup = null;
  var hoveredCard = null;
  var pointer = null;
  var frame = 0;
  var scanFrame = 0;
  var observedBody = null;
  var bodyObserver = null;
  var measuredRects = [];
  var lastGlow = new WeakMap();
  var darkIntensity = "0.000";

  function enabled() {
    return hover.matches && !reducedMotion.matches && window.innerWidth > 768;
  }

  function dim(card) {
    var glow = lastGlow.get(card);
    if (!glow || glow.intensity === darkIntensity) return;
    card.style.setProperty("--sixmm-card-intensity", darkIntensity);
    glow.intensity = darkIntensity;
  }

  function reset() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pointer = null;
    measuredRects.length = 0;
    if (activeGroup && groups.has(activeGroup)) groups.get(activeGroup).forEach(dim);
    if (hoveredCard) hoveredCard.removeAttribute("data-sixmm-card-hovered");
    hoveredCard = null;
    activeGroup = null;
  }

  function register(card, effectClass) {
    if (groupByCard.has(card)) return;
    var group = card.closest(groupSelector) || card;
    groupByCard.set(card, group);
    var className = effectClass === "sixmm-language-option-effect" ? effectClass : "sixmm-content-card";
    if (!card.classList.contains(className)) card.classList.add(className);
    var cards = groups.get(group);
    if (!cards) groups.set(group, [card]);
    else cards.push(card);
  }

  function scan() {
    scanFrame = 0;
    // A moved card can stay connected while leaving its original group.
    // Rebuild membership from the same discovery pass, including nested articles.
    var previous = groupByCard;
    groupByCard = new Map();
    groups.clear();
    document.querySelectorAll("article").forEach(function (article) {
      article.querySelectorAll(cardSelector).forEach(function (card) {
        // Header, sidebar and search controls never become effect targets.
        if (card.closest("nav, aside, header, .fern-footer-nav")) return;
        register(card);
      });
    });
    // Only the footer's page-switching cards opt in; feedback and edit controls do not.
    document.querySelectorAll(footerCardSelector).forEach(register);
    document.querySelectorAll(languageOptionSelector).forEach(function (option) { register(option, "sixmm-language-option-effect"); });
    previous.forEach(function (group, card) {
      var current = groupByCard.get(card);
      if (current === group) return;
      if (current) dim(card);
      else {
        card.classList.remove("sixmm-content-card", "sixmm-language-option-effect");
        if (lastGlow.delete(card)) {
          card.style.removeProperty("--sixmm-card-x");
          card.style.removeProperty("--sixmm-card-y");
          card.style.removeProperty("--sixmm-card-intensity");
        }
      }
    });
    if (activeGroup && (!groups.has(activeGroup) ||
        (hoveredCard && groupByCard.get(hoveredCard) !== activeGroup))) reset();
  }

  function scheduleScan() {
    if (!scanFrame) scanFrame = requestAnimationFrame(scan);
  }

  function fadeEnded(event) {
    if (event.propertyName !== "opacity" || event.pseudoElement !== "::after") return;
    var glow = lastGlow.get(event.target);
    if (glow && glow.intensity === darkIntensity) glow.checkFade = true;
  }

  function render() {
    frame = 0;
    if (!pointer || !activeGroup || !enabled()) return;
    var glowRadius = activeGroup.matches(languageGroups) ? 160 : 300;
    var near = glowRadius * 0.5;
    var far = glowRadius * 0.75;
    var cards = groups.get(activeGroup) || [];
    // Measure the whole group before style writes can invalidate its geometry.
    measuredRects.length = cards.length;
    for (var index = 0; index < cards.length; index++) {
      var target = cards[index];
      measuredRects[index] = target.getBoundingClientRect();
      var state = lastGlow.get(target);
      if (state && state.checkFade) {
        // A previous transition can finish just as another starts. Confirm
        // that both layers are invisible in the existing read phase.
        state.checkFade = false;
        state.transparent = state.intensity === darkIntensity &&
          getComputedStyle(target, "::before").opacity === "0" &&
          getComputedStyle(target, "::after").opacity === "0";
      }
    }
    cards.forEach(function (card, index) {
      var rect = measuredRects[index];
      if (!rect.width || !rect.height) return;
      var x = pointer.x - rect.left;
      var y = pointer.y - rect.top;
      var distance = Math.hypot(x - rect.width / 2, y - rect.height / 2)
        - Math.max(rect.width, rect.height) / 2;
      // Only cards in the transition band need a new decimal string.
      var intensity = distance <= near ? "1.000" :
        distance >= far ? darkIntensity : ((far - distance) / (far - near)).toFixed(3);
      var glow = lastGlow.get(card);
      // Keep moving the gradient throughout its fade, then stop writing
      // coordinates until the card lights up again.
      if (intensity === darkIntensity && (!glow || glow.transparent)) return;
      if (!glow) {
        glow = {};
        lastGlow.set(card, glow);
      }
      glow.transparent = false;
      var style = card.style;
      // Compare card-relative positions so layout and hover motion still
      // update the gradient even when the pointer stays on the same axis.
      if (glow.x !== x) {
        style.setProperty("--sixmm-card-x", x + "px");
        glow.x = x;
      }
      if (glow.y !== y) {
        style.setProperty("--sixmm-card-y", y + "px");
        glow.y = y;
      }
      if (glow.intensity !== intensity) {
        style.setProperty("--sixmm-card-intensity", intensity);
        glow.intensity = intensity;
      }
    });
  }

  function move(event) {
    if (event.pointerType === "touch" || !enabled()) { if (activeGroup) reset(); return; }
    var target = event.target instanceof Element ? event.target.closest(pointerSelector) : null;
    var owner = target && groupByCard.get(target);
    var card = owner ? target : null;
    var group = owner || target;
    if (!group || !groups.has(group)) { if (activeGroup) reset(); return; }
    if (activeGroup !== group) { reset(); activeGroup = group; }
    if (hoveredCard !== card) {
      if (hoveredCard) hoveredCard.removeAttribute("data-sixmm-card-hovered");
      hoveredCard = card;
      if (card) card.setAttribute("data-sixmm-card-hovered", "true");
    }
    if (!pointer) pointer = {};
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!frame) frame = requestAnimationFrame(render);
  }

  function containsTarget(nodes, selector) {
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.nodeType !== 1) continue;
      if (node.matches(selector) || (node.firstElementChild && node.querySelector(selector))) return true;
    }
    return false;
  }

  function observeBody() {
    if (observedBody === document.body) return;
    if (bodyObserver) bodyObserver.disconnect();
    else bodyObserver = new MutationObserver(function (records) {
      // A queued scan already covers all changes up to the next frame.
      if (scanFrame) return;
      // Search results, support messages and ordinary article markup do not
      // change effect targets. Inspect only changed subtrees before scheduling
      // a full scan. Removed targets retain their effect class even after losing
      // the article/group ancestors needed by the discovery selectors.
      if (records.some(function (record) {
        return containsTarget(record.addedNodes, addedTargetSelector) ||
          containsTarget(record.removedNodes, registeredTargetSelector);
      })) {
        scheduleScan();
      }
    });
    observedBody = document.body;
    bodyObserver.observe(observedBody, { childList: true, subtree: true });
  }

  function start() {
    scan();
    observeBody();
    document.addEventListener("transitionend", fadeEnded);
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", reset, { passive: true });
    document.addEventListener("scroll", reset, { passive: true, capture: true });
    document.addEventListener("visibilitychange", function () { if (document.hidden) reset(); });
    document.addEventListener("astro:page-load", function () {
      observeBody();
      scheduleScan();
    });
    document.addEventListener("astro:before-swap", reset);
    window.addEventListener("blur", reset);
    window.addEventListener("resize", reset, { passive: true });
    hover.addEventListener("change", reset);
    reducedMotion.addEventListener("change", reset);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
