/* Generated from fern/asset-source/support by npm run assets:build. */
(function () {
  if (window.__sixmmSupportWidgetLoader) return;
  window.__sixmmSupportWidgetLoader = true;

  function labels0(v) { return {"open":v[0],"contact":v[1],"loading":v[2],"error":v[3],"retry":v[4],"close":v[5]}; }
  var supportLabels = {
    "en": labels0(["Open customer support","Contact support","Loading customer support…","Customer support is taking longer to load. Check your connection and try again.","Retry","Close"]),
    "ja": labels0(["カスタマーサポートを開く","お問い合わせ","サポートを読み込み中…","読み込みに時間がかかっています。接続を確認して再試行してください。","再試行","閉じる"]),
    "ru": labels0(["Открыть поддержку","Связаться с поддержкой","Загрузка поддержки…","Загрузка поддержки занимает больше времени. Проверьте соединение и повторите попытку.","Повторить","Закрыть"]),
    "es-419": labels0(["Abrir atención al cliente","Contactar con soporte","Cargando atención al cliente…","La carga está tardando más de lo esperado. Revisa tu conexión e inténtalo de nuevo.","Reintentar","Cerrar"]),
    "it": labels0(["Apri assistenza clienti","Contatta il supporto","Caricamento assistenza clienti…","Il caricamento richiede più tempo. Controlla la connessione e riprova.","Riprova","Chiudi"]),
    "fr": labels0(["Ouvrir le support client","Contacter le support","Chargement du support client…","Le chargement prend plus de temps. Vérifiez votre connexion et réessayez.","Réessayer","Fermer"]),
    "de": labels0(["Kundensupport öffnen","Support kontaktieren","Kundensupport wird geladen…","Das Laden dauert länger. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.","Erneut versuchen","Schließen"]),
    "zh-CN": labels0(["打开在线客服","联系支持","正在加载在线客服…","客服加载时间较长，请检查网络后重试。","重试","关闭"]),
    "zh-TW": labels0(["開啟線上客服","聯絡支援","正在載入線上客服…","客服載入時間較長，請檢查網路後重試。","重試","關閉"]),
    "pt-BR": labels0(["Abrir atendimento ao cliente","Contatar o suporte","Carregando atendimento ao cliente…","O carregamento está demorando mais. Verifique sua conexão e tente novamente.","Tentar novamente","Fechar"]),
    "id": labels0(["Buka layanan pelanggan","Hubungi dukungan","Memuat layanan pelanggan…","Pemuatan memerlukan waktu lebih lama. Periksa koneksi Anda dan coba lagi.","Coba lagi","Tutup"]),
    "pl": labels0(["Otwórz obsługę klienta","Kontakt z pomocą","Ładowanie obsługi klienta…","Ładowanie trwa dłużej. Sprawdź połączenie i spróbuj ponownie.","Spróbuj ponownie","Zamknij"]),
    "vi": labels0(["Mở hỗ trợ khách hàng","Liên hệ hỗ trợ","Đang tải hỗ trợ khách hàng…","Quá trình tải mất nhiều thời gian hơn. Kiểm tra kết nối và thử lại.","Thử lại","Đóng"]),
    "uk": labels0(["Відкрити підтримку","Зв’язатися з підтримкою","Завантаження підтримки…","Завантаження триває довше. Перевірте з’єднання та спробуйте ще раз.","Спробувати ще раз","Закрити"]),
    "pt-PT": labels0(["Abrir apoio ao cliente","Contactar o apoio","A carregar apoio ao cliente…","O carregamento está a demorar mais. Verifique a ligação e tente novamente.","Tentar novamente","Fechar"]),
    "es-ES": labels0(["Abrir atención al cliente","Contactar con soporte","Cargando atención al cliente…","La carga está tardando más de lo esperado. Comprueba tu conexión e inténtalo de nuevo.","Reintentar","Cerrar"]),
    "tr": labels0(["Müşteri desteğini aç","Destekle iletişime geç","Müşteri desteği yükleniyor…","Yükleme daha uzun sürüyor. Bağlantınızı kontrol edip tekrar deneyin.","Tekrar dene","Kapat"]),
    "ko": labels0(["고객 지원 열기","고객 지원 문의","고객 지원 로딩 중…","로딩이 지연되고 있습니다. 연결을 확인하고 다시 시도하세요.","다시 시도","닫기"]),
    "el": labels0(["Άνοιγμα υποστήριξης πελατών","Επικοινωνία με υποστήριξη","Φόρτωση υποστήριξης πελατών…","Η φόρτωση καθυστερεί. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.","Δοκιμή ξανά","Κλείσιμο"]),
    "ar": labels0(["فتح دعم العملاء","تواصل مع الدعم","جارٍ تحميل دعم العملاء…","يستغرق التحميل وقتًا أطول. تحقق من اتصالك وحاول مرة أخرى.","إعادة المحاولة","إغلاق"]),
  };

  var WIDGET_SRC = 'https://widget.chatvow.com/widget/widget.js';
  // Public SaaS tenant identifier, not a signing secret.
  var APP_KEY = 'app_-ofLSy2QTO0xAI4pkAiQ3Jch';
  var locales = window.__sixmmDocsLocales || [];
  var host = window.__sixmmDocsHost;
  var widgetLanguages = new Map();
  var widgetLanguageRoutes = new Map();
  locales.forEach(function (locale) {
    if (locale.code && !widgetLanguages.has(locale.code)) {
      widgetLanguages.set(locale.code, locale.widget || locale.code);
    }
    (locale.aliases || [locale.widget || locale.code]).forEach(function (alias) {
      widgetLanguageRoutes.set(String(alias).toLowerCase(), locale.code);
    });
  });
  var lastWidgetLanguage = null;
  var lastTheme = null;
  var pendingWidgetNavigation = null;
  var pendingWidgetTheme = null;
  var retainedWidgetNodes = [];
  var retainedModalStyles = null;
  var supportFrame = null;
  var supportStatus = null;
  var supportMessage = null;
  var supportRetry = null;
  var supportClose = null;
  var supportFrameReady = false;
  var supportFrameFailed = false;
  var supportDeadline = null;
  var sdkDeadline = null;
  var sdkFailed = false;
  var sdkFallback = null;
  var modalProperties = ['overflow', 'position', 'top', 'left', 'right', 'width', 'background', 'padding-right'];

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

  function routeForWidgetLanguage(lang) {
    var normalized = typeof lang === 'string'
      ? lang.trim().replace(/_/g, '-').toLowerCase()
      : '';
    return widgetLanguageRoutes.get(normalized) || '';
  }

  function currentSegment() {
    return host.firstPathSegment(window.location.pathname);
  }

  function currentDocsLocale() {
    var code = currentSegment();
    return widgetLanguages.has(code) ? code : '';
  }

  function currentLang() {
    return widgetLanguages.get(currentSegment()) || 'en';
  }

  function currentTheme() {
    return host.readTheme(document.documentElement);
  }

  function currentAccentColor() {
    var value = window.getComputedStyle(document.documentElement).getPropertyValue('--sixmm-accent');
    return (value || '').trim() || '#00ffda';
  }

  function callWidget(method, value) {
    if (!window.CSWidget || typeof window.CSWidget[method] !== 'function') return false;
    window.CSWidget[method](value);
    return true;
  }

  // Each setting has its own timer. A forced update stays forced until the SDK
  // accepts it, even when a later host event replaces the scheduled retry.
  function createWidgetSync(update) {
    var timer = null;
    var retryForce = false;
    return function sync(retries, force) {
      force = force || retryForce;
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      retryForce = false;
      if (!update(force) && retries > 0) {
        retryForce = force;
        timer = window.setTimeout(function () {
          timer = null;
          sync(retries - 1, force);
        }, 100);
      }
    };
  }

  var syncWidgetLanguageFromHost = createWidgetSync(function (force) {
    var language = currentLang();
    if (!force && language === lastWidgetLanguage) return true;
    if (!callWidget('setLang', language)) return false;
    lastWidgetLanguage = language;
    return true;
  });

  var syncWidgetThemeFromHost = createWidgetSync(function (force) {
    var theme = currentTheme();
    var fromWidget = pendingWidgetTheme === theme;
    pendingWidgetTheme = null;
    if (!fromWidget && (force || theme !== lastTheme) && !callWidget('setTheme', theme)) return false;
    lastTheme = theme;
    return true;
  });

  function confirmPendingWidgetDocsNavigation() {
    var request = pendingWidgetNavigation;
    if (request && request.resolved && request.route === currentDocsLocale()) pendingWidgetNavigation = null;
  }

  function switchHostLanguage(lang) {
    var route = routeForWidgetLanguage(lang);
    var request = { route, resolved: false };
    var language = widgetLanguages.get(route);

    if (language) lastWidgetLanguage = language;
    pendingWidgetNavigation = request;

    function finish(success) {
      // A later request may target the same locale after an intervening switch.
      if (pendingWidgetNavigation !== request) return;
      if (!success) {
        pendingWidgetNavigation = null;
        return;
      }
      request.resolved = true;
      confirmPendingWidgetDocsNavigation();
    }

    if (typeof window.__sixmmNavigateDocsLocale !== 'function') {
      pendingWidgetNavigation = null;
      return;
    }
    var navigation;
    try {
      navigation = window.__sixmmNavigateDocsLocale(route);
    } catch (error) {
      finish(false);
      return;
    }
    Promise.resolve(navigation).then(finish, function () { finish(false); });
  }

  function onWidgetLanguageChange(event) {
    var language = event && event.detail ? event.detail.lang : '';
    switchHostLanguage(language);
  }

  function onWidgetThemeChange(event) {
    var theme = event && event.detail ? event.detail.theme : '';
    if (theme !== 'light' && theme !== 'dark') return;
    pendingWidgetTheme = theme;

    if (typeof window.__sixmmNavigateDocsTheme === 'function') {
      Promise.resolve(window.__sixmmNavigateDocsTheme(theme)).then(function (success) {
        if (pendingWidgetTheme === theme) {
          pendingWidgetTheme = null;
          if (success) lastTheme = theme;
        }
      });
    } else {
      pendingWidgetTheme = null;
    }
  }

  function clearSdkDeadline() {
    if (sdkDeadline !== null) window.clearTimeout(sdkDeadline);
    sdkDeadline = null;
  }

  function removeSdkFallback() {
    clearSdkDeadline();
    if (sdkFallback) sdkFallback.element.remove();
    sdkFallback = null;
    sdkFailed = false;
  }

  // A slow script can still execute after its tag is removed. Only offer a
  // second request after onerror. Until then keep a direct support link.
  function showSdkFallback() {
    if (document.getElementById('cs-widget-bubble')) {
      removeSdkFallback();
      return;
    }
    if (!sdkFallback) {
      var element = document.createElement('div');
      element.className = 'sixmm-support-fallback';
      var link = document.createElement('a');
      element.appendChild(link);
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.addEventListener('click', function () {
        if (!sdkFailed) return;
        sdkFailed = false;
        retry.hidden = true;
        link.focus();
        loadWidget();
      });
      element.appendChild(retry);
      sdkFallback = { element: element, link: link, retry: retry };
    }
    var locale = currentDocsLocale();
    var labels = labelsForSupport(locale);
    var contact = sdkFallback.link;
    host.setAttributeIfChanged(contact, 'href', (locale ? '/' + locale : '') + '/resources/contact/support');
    host.setTextIfChanged(contact, labels.contact);
    var button = sdkFallback.retry;
    host.setTextIfChanged(button, labels.retry);
    if (button.hidden !== !sdkFailed) button.hidden = !sdkFailed;
    host.setAttributeIfChanged(button, 'aria-label', labels.retry + ' · ' + labels.open);
    if (!sdkFallback.element.isConnected) document.body.appendChild(sdkFallback.element);
  }

  function loadWidget() {
    if (document.querySelector('script[data-sixmm-support-widget="true"]')) return;

    var initialLang = currentLang();
    var initialTheme = currentTheme();
    var script = document.createElement('script');
    script.src = WIDGET_SRC;
    script.async = true;
    script.dataset.sixmmSupportWidget = 'true';
    // This script starts executing when appended. Astro must not execute the
    // retained SDK again after swapping pages, which would duplicate listeners.
    script.dataset.astroExec = '';
    script.dataset.lang = initialLang;
    script.dataset.theme = initialTheme;
    script.dataset.color = currentAccentColor();
    script.dataset.appKey = APP_KEY;
    script.onload = function () {
      // The host may have changed while widget.js was loading.
      syncWidgetLanguageFromHost(20, true);
      syncWidgetThemeFromHost(20, true);
      syncWidgetAccessibility();
    };
    script.onerror = function () {
      clearSdkDeadline();
      script.remove();
      sdkFailed = true;
      showSdkFallback();
    };
    sdkDeadline = window.setTimeout(function () {
      sdkDeadline = null;
      showSdkFallback();
    }, 12000);
    lastTheme = initialTheme;
    document.body.appendChild(script);
  }

  function syncHostNavigation() {
    if (pendingWidgetNavigation) { confirmPendingWidgetDocsNavigation(); return; }
    syncWidgetLanguageFromHost(20, false);
  }

  function boot() {
    window.addEventListener('message', onSupportFrameMessage);
    window.addEventListener('cs-widget-lang-change', onWidgetLanguageChange);
    window.addEventListener('cs-widget-theme-change', onWidgetThemeChange);
    document.addEventListener('astro:before-swap', prepareWidgetSwap);
    document.addEventListener('astro:page-load', restoreWidgetAfterSwap);

    window.addEventListener('popstate', syncHostNavigation);
    window.addEventListener('pageshow', syncHostNavigation);
    // The SDK mounts the controls asynchronously as direct body children.
    observeWidgetBody(document.body);
    // Initialize in the background on every fresh page load, so the iframe can
    // mount before the user opens support. Astro navigation retains this SDK.
    loadWidget();

    var observer = new MutationObserver(function () {
      syncWidgetThemeFromHost(20, false);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme']
    });

    document.addEventListener('astro:page-load', syncHostNavigation);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
