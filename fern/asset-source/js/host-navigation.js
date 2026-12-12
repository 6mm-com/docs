function createHostNavigation(locales) {
  var cancelLocaleWait = null;
  var themeNavigationId = 0;

  function waitForHostChange(ready, timeout, observe) {
    return new Promise(function (resolve) {
      if (ready()) { resolve(true); return; }
      var observer = new MutationObserver(check);
      var timer = window.setTimeout(cancel, timeout);
      var cleanup = observe(observer, check, cancel);

      function check() {
        if (ready()) finish(true);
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

  function localeForSegment(firstSegment) {
    var normalized = firstSegment.toLowerCase();
    var locale = locales.find(function (item) {
      return item.code && item.code.toLowerCase() === normalized;
    });
    return locale ? locale.code : "";
  }

  function localeForPathname(pathname) {
    return localeForSegment(firstPathSegment(pathname));
  }

  function currentRoute() {
    var path = window.location.pathname;
    if (!path.startsWith("/")) path = "/" + path;
    if (path.includes("//")) path = path.replace(/\/{2,}/g, "/");
    var locale = localeForPathname(path);
    if (locale) path = path.slice(locale.length + 1);
    if (path.endsWith("/")) path = path.slice(0, -1);
    return { locale: locale, pagePath: path || "/" };
  }

  function localizedPath(locale, pagePath) {
    if (pagePath === "/") return locale ? "/" + locale : "/";
    return (locale ? "/" + locale : "") + pagePath;
  }

  function currentArticle() {
    return typeof document.querySelector === "function" ? document.querySelector("main article") : null;
  }

  function pageContentChanged(previousArticle, previousText) {
    if (!previousArticle) return true;
    var article = currentArticle();
    // Swapping the article already proves the page changed. Only read the
    // whole text when Fern reuses the original article element.
    return article !== previousArticle || article.textContent !== previousText;
  }

  function waitForLocale(pathname, previousArticle, previousText) {
    function arrived() {
      return window.location.pathname === pathname && pageContentChanged(previousArticle, previousText);
    }

    return waitForHostChange(arrived, 15000, function (observer, check, cancel) {
      cancelLocaleWait = cancel;
      document.addEventListener("astro:page-load", check);
      // The native router normally signals the commit. The fallback watches
      // in-place text edits and direct replacements along the article's path,
      // not unrelated changes in the sidebar, widget or page attributes.
      if (previousArticle) {
        observer.observe(previousArticle, { childList: true, characterData: true, subtree: true });
        for (var ancestor = previousArticle.parentElement; ancestor; ancestor = ancestor.parentElement) {
          observer.observe(ancestor, { childList: true });
        }
      } else {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }

      return function () {
        if (cancelLocaleWait === cancel) cancelLocaleWait = null;
        document.removeEventListener("astro:page-load", check);
      };
    });
  }

  async function navigateDocsLocale(locale) {
    if (
      !locales.some(function (item) {
        return item.code === locale;
      })
    ) {
      return false;
    }
    var route = currentRoute();
    if (route.locale === locale) return true;

    if (cancelLocaleWait) cancelLocaleWait();
    var hash = window.location.hash;
    // Old shared links can still point at a translated alias. Navigate to the
    // canonical section so changing languages preserves that chapter.
    if (hash && typeof document.getElementById === "function") {
      try {
        var anchor = document.getElementById(decodeURIComponent(hash.slice(1)));
        var canonical = anchor && (anchor.dataset.sixmmAnchorTarget || anchor.dataset.sixmmCanonicalAnchor);
        if (!canonical && anchor && anchor.previousElementSibling) {
          var marker = anchor.previousElementSibling;
          canonical = marker.dataset.sixmmAnchorTarget || marker.dataset.sixmmCanonicalAnchor;
        }
        if (canonical) hash = "#" + canonical;
      } catch (error) { /* Preserve malformed incoming fragments verbatim. */ }
    }
    var targetUrl =
      localizedPath(locale, route.pagePath) +
      window.location.search + hash;
    var pathname = new URL(targetUrl, window.location.origin).pathname;
    var previousArticle = currentArticle();
    var previousText = previousArticle ? previousArticle.textContent : "";

    // Use Fern's Astro router so the retained support iframe and its current
    // conversation survive a locale change. Hydration guards below keep our
    // UI enhancements from altering incoming server markup before React mounts.
    var link = document.createElement("a");
    link.href = targetUrl;
    link.hidden = true;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
    }
    return waitForLocale(pathname, previousArticle, previousText);
  }

  async function navigateDocsTheme(theme) {
    if (theme !== "light" && theme !== "dark") return false;
    if (readTheme(document.documentElement) === theme) return true;

    var navigationId = ++themeNavigationId;
    var previousTheme;
    try {
      previousTheme = window.localStorage.getItem("theme");
      window.localStorage.setItem("theme", theme);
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
    } catch (error) {
      return false;
    }

    var changed = await waitForHostChange(function () {
      return readTheme(document.documentElement) === theme;
    }, 2500, function (observer) {
      observer.observe(document.documentElement, { attributeFilter: ["class", "data-theme"] });
    });
    return navigationId === themeNavigationId && changed;
  }

  return { currentRoute, localizedPath, localeForPathname, navigateDocsLocale, navigateDocsTheme };
}
