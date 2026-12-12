var localeLabels = {};
var localeOrder = locales.map(function (locale) {
  localeLabels[locale.code] = locale.label;
  return locale.code;
});
var syncScheduled = false;
var mobileLocaleDialog = null;
var mobileLocaleTrigger = null;

window.__sixmmDocsLocales = locales;
var { currentRoute, localizedPath, localeForPathname, navigateDocsLocale, navigateDocsTheme } =
  createHostNavigation(locales);
var { tuneStaticSidebarPrefetch, tuneAddedSidebarLinks } = createSidebarPrefetch();

function menuLabels(locale) {
  return interfaceLabels[locale] || interfaceLabels[""];
}

function inferOptionLocale(option, labelElement) {
  var label = (labelElement ? labelElement.textContent : option.textContent)
    .trim()
    .replace(/\s+/g, " ");
  var byLabel = locales.find(function (locale) {
    return locale.label === label;
  });
  if (byLabel) return byLabel.code;

  if (!option.href) return null;
  var pathname = new URL(option.href, window.location.origin).pathname;
  var pathnameLocale = localeForPathname(pathname);
  if (pathnameLocale) return pathnameLocale;

  return label === localeLabels[""] ? "" : null;
}

function syncLocaleMenu(menu, route) {
  var group = menu.querySelector(".fern-language-selector-radio-group");
  if (!group) return;

  var options = group.querySelectorAll('[role="menuitemradio"]');
  var inLocaleOrder = true;
  options.forEach(function (option, index) {
    var label = option.querySelector(".fern-language-dropdown-item-label");
    var locale = option.dataset.sixmmLocale;
    if (locale === undefined) {
      locale = inferOptionLocale(option, label);
      if (locale !== null) option.dataset.sixmmLocale = locale;
    }
    if (locale !== localeOrder[index]) inLocaleOrder = false;
    if (locale === null) return;

    var selected = route.locale === locale;
    setAttributeIfChanged(option, "href", localizedPath(locale, route.pagePath));
    setAttributeIfChanged(option, "data-state", selected ? "checked" : "unchecked");
    setAttributeIfChanged(option, "aria-checked", selected ? "true" : "false");
    setTextIfChanged(label, localeLabels[locale]);
  });
  if (inLocaleOrder) return;

  var byLocale = {};
  options.forEach(function (option) {
    var locale = option.dataset.sixmmLocale;
    if (locale !== undefined) byLocale[locale] = option;
  });
  var ordered = localeOrder
    .map(function (locale) {
      return byLocale[locale];
    })
    .filter(Boolean);
  // Unknown and duplicate options keep their relative order after known locales.
  if (ordered.length < options.length) {
    var known = new Set(ordered);
    options.forEach(function (option) {
      if (!known.has(option)) ordered.push(option);
    });
  }
  var alreadyOrdered =
    ordered.length === options.length &&
    ordered.every(function (option, index) {
      return option === options[index];
    });
  if (!alreadyOrdered) {
    ordered.forEach(function (option) {
      group.appendChild(option);
    });
  }
}

function guardLocaleMenu(menu) {
  if (menu.dataset.sixmmLocaleGuard === "true") return;
  menu.dataset.sixmmLocaleGuard = "true";
  menu.addEventListener(
    "click",
    function (event) {
      var option =
        event.target && event.target.closest
          ? event.target.closest('[role="menuitemradio"][data-sixmm-locale]')
          : null;
      if (
        !option ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      menu.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      navigateDocsLocale(option.dataset.sixmmLocale);
    },
    true,
  );
}

function isMobileViewport() {
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(max-width: 1023px)").matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth <= 1023;
}

function closeMobileLocaleDialog(restoreFocus) {
  if (!mobileLocaleDialog) return;
  var dialog = mobileLocaleDialog;
  var trigger = mobileLocaleTrigger;
  mobileLocaleDialog = null;
  mobileLocaleTrigger = null;
  dialog.remove();
  document.documentElement.classList.remove(
    "sixmm-mobile-language-dialog-open",
  );
  if (
    restoreFocus !== false &&
    trigger &&
    trigger.isConnected &&
    isMobileViewport()
  ) {
    trigger.focus({ preventScroll: true });
  }
}

function mobileCloseButton(className, label) {
  var button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", closeMobileLocaleDialog);
  return button;
}

function selectMobileLocale(event) {
  var locale = event.currentTarget.dataset.sixmmLocale;
  closeMobileLocaleDialog(false);
  navigateDocsLocale(locale);
}

function openMobileLocaleDialog(trigger) {
  if (mobileLocaleDialog) return;

  var route = currentRoute();
  var labels = menuLabels(route.locale);
  var root = document.createElement("div");
  root.className = "sixmm-mobile-language-dialog";
  root.dataset.sixmmLocale = route.locale;

  var backdrop = mobileCloseButton("sixmm-mobile-language-dialog-backdrop", labels.closeLanguage);

  var panel = document.createElement("div");
  panel.className = "sixmm-mobile-language-dialog-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "sixmm-mobile-language-title");

  var header = document.createElement("div");
  header.className = "sixmm-mobile-language-dialog-header";

  var heading = document.createElement("h2");
  heading.id = "sixmm-mobile-language-title";
  heading.textContent = labels.chooseLanguage;

  var closeButton = mobileCloseButton("sixmm-mobile-language-dialog-close", labels.closeLanguage);
  closeButton.textContent = "×";

  var options = document.createElement("div");
  options.className = "sixmm-mobile-language-dialog-options";

  locales.forEach(function (locale) {
    var option = document.createElement("button");
    option.type = "button";
    option.className = "sixmm-mobile-language-dialog-option";
    option.dataset.sixmmLocale = locale.code;
    option.textContent = locale.label;
    if (route.locale === locale.code) {
      option.dataset.state = "checked";
      option.setAttribute("aria-current", "true");
    }
    option.addEventListener("click", selectMobileLocale);
    options.appendChild(option);
  });

  header.appendChild(heading);
  header.appendChild(closeButton);
  panel.appendChild(header);
  panel.appendChild(options);
  root.appendChild(backdrop);
  root.appendChild(panel);
  root.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMobileLocaleDialog();
      return;
    }
    if (event.key === "Tab") {
      var focusable = panel.querySelectorAll('button:not([disabled])');
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  mobileLocaleTrigger = trigger;
  mobileLocaleDialog = root;
  document.documentElement.classList.add(
    "sixmm-mobile-language-dialog-open",
  );
  document.body.appendChild(root);
  closeButton.focus({ preventScroll: true });
}

function guardMobileLocaleTrigger(selector) {
  if (selector.dataset.sixmmMobileLocaleGuard === "true") return;
  selector.dataset.sixmmMobileLocaleGuard = "true";

  selector.addEventListener(
    "pointerdown",
    function (event) {
      if (!isMobileViewport()) return;
      event.stopImmediatePropagation();
    },
    true,
  );
  selector.addEventListener(
    "click",
    function (event) {
      if (!isMobileViewport()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openMobileLocaleDialog(selector);
    },
    true,
  );
}

function enhanceLocaleMenus(route, labels) {
  document.querySelectorAll(".fern-language-dropdown-content").forEach(function (menu) {
    var heading;
    if (menu.classList.contains("sixmm-language-menu-enhanced")) {
      heading = menu.querySelector(".sixmm-native-language-heading");
    } else {
      menu.classList.add("sixmm-language-menu-enhanced");
      heading = document.createElement("div");
      heading.className = "sixmm-native-language-heading";
      menu.insertBefore(heading, menu.firstChild);
    }
    setTextIfChanged(heading, labels.chooseLanguage);
    setAttributeIfChanged(menu, "aria-label", labels.chooseLanguage);
    guardLocaleMenu(menu);
    syncLocaleMenu(menu, route);
  });
}

function ensureControlClass(element, name) {
  if (!element.classList.contains(name)) element.classList.add(name);
}

function enhanceSettingsControls(route, labels) {
  var currentLabel = localeLabels[route.locale] || localeLabels[""];

  document.querySelectorAll(
    'button[aria-label="Open menu"], button[aria-label="Close menu"]',
  ).forEach(function (menuButton) {
    if (!isHydratedControl(menuButton)) return;
    ensureControlClass(menuButton, "sixmm-mobile-menu-trigger");
  });

  document.querySelectorAll(".fern-language-selector").forEach(
    function (selector) {
      if (!isHydratedControl(selector)) return;
      guardMobileLocaleTrigger(selector);
      setAttributeIfChanged(selector, "aria-label", labels.chooseLanguage);
      selector.removeAttribute("title");
      var visibleLabel = selector.querySelector(
        ".language-dropdown-trigger .truncate",
      );
      setTextIfChanged(visibleLabel, currentLabel);

      var parent = selector.parentElement;
      var themeButton = selector.nextElementSibling;
      if (
        !parent ||
        !themeButton ||
        themeButton.tagName !== "BUTTON" ||
        !themeButton.querySelector(
          "svg.lucide-sun, svg.lucide-moon, svg.lucide-monitor",
        )
      ) {
        return;
      }

      ensureControlClass(themeButton, "sixmm-theme-trigger");
      if (
        parent.tagName === "DIV" &&
        parent.classList.contains("lg:hidden")
      ) {
        ensureControlClass(parent, "sixmm-mobile-settings-bar");
        ensureControlClass(themeButton, "sixmm-mobile-theme-trigger");
      }
      setAttributeIfChanged(themeButton,
        "aria-label",
        (themeButton.textContent || "").trim() || "Theme",
      );
      themeButton.removeAttribute("title");
    },
  );
}

function syncLocaleTabs(route) {
  if (
    mobileLocaleDialog &&
    (!isMobileViewport() ||
      mobileLocaleDialog.dataset.sixmmLocale !== route.locale)
  ) {
    closeMobileLocaleDialog(false);
  }
  var locale = route.locale || "en";
  if (document.documentElement.dataset.sixmmDocsLocale !== locale) {
    document.documentElement.dataset.sixmmDocsLocale = locale;
  }
}

window.__sixmmNavigateDocsLocale = navigateDocsLocale;
window.__sixmmNavigateDocsTheme = navigateDocsTheme;

function syncInterface() {
  syncScheduled = false;
  var route = currentRoute();
  var labels = menuLabels(route.locale);
  enhanceSettingsControls(route, labels);
  enhanceLocaleMenus(route, labels);
  syncLocaleTabs(route);
}
function isHydratedControl(element) {
  if (typeof element.closest !== "function") return true;
  var island = element.closest("astro-island");
  while (island) {
    if (!island.hasAttribute("data-fern-hydrated")) return false;
    island = island.parentElement && island.parentElement.closest("astro-island");
  }
  return true;
}

function scheduleSync() {
  if (syncScheduled) return;
  syncScheduled = true;
  window.requestAnimationFrame(syncInterface);
}

// This script loads before interactive content. Set the pathname-derived
// locale immediately so standalone navigation tabs never flash on first paint.
syncLocaleTabs(currentRoute());
var parsingSidebar = document.readyState === "loading";
tuneStaticSidebarPrefetch(document);
document.addEventListener("DOMContentLoaded", function () {
  parsingSidebar = false;
  tuneStaticSidebarPrefetch(document);
  scheduleSync();
});
document.addEventListener("astro:before-swap", function (event) {
  tuneStaticSidebarPrefetch(event.newDocument);
});
document.addEventListener("fern:island-hydrated", scheduleSync);
document.addEventListener("astro:page-load", scheduleSync);
function syncRestoredPage() {
  closeMobileLocaleDialog(false);
  scheduleSync();
}
window.addEventListener("pageshow", syncRestoredPage);
window.addEventListener("popstate", syncRestoredPage);
window.addEventListener("resize", function () {
  if (!isMobileViewport()) closeMobileLocaleDialog(false);
});
new MutationObserver(function (records) {
  if (parsingSidebar) tuneAddedSidebarLinks(records);
  // The queued frame reads all controls, including ones added before it runs.
  if (syncScheduled) return;
  var controls = '.fern-language-selector, .fern-language-dropdown-content, .sixmm-theme-trigger, .fern-header-mobile-menu-button';
  var lastTarget;
  if (records.some(function (record) {
    var target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (target && target !== lastTarget && target.closest(controls)) return true;
    lastTarget = target;
    return containsMatchingElement(record.addedNodes, controls);
  })) scheduleSync();
}).observe(document.documentElement, {
  childList: true,
  subtree: true,
});

if (document.readyState !== "loading") scheduleSync();
