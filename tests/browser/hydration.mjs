import assert from 'node:assert/strict';
import { readAsset } from './assets.mjs';

const guard = await readAsset('safari-hydration.js');
const origin = 'https://hydration-regression.test';

export async function verifyMobileRecovery(browser) {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1',
  });
  const url = origin + '/zh-TW/guide?source=test#section';
  let loads = 0;
  const errors = [];
  function serveRecoveryPage(route) {
    if (route.request().resourceType() !== 'document') return route.abort();
    loads++;
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html>
      <html lang="zh-TW"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
      <body><astro-island ssr renderer-url="/renderer.js" component-url="/CustomHeaderIsland.js"></astro-island></body></html>` });
  }
  try {
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', serveRecoveryPage);
    await page.clock.install();
    await page.goto(url);
    await page.addStyleTag({ content: await readAsset('styles.css') });
    await page.evaluate(() => {
      document.querySelector('astro-island').Component = function Header() {};
      Storage.prototype.setItem = () => {};
    });
    await page.addScriptTag({ content: guard });
    await page.clock.runFor(4200);
    assert.equal(loads, 1, 'An unverified write must not trigger an automatic reload');
    const button = page.locator('[role="alert"] button');
    assert.equal(await button.textContent(), '重新載入');
    await button.focus();
    await page.evaluate(() => {
      document.documentElement.lang = 'ar';
      document.documentElement.dir = 'rtl';
      document.dispatchEvent(new Event('astro:page-load'));
    });
    await page.clock.runFor(4200);
    assert.equal(await button.textContent(), 'إعادة تحميل');
    assert.ok(await button.evaluate(node => {
      const box = node.getBoundingClientRect();
      return document.activeElement === node && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    }));
    await Promise.all([page.waitForEvent('load'), button.tap()]);
    assert.equal(page.url(), url);
    assert.equal(loads, 2);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

// The native Astro retry precedes this event. Exercise only the extra
// WebKit recovery, with state that a document reload would discard.
export async function verifyMobileImportRecovery(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1',
  });
  const url = origin + '/guide?source=retry#section';
  const errors = [];
  let loads = 0;
  function serveRecoveryPage(route) {
    if (route.request().resourceType() !== 'document') return route.abort();
    loads++;
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><body>
      <input id="draft"><astro-island id="header" ssr renderer-url="/render.js"
        component-url="/CustomHeaderIsland.hash.js"></astro-island>
      <astro-island id="article" ssr renderer-url="/render.js" component-url="/Article.js"></astro-island>
    </body></html>` });
  }
  try {
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', serveRecoveryPage);
    await page.clock.install();
    await page.goto(url);
    await page.addScriptTag({ content: guard });
    await page.evaluate(() => {
      const draft = document.querySelector('#draft');
      draft.value = 'Unsaved';
      draft.focus();
      window.report = (island, message = 'Importing a module script failed.', componentUrl = island.getAttribute('component-url')) =>
        island.dispatchEvent(new CustomEvent('astro:hydration-error', {
          bubbles: true, cancelable: true, detail: { error: new TypeError(message), componentUrl },
        }));
      window.starts = 0;
      const header = document.getElementById('header');
      const article = document.getElementById('article');
      header.start = article.start = () => {
        starts++;
        return new Promise(resolve => { window.done = resolve; });
      };
      report(header, 'Render failed.');
      report(header, undefined, '/other.js');
      report(article);
    });
    const state = () => page.evaluate(() => ({
      starts, alert: !!document.querySelector('.sixmm-hydration-notice'),
      draft: document.activeElement === document.querySelector('#draft') && document.querySelector('#draft').value,
      budget: sessionStorage.getItem('sixmm:safari-hydration-reload'),
    }));
    const initial = { starts: 0, alert: false, draft: 'Unsaved', budget: null };
    await page.clock.runFor(5000);
    assert.deepEqual(await state(), initial);
    // A late import failure arrives after the first healthy-page check.
    assert.equal(await page.evaluate(() => report(document.getElementById('header'))), true);
    await page.clock.runFor(6000);
    assert.deepEqual(await state(), { ...initial, starts: 1 }, 'Slow retry stays pending');
    await page.evaluate(() => {
      const header = document.getElementById('header');
      header.removeAttribute('ssr');
      header.setAttribute('data-fern-hydrated', '');
      done();
      report(header);
      window.dispatchEvent(new Event('online'));
    });
    await page.clock.runFor(5000);
    assert.deepEqual(await state(), { ...initial, starts: 1 });
    let expectedStarts = 1;
    for (const mode of ['missing', 'throw', 'reject', 'repeat']) {
      await page.evaluate(mode => {
        const header = document.getElementById('header');
        const next = header.cloneNode(false);
        next.setAttribute('ssr', '');
        next.removeAttribute('data-fern-hydrated');
        header.replaceWith(next);
        if (mode !== 'missing') next.start = () => {
          starts++;
          if (mode === 'throw') throw new Error('Offline');
          if (mode === 'reject') return Promise.reject(new Error('Offline'));
          report(next);
        };
        report(next);
      }, mode);
      await page.clock.runFor(5000);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.clock.runFor(5000);
      if (mode !== 'missing') expectedStarts++;
      assert.deepEqual(await state(), { ...initial, starts: expectedStarts, alert: true }, mode);
      await page.evaluate(() => {
        document.getElementById('header').removeAttribute('ssr');
        document.dispatchEvent(new Event('fern:island-hydrated'));
      });
      assert.deepEqual(await state(), { ...initial, starts: expectedStarts });
    }
    assert.equal(page.url(), url);
    assert.equal(loads, 1);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

// Use native custom elements and ES modules; only the Astro island API is simulated.
export async function verifyNativeHydration(browser, { registration, safari }) {
  const page = await browser.newPage();
  const errors = [];
  const requests = [];
  const unexpectedRequests = [];
  function serveHydrationModule(route) {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    if (url.origin !== origin) {
      unexpectedRequests.push(url.href);
      return route.abort();
    }
    if (url.pathname === '/renderer.mjs') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.trace.push('renderer:start');
        await new Promise(resolve => { window.releaseRenderer = resolve; });
        window.trace.push('renderer:ready');
        export default function hydrate(island) {
          island.removeAttribute('ssr');
          island.setAttribute('data-fern-hydrated', '');
          window.trace.push('hydrated:' + island.id);
          document.dispatchEvent(new Event('fern:island-hydrated'));
        }`,
    });
    if (url.pathname === '/component.mjs') return route.fulfill({
      contentType: 'text/javascript',
      body: `window.trace.push('component:ready'); export default function Component() {}`,
    });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
  }
  try {
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10_000);
    await page.route('**/*', serveHydrationModule);
    await page.goto(origin);
    await page.evaluate(() => {
      window.trace = [];
      window.originalDefine = customElements.define;
      window.TestIsland = class extends HTMLElement {
        importWithRetry(url) { return import(url); }
        async start() {
          trace.push('start:' + this.id);
          const [component, renderer] = await Promise.all([
            this.importWithRetry(this.getAttribute('component-url')),
            this.importWithRetry(this.getAttribute('renderer-url')),
          ]);
          this.Component = component.default;
          this.hydrator = renderer.default;
          this.hydrator(this);
        }
        connectedCallback() { this.start(); }
      };
      window.originalStart = TestIsland.prototype.start;
    });
    const defineIsland = () => page.evaluate(() => customElements.define('astro-island', TestIsland));
    if (registration === 'before') await defineIsland();
    await page.addScriptTag({ content: guard });
    if (registration === 'after') await defineIsland();
    await page.evaluate(() => {
      for (const id of ['first', 'second']) {
        const island = document.createElement('astro-island');
        island.id = id;
        island.setAttribute('ssr', '');
        island.setAttribute('renderer-url', '/renderer.mjs');
        island.setAttribute('component-url', '/component.mjs');
        document.body.appendChild(island);
      }
    });
    await page.waitForFunction(() => typeof window.releaseRenderer === 'function');
    assert.equal(await page.locator('astro-island[data-fern-hydrated]').count(), 0);
    if (safari) assert.deepEqual(await page.evaluate(() => trace), ['renderer:start']);
    await page.evaluate(() => window.releaseRenderer());
    await page.waitForFunction(() => document.querySelectorAll('astro-island[data-fern-hydrated]').length === 2);
    const result = await page.evaluate(() => ({
      trace,
      defineRestored: customElements.define === originalDefine,
      startPatched: TestIsland.prototype.start !== originalStart,
      guardActive: window.__sixmmSafariHydrationGuard === true,
    }));
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpectedRequests, []);
    assert.equal(requests.filter(url => url === '/renderer.mjs').length, 1);
    assert.equal(result.trace.filter(event => event === 'renderer:ready').length, 1);
    // WebKit can request the component twice while evaluating its module only once.
    assert.equal(result.trace.filter(event => event === 'component:ready').length, 1);
    assert.equal(result.defineRestored, true);
    assert.equal(result.startPatched, safari);
    assert.equal(result.guardActive, safari);
    if (safari) {
      for (const event of ['start:first', 'start:second', 'component:ready']) {
        assert.ok(result.trace.indexOf('renderer:ready') < result.trace.indexOf(event));
      }
    }
  } finally {
    await page.close();
  }
}
