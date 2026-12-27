(function () {
  // Safari's older module loader can resolve concurrent imports before shared
  // top-level-await dependencies finish evaluating. Astro then receives an
  // undefined renderer and silently leaves its islands as inert server HTML.
  // Keep this workaround out of Chromium/Firefox and out of healthy islands.
  var ua = navigator.userAgent;
  if (!/AppleWebKit\//.test(ua) || !/Version\/[\d.]+.*Safari\//.test(ua) ||
      /Chrome|Chromium|CriOS|Edg|OPR|FxiOS|Firefox|Android/.test(ua)) return;
  if (window.__sixmmSafariHydrationGuard) return;
  window.__sixmmSafariHydrationGuard = true;

  // Start the shared renderer before component imports. Safari 26 can poison
  // the module graph when Astro imports both branches concurrently; retrying
  // the same cached namespace afterwards cannot repair its undefined exports.
  // Gate Astro's existing start method, retaining its props, slots and lifecycle.
  var rendererLoads = new Map();
  function prepareIslandClass(Island) {
    var prototype = Island && Island.prototype;
    if (!prototype || typeof prototype.start !== 'function' ||
        typeof prototype.importWithRetry !== 'function') return;
    var start = prototype.start;
    prototype.start = function () {
      var island = this;
      var args = arguments;
      var url = island.getAttribute('renderer-url');
      if (!url) return start.apply(island, args);
      var ready = rendererLoads.get(url);
      if (!ready) {
        // All islands wait for the same attempt. On failure, let Astro start
        // normally and allow the next attempt to load the renderer again.
        ready = Promise.resolve()
          .then(function () { return island.importWithRetry(url); })
          .catch(function () { rendererLoads.delete(url); });
        rendererLoads.set(url, ready);
      }
      return ready.then(function () {
        if (island.isConnected) return start.apply(island, args);
      });
    };
  }
  var registry = window.customElements;
  if (registry) {
    var Island = registry.get('astro-island');
    if (Island) prepareIslandClass(Island);
    else {
      var define = registry.define;
      var defineIsland = function (name, constructor) {
        if (name === 'astro-island') prepareIslandClass(constructor);
        var result = define.apply(this, arguments);
        if (name === 'astro-island' && registry.define === defineIsland) registry.define = define;
        return result;
      };
      registry.define = defineIsland;
    }
  }

  var reloadKey = 'sixmm:safari-hydration-reload';
  var reloadCooldown = 5 * 60 * 1000;
  var timer;
  var revision = 0;
  var retried = new WeakSet();
  var failedImports = new WeakSet();
  var watching = false;
  var notice;
  var noticeLang;
  var criticalSelector = 'astro-island[component-url*="CustomHeaderIsland"], ' +
    'astro-island[component-url*="HeaderContentIsland"], ' +
    'astro-island[component-url*="HeaderTabsIsland"]';

  function pending(island) {
    return island.isConnected && island.hasAttribute('ssr') &&
      !island.hasAttribute('data-fern-hydrated') && Boolean(island.getAttribute('renderer-url'));
  }

  function broken(island) {
    // Slow imports have no Component yet. Only an explicit failed import
    // distinguishes them from headers that have exhausted Astro's retry.
    return pending(island) && (failedImports.has(island) ||
      (Boolean(island.Component) && island.hydrator === undefined));
  }

  function importFailed(island) {
    if (!pending(island) || failedImports.has(island)) return;
    failedImports.add(island);
    if (!watching || document.hidden || document.readyState !== 'complete') return;
    if (retried.has(island)) showNotice();
    else schedule();
  }

  document.addEventListener('astro:hydration-error', function (event) {
    var island = event.target;
    var detail = event.detail;
    var error = detail && detail.error;
    // WebKit reports this specific TypeError after native module loading
    // fails. A render exception, user callback or slow request must not retry.
    if (!(error instanceof TypeError) || error.message !== 'Importing a module script failed.' ||
        !island || !island.matches || !island.matches(criticalSelector) ||
        detail.componentUrl !== island.getAttribute('component-url')) return;
    importFailed(island);
  });

  function criticalFailure() {
    return Array.prototype.some.call(document.querySelectorAll(criticalSelector), broken);
  }

  function removeNotice() {
    if (notice) notice.remove();
    notice = null;
  }

  // Recovery must still work if the rest of the interface never loads.
  function recoveryLabels(lang) {
    switch (lang.split('-')[0]) {
      case 'ja': return ['ページを操作できません。再読み込みしてください。', '再読み込み'];
      case 'ru': return ['Не удалось загрузить элементы управления. Обновите страницу.', 'Обновить'];
      case 'es': return ['No se pudieron cargar los controles. Vuelve a cargar la página.', 'Recargar'];
      case 'it': return ['Impossibile caricare i comandi. Ricarica la pagina.', 'Ricarica'];
      case 'fr': return ['Impossible de charger les commandes. Rechargez la page.', 'Recharger'];
      case 'de': return ['Die Bedienelemente konnten nicht geladen werden. Bitte laden Sie die Seite neu.', 'Neu laden'];
      case 'zh': return /^zh-(tw|hant|hk|mo)\b/.test(lang)
        ? ['頁面互動功能載入失敗，請重新載入後繼續。', '重新載入']
        : ['页面交互未能加载，请重新载入后继续。', '重新载入'];
      case 'pt': return lang === 'pt-br'
        ? ['Não foi possível carregar os controles. Recarregue a página.', 'Recarregar']
        : ['Não foi possível carregar os controlos. Recarregue a página.', 'Recarregar'];
      case 'id': return ['Kontrol halaman gagal dimuat. Muat ulang halaman untuk melanjutkan.', 'Muat ulang'];
      case 'pl': return ['Nie udało się wczytać elementów sterujących. Odśwież stronę.', 'Odśwież'];
      case 'vi': return ['Không tải được các nút điều khiển. Hãy tải lại trang để tiếp tục.', 'Tải lại'];
      case 'uk': return ['Не вдалося завантажити елементи керування. Оновіть сторінку.', 'Оновити'];
      case 'tr': return ['Sayfa denetimleri yüklenemedi. Devam etmek için sayfayı yenileyin.', 'Yenile'];
      case 'ko': return ['페이지 조작 기능을 불러오지 못했습니다. 페이지를 새로고침하세요.', '새로고침'];
      case 'el': return ['Δεν ήταν δυνατή η φόρτωση των στοιχείων ελέγχου. Ανανεώστε τη σελίδα.', 'Ανανέωση'];
      case 'ar': return ['تعذّر تحميل عناصر التحكم. أعد تحميل الصفحة للمتابعة.', 'إعادة تحميل'];
      default: return ['Page controls could not load. Reload to continue.', 'Reload page'];
    }
  }

  function showNotice() {
    var lang = document.documentElement.lang.toLowerCase();
    if (notice && notice.isConnected && noticeLang === lang) return;
    noticeLang = lang;
    var labels = recoveryLabels(lang);
    if (notice && notice.isConnected) {
      // Preserve keyboard focus on the native retry button across page swaps.
      notice.children[0].textContent = labels[0];
      notice.children[1].textContent = labels[1];
      return;
    }
    notice = document.createElement('div');
    notice.className = 'sixmm-hydration-notice';
    notice.setAttribute('role', 'alert');
    var message = document.createElement('span');
    message.textContent = labels[0];
    var retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = labels[1];
    // A native listener remains usable even when React has not mounted.
    retry.addEventListener('click', function () { window.location.reload(); });
    notice.appendChild(message);
    notice.appendChild(retry);
    document.body.appendChild(notice);
  }

  function recoverPage() {
    // A failed module request must never discard the current page's state.
    if (Array.prototype.some.call(document.querySelectorAll(criticalSelector), function (island) {
      return failedImports.has(island) && pending(island);
    })) {
      showNotice();
      return;
    }
    // Never create a reload loop. If storage is unavailable, require an
    // explicit retry instead of losing the budget on the next document.
    try {
      var now = Date.now();
      var storage = window.sessionStorage;
      var previous = Number(storage.getItem(reloadKey));
      if (previous && now - previous < reloadCooldown) {
        showNotice();
        return;
      }
      // Some storage shims accept writes without persisting them.
      var stamp = String(now);
      storage.setItem(reloadKey, stamp);
      if (storage.getItem(reloadKey) !== stamp) {
        showNotice();
        return;
      }
    } catch (error) {
      showNotice();
      return;
    }
    window.location.reload();
  }

  function needsRecovery() {
    if (!criticalFailure()) {
      removeNotice();
      return false;
    }
    if (navigator.onLine === false) {
      showNotice();
      return false;
    }
    return true;
  }

  function check() {
    timer = null;
    if (document.readyState !== 'complete' || document.hidden || !needsRecovery()) return;
    var currentRevision = revision;
    var currentUrl = window.location.href;
    // Retry through Astro's own loader, preserving its props/slots and normal
    // hydration lifecycle. Do not replace DOM, React handlers or module URLs.
    document.querySelectorAll('astro-island[ssr]').forEach(function (island) {
      if (!broken(island) || retried.has(island) || typeof island.start !== 'function') return;
      retried.add(island);
      // A pending retry can outlast the verification delay. Wait for an
      // actual failure before offering a manual reload.
      var retryImport = failedImports.delete(island);
      function failed() { if (retryImport) importFailed(island); }
      try {
        Promise.resolve(island.start()).catch(failed);
      } catch (error) { failed(); }
    });
    timer = window.setTimeout(function () {
      timer = null;
      if (revision !== currentRevision || window.location.href !== currentUrl || document.hidden) return;
      if (needsRecovery()) recoverPage();
    }, 1500);
  }

  function cancel() {
    watching = false;
    revision += 1;
    window.clearTimeout(timer);
    timer = null;
  }

  function schedule() {
    cancel();
    watching = true;
    timer = window.setTimeout(check, 2500);
  }

  window.addEventListener('load', schedule);
  window.addEventListener('pageshow', schedule);
  window.addEventListener('pagehide', cancel);
  window.addEventListener('online', schedule);
  document.addEventListener('astro:before-preparation', cancel);
  document.addEventListener('astro:page-load', schedule);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) cancel();
    else schedule();
  });
  document.addEventListener('fern:island-hydrated', function () {
    if (notice && !criticalFailure()) removeNotice();
  });
  if (document.readyState === 'complete') schedule();
})();
