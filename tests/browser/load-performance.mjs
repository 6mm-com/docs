import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { checkDocsDestination, frames } from './performance-metrics.mjs';

// Cold desktop loads of the public site; kept out of offline CI and regression.
const origin = 'https://docs.6mm.com';
const useWidgetHint = process.argv.includes('--widget-preconnect');
const paths = process.argv.slice(2).filter(arg => arg !== '--widget-preconnect');
if (!paths.length) paths.push('/zh-CN/', '/zh-CN/developer-api/rest-api/order');
const browser = await chromium.launch();
try {
  console.log(`Chromium ${browser.version()}, cold browser cache`);
  for (const path of paths) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin, 'Use a public docs path');
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    try {
      if (useWidgetHint) await page.addInitScript(() => {
        if (window !== window.top) return;
        function hint() {
          if (!document.head) return;
          observer.disconnect();
          const link = document.createElement('link');
          link.rel = 'preconnect';
          link.href = 'https://widget.chatvow.com';
          document.head.appendChild(link);
        }
        const observer = new MutationObserver(hint);
        observer.observe(document, { childList: true, subtree: true });
        hint();
      });
      const session = await page.context().newCDPSession(page);
      const requests = new Map();
      session.on('Network.requestWillBeSent', event => {
        const { requestId, request, initiator, type } = event;
        if (!/^https?:/.test(request.url)) return;
        requests.set(requestId, { url: request.url, type, initiator: initiator.stack?.callFrames[0]?.url || initiator.type });
      });
      session.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
        const request = requests.get(requestId);
        if (request) request.bytes = encodedDataLength;
      });
      session.on('Network.loadingFailed', ({ requestId, errorText, canceled }) => {
        const request = requests.get(requestId);
        if (request && !canceled) request.error ??= errorText;
      });
      session.on('Network.responseReceived', ({ requestId, response }) => {
        const request = requests.get(requestId);
        if (!request) return;
        if (response.status >= 400) request.error = 'HTTP ' + response.status;
        if (new URL(response.url).pathname !== '/widget/widget.js') return;
        const timing = response.timing;
        request.widgetTiming = {
          reused: response.connectionReused,
          connectMs: timing?.connectStart >= 0 ? Math.round(timing.connectEnd - timing.connectStart) : 0,
          headersMs: Math.round(timing?.receiveHeadersEnd || 0),
        };
      });
      await session.send('Network.enable');
      await session.send('Network.setCacheDisabled', { cacheDisabled: true });
      const response = await page.goto(url.href, { waitUntil: 'load' });
      assert.equal(response?.status(), 200);
      await frames(page, 90);
      checkDocsDestination(url, page.url());
      assert.ok(await page.locator('main article').first().isVisible(), 'Missing visible documentation article');
      const navigation = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const paint = performance.getEntriesByType('paint').find(entry => entry.name === 'first-contentful-paint');
        if (!Number.isFinite(paint?.startTime)) throw new Error('Missing first contentful paint');
        return {
          responseMs: Math.round(nav.responseStart), loadMs: Math.round(nav.loadEventEnd),
          fcpMs: Math.round(paint.startTime),
          eagerLinks: [...document.querySelectorAll('a[data-astro-prefetch="load"], a[data-astro-prefetch="viewport"]')]
            .map(link => link.pathname).slice(0, 10),
        };
      });
      const completed = [];
      const failures = [];
      const bytes = {}, summarize = ({ url, type, initiator, bytes }) => ({
        path: url.pathname, type, via: initiator.startsWith('https://') ? new URL(initiator).pathname : initiator, bytes,
      });
      for (const request of requests.values()) {
        const url = new URL(request.url);
        if (request.error) failures.push({ origin: url.origin, path: url.pathname, type: request.type, error: request.error });
        const key = `${url.hostname} ${request.type}`;
        bytes[key] = (bytes[key] || 0) + (request.bytes || 0);
        if (request.bytes > 0) completed.push({ ...request, url });
      }
      if (failures.length) console.warn('failed requests:', JSON.stringify(failures));
      assert.ok(!failures.some(entry => entry.origin === origin && ['Script', 'Stylesheet'].includes(entry.type)),
        'A same-origin script or stylesheet failed to load');
      console.log(path, JSON.stringify(navigation));
      console.log('transfer bytes:', JSON.stringify(bytes));
      const widget = completed.find(request => request.widgetTiming);
      if (widget) console.log(useWidgetHint ? 'widget (preconnect):' : 'widget:', JSON.stringify(widget.widgetTiming));
      console.log('largest:', JSON.stringify(completed.sort((a, b) => b.bytes - a.bytes).slice(0, 8).map(summarize)));
      const htmlFetches = completed.filter(({ url, type }) =>
        url.origin === origin && ['Fetch', 'Other'].includes(type) &&
        !/^\/(?:_astro|_fern-files|api)\b/.test(url.pathname)).map(summarize);
      console.log('same-origin HTML fetches:', JSON.stringify(htmlFetches));
      if (htmlFetches.length) {
        const links = await page.evaluate(({ html, paths }) => {
          const source = new DOMParser().parseFromString(html, 'text/html');
          const fetched = new Set(paths);
          return [...source.querySelectorAll('a[href]')].filter(link =>
            fetched.has(new URL(link.getAttribute('href'), location.href).pathname)).map(link => ({
            href: link.getAttribute('href'), prefetch: link.getAttribute('data-astro-prefetch'),
            area: ['#fern-sidebar-static', 'article', 'nav'].find(selector => link.closest(selector)),
            island: link.closest('astro-island')?.getAttribute('component-url'),
            card: link.classList.contains('fern-card'),
          }));
        }, { html: await response.text(), paths: htmlFetches.map(request => request.path) });
        console.log('server-rendered links:', JSON.stringify(links));
      }
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
