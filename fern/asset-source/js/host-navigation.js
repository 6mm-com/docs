// The customer support guides keep two ordered questions directly under
// this shared section. Do not infer matches for other accordion groups.
function supportQuestionGroup(doc) {
  var marker = doc.querySelector('main article [data-sixmm-canonical-anchor="common-questions"]');
  var heading = marker && marker.nextElementSibling;
  var group = heading && heading.tagName === "H2" && heading.nextElementSibling;
  if (!group || !group.classList.contains("fern-accordion")) return;
  var items = group.children;
  if (items.length === 2 && items[0].matches("details.fern-accordion-item[id]") &&
      items[1].matches("details.fern-accordion-item[id]")) return items;
}

function createHostNavigation(locales) {
  var pendingLocaleWait = null;
  var pendingThemeWait = null;
  // Astro can still be fetching after the UI's 15-second wait has ended.
  // Only retain its signal and URL, never the old article or observer.
  var localeLoad = null;
  document.addEventListener("astro:after-swap", function () { localeLoad = null; });

  // A full navigation can freeze this page before its provider responds.
  // A restored page must not reuse those requests or their paused timers.
  window.addEventListener("pagehide", function (event) {
    localeLoad = null;
    if (pendingLocaleWait) pendingLocaleWait.cancel();
    if (pendingThemeWait) pendingThemeWait.cancel();
    if (!event.persisted) return;
    // A page in WebKit's back-forward cache can miss storage events.
    // Replay only a changed preference through Fern's theme provider.
    var previousTheme;
    try { previousTheme = window.localStorage.getItem("theme"); }
    catch (error) { return; }
    window.addEventListener("pageshow", function (show) {
      if (!show.persisted) return;
      try {
        var theme = window.localStorage.getItem("theme");
        if (theme !== previousTheme && (theme === "dark" || theme === "light" || theme === "system")) {
          notifyThemeChanged(previousTheme, theme);
        }
      } catch (error) { /* Storage can become unavailable while away. */ }
    }, { once: true });
  });

  function waitForHostChange(ready, timeout, observe) {
    return new Promise(function (resolve) {
      if (ready()) { resolve(true); return; }
      var observer = new MutationObserver(check);
      var timer = window.setTimeout(cancel, timeout);
      var cleanup = observe(observer, check, cancel);

      function check() {
        if (observer && ready(observer)) finish(true);
      }
      function cancel() { finish(false); }
      function finish(result) {
        if (!observer) return;
        observer.disconnect();
        observer = null;
        window.clearTimeout(timer);
        if (cleanup) cleanup();
        resolve(result);
      }
    });
  }

  function localeForPathname(pathname) {
    return matchLocale(rawPathSegment(pathname)) || "";
  }

  function currentRoute(pathname) {
    var path = pathname || window.location.pathname;
    if (!path.startsWith("/")) path = "/" + path;
    if (path.includes("//")) path = path.replace(/\/{2,}/g, "/");
    var locale = matchLocale(rawPathSegment(path));
    if (locale !== undefined) {
      // A percent-encoded locale may be longer than the decoded code.
      var end = path.indexOf("/", 1);
      path = end < 0 ? "" : path.slice(end);
    }
    if (path.endsWith("/")) path = path.slice(0, -1);
    return { locale: locale || "", pagePath: path || "/" };
  }

  function localizedPath(locale, pagePath) {
    if (pagePath === "/") return locale ? "/" + locale : "/";
    return (locale ? "/" + locale : "") + pagePath;
  }

  function currentArticle() {
    return typeof document.querySelector === "function" ? document.querySelector("main article") : null;
  }

  function pageContentChanged(previousArticle, previousText) {
    var article = currentArticle();
    if (!article) return false;
    // Swapping the article already proves the page changed. Only read the
    // whole text when Fern reuses the original article element.
    return article !== previousArticle || article.textContent !== previousText;
  }

  function waitForLocale(pathname, previousArticle, previousText, sourceUrl) {
    var request = { pathname: pathname, sourceUrl: sourceUrl };
    var watchingDocument = false;
    function watchReplacement(observer) {
      // A detached main can be replaced by an empty wrapper first. Its new
      // descendants are outside the original article's observation path.
      observer.observe(document.documentElement, { childList: true, subtree: true });
      watchingDocument = true;
    }
    function arrived(observer) {
      if (window.location.pathname === pathname && pageContentChanged(previousArticle, previousText)) return true;
      if (observer && !watchingDocument && previousArticle && previousArticle.isConnected === false) watchReplacement(observer);
      return false;
    }

    request.result = waitForHostChange(arrived, 15000, function (observer, check, cancel) {
      request.cancel = cancel;
      pendingLocaleWait = request;
      document.addEventListener("astro:page-load", check);
      // The native router normally signals the commit. The fallback watches
      // in-place text edits and direct replacements along the article's path,
      // not unrelated changes in the sidebar, widget or page attributes.
      if (previousArticle) {
        observer.observe(previousArticle, { childList: true, characterData: true, subtree: true });
        for (var ancestor = previousArticle.parentElement; ancestor; ancestor = ancestor.parentElement) {
          observer.observe(ancestor, { childList: true });
        }
      }
      if (!previousArticle || previousArticle.isConnected === false) watchReplacement(observer);

      return function () {
        if (pendingLocaleWait === request) pendingLocaleWait = null;
        document.removeEventListener("astro:page-load", check);
      };
    });
    return request.result;
  }

  // Resolve the source chapter once per menu update or navigation.
  function localeDestination(route) {
    var search = window.location.search;
    var relatedLocales;
    var relatedFallback;
    var hash = window.location.hash;
    var selectedQuestion;
    // Old shared links can still point at a translated alias. Navigate to the
    // canonical section so changing languages preserves that chapter.
    if (hash && typeof document.getElementById === "function") {
      try {
        var anchor = document.getElementById(decodeURIComponent(hash.slice(1)));
        var marker = anchor;
        var canonical = anchor && (anchor.dataset.sixmmAnchorTarget || anchor.dataset.sixmmCanonicalAnchor);
        if (!canonical && anchor && anchor.previousElementSibling) {
          marker = anchor.previousElementSibling;
          canonical = marker.dataset.sixmmAnchorTarget || marker.dataset.sixmmCanonicalAnchor;
        }
        // The question IDs are localized. A full navigation can still use
        // the shared section when no incoming Astro document is available.
        if (!canonical && anchor && anchor.tagName === "DETAILS" && route.pagePath.startsWith("/customer-support/")) {
          var items = supportQuestionGroup(document);
          if (items && (items[0] === anchor || items[1] === anchor)) {
            selectedQuestion = items[0] === anchor ? "0" : "1";
            canonical = "common-questions";
          }
        }
        // A related-pages bookmark may only exist in some translations.
        if (canonical === "localized-page-links" && marker.dataset.sixmmRelatedLocales) {
          relatedLocales = marker.dataset.sixmmRelatedLocales.split(" ");
          relatedFallback = marker.dataset.sixmmRelatedFallback ? "#" + marker.dataset.sixmmRelatedFallback : "";
        }
        if (canonical) hash = "#" + canonical;
      } catch (error) { /* Preserve malformed incoming fragments verbatim. */ }
    }
    return {
      selectedQuestion: selectedQuestion,
      href: function (locale) {
        var fragment = relatedLocales && !relatedLocales.includes(locale || "en") ? relatedFallback : hash;
        return localizedPath(locale, route.pagePath) + search + fragment;
      },
    };
  }

  // A same-page router navigation cancels the previous load. Keep the current
  // document, but allow the router to finish its own progress and lifecycle.
  function keepCurrentPage() {
    var link = document.createElement("a");
    link.href = window.location.pathname + window.location.search;
    link.hidden = true;
    link.dataset.astroHistory = "replace";
    function prepare(event) {
      if (event.sourceElement !== link) return;
      event.to = new URL(window.location.href);
      event.loader = function () {};
      document.addEventListener("astro:before-swap", keep, { capture: true, signal: event.signal });
    }
    function keep(event) {
      if (event.sourceElement !== link) return;
      document.removeEventListener("astro:before-swap", keep, true);
      event.stopImmediatePropagation();
      event.swap = function () {
        // All scripts belong to the retained document. Replacing even the
        // theme script in a live island would detach a node owned by React.
        for (var script of document.scripts) {
          if (script.dataset.astroExec === undefined) script.dataset.astroExec = "";
        }
        var x = window.scrollX, y = window.scrollY, active = document.activeElement;
        document.addEventListener("astro:after-swap", function () {
          window.scrollTo({ left: x, top: y, behavior: "instant" });
          if (active && active.isConnected && active !== document.activeElement) active.focus({ preventScroll: true });
        }, { once: true });
      };
    }
    document.body.appendChild(link);
    document.addEventListener("astro:before-preparation", prepare);
    try {
      link.click();
    } finally {
      document.removeEventListener("astro:before-preparation", prepare);
      link.remove();
    }
  }

  async function navigateDocsLocale(locale) {
    if (
      !locales.some(function (item) {
        return item.code === locale;
      })
    ) {
      return false;
    }
    // After a failed traversal the URL may already point at the language
    // explicitly chosen for the still visible article.
    var route = currentRoute(window.__sixmmDocsHost.localeRetryPath);
    var sourceUrl = window.location.href;
    if (pendingLocaleWait) {
      // A new TOC selection or query can change the target during a slow load.
      // Still share the wait if the URL changed to the requested locale first.
      if (pendingLocaleWait.pathname === localizedPath(locale, route.pagePath) &&
          (pendingLocaleWait.sourceUrl === sourceUrl || route.locale === locale)) return pendingLocaleWait.result;
      pendingLocaleWait.cancel();
    }
    if (route.locale === locale) {
      if (localeLoad && localeLoad.sourceUrl === sourceUrl && !localeLoad.signal.aborted) {
        localeLoad = null;
        keepCurrentPage();
      }
      return true;
    }

    var destination = localeDestination(route);
    var targetUrl = destination.href(locale);
    var pathname = new URL(targetUrl, window.location.origin).pathname;
    var previousArticle = currentArticle();
    var previousText = previousArticle ? previousArticle.textContent : "";

    // Use Fern's Astro router so the retained support iframe and its current
    // conversation survive a locale change. Hydration guards below keep our
    // UI enhancements from altering incoming server markup before React mounts.
    var link = document.createElement("a");
    link.href = targetUrl;
    link.hidden = true;
    if (destination.selectedQuestion) link.dataset.sixmmQuestion = destination.selectedQuestion;
    localeLoad = null;
    function track(event) {
      if (event.sourceElement === link && event.signal) localeLoad = { sourceUrl: sourceUrl, signal: event.signal };
    }
    document.body.appendChild(link);
    document.addEventListener("astro:before-preparation", track);
    try {
      link.click();
    } finally {
      document.removeEventListener("astro:before-preparation", track);
      link.remove();
    }
    return waitForLocale(pathname, previousArticle, previousText, sourceUrl);
  }

  function notifyThemeChanged(previousTheme, theme) {
    // Fern uses next-themes with its default "theme" storage key. Its
    // Provider listens for this cross-context event and applies the theme
    // through React state, independent of responsive menus or DOM controls.
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "theme",
        oldValue: previousTheme,
        newValue: theme,
        url: window.location.href,
      }),
    );
  }

  async function navigateDocsTheme(theme) {
    if (theme !== "light" && theme !== "dark") return false;
    var applied = !pendingThemeWait && readTheme(document.documentElement) === theme;
    if (pendingThemeWait) {
      if (pendingThemeWait.theme === theme) return pendingThemeWait.result;
      pendingThemeWait.cancel();
      // Reversing a pending change must also restore the stored preference,
      // even when the provider has not updated the DOM yet.
    }

    var previousTheme;
    try { previousTheme = window.localStorage.getItem("theme"); }
    catch (error) { return applied; }
    // A timed-out request can leave the opposite preference in storage
    // even when the page already matches the user's latest choice.
    if (applied && previousTheme !== (theme === "dark" ? "light" : "dark")) return true;
    try {
      window.localStorage.setItem("theme", theme);
      notifyThemeChanged(previousTheme, theme);
    } catch (error) {
      return false;
    }

    var request = { theme: theme };
    request.result = waitForHostChange(function () {
      return readTheme(document.documentElement) === theme;
    }, 2500, function (observer, check, cancel) {
      request.cancel = cancel;
      pendingThemeWait = request;
      observer.observe(document.documentElement, { attributeFilter: ["class", "data-theme"] });
      return function () {
        if (pendingThemeWait === request) pendingThemeWait = null;
      };
    });
    return request.result;
  }

  return { currentRoute, localeDestination, localeForPathname, navigateDocsLocale, navigateDocsTheme };
}
