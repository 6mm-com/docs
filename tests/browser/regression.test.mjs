import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { readAsset } from './assets.mjs';
import { chromium, webkit } from 'playwright';
import { flush, locales, origin, withDocument, withPage } from './fixture.mjs';
import { verifyMobileImportRecovery, verifyMobileRecovery, verifyNativeHydration } from './hydration.mjs';
import { checkDocsDestination, elapsedMs } from './performance-metrics.mjs';
import { readScopedTocCss, sampleTocMotion } from './toc.mjs';

test('performance probes verify the document after navigation', () => {
  const target = new URL('/zh-CN/guide/', origin);
  checkDocsDestination(target, origin + '/zh-CN/guide');
  assert.throws(() => checkDocsDestination(target, origin + '/zh-CN/404'), /Unexpected docs destination/);
  assert.throws(() => checkDocsDestination(target, 'https://other.invalid/zh-CN/guide/'), /Unexpected docs destination/);
});

test('performance probes reject incomplete or reset Chromium counters before computing medians', () => {
  const start = { taskMs: 2, scriptMs: 1, styleMs: 0.25, layoutMs: 0.5 };
  const end = { ...start, taskMs: 2.5 };
  assert.deepEqual(elapsedMs(start, end), { taskMs: 500, scriptMs: 0, styleMs: 0, layoutMs: 0 });
  assert.throws(() => elapsedMs({ ...start, scriptMs: null }, end), /ScriptDuration/);
  assert.throws(() => elapsedMs(start, { ...end, layoutMs: undefined }), /LayoutDuration/);
  assert.throws(() => elapsedMs(start, { ...end, styleMs: 0 }), /RecalcStyleDuration/);
});

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  describe(`${name}: documentation interactions`, () => {
    // Share one browser per engine, while keeping slow groups from consuming
    // the timeout of unrelated interactions on busy CI workers.
    let browser;
    const options = { timeout: 120_000 };
    before(async () => { browser = await engine.launch(); }, options);
    after(async () => { await browser?.close(); }, options);

    test('a touch tap reveals code actions without activating them or changing scroll', options, async () => {
      const page = await browser.newPage({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 840 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.setContent(`<meta name="viewport" content="width=device-width">
          <style>pre { overflow: auto } .actions { pointer-events: none; opacity: 0 }
            .actions:focus-within { pointer-events: auto; opacity: 1 }</style>
          <div class="fern-code-block"><pre tabindex="0"><span>${'sample '.repeat(30)}</span></pre>
            <div class="actions"><button class="fern-copy-button">Copy</button></div></div>
          <button id="outside">Outside</button>`);
        await page.addScriptTag({ content: await readAsset('language-modal.js') });
        const pre = page.locator('pre');
        const copy = page.locator('.fern-copy-button');
        await copy.evaluate(button => button.addEventListener('click', () => { button.textContent = 'Copied'; }));
        const shown = () => copy.evaluate(button => button.parentElement.matches(':focus-within'));
        await pre.click();
        assert.equal(await shown(), false);
        await pre.tap();
        assert.equal(await shown(), true);
        assert.equal(await copy.textContent(), 'Copy');
        await copy.tap();
        assert.equal(await copy.textContent(), 'Copied');
        await page.locator('#outside').tap();
        assert.equal(await shown(), false);
        await pre.tap();
        assert.equal(await shown(), true);
        await pre.evaluate(el => { el.scrollLeft = 110; });
        await flush(page);
        assert.equal(await shown(), false);
        assert.equal(await pre.evaluate(el => el.scrollLeft), 110);
        await pre.evaluate(el => {
          window.getSelection().selectAllChildren(el);
          el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        });
        assert.equal(await shown(), false);
        assert.equal(await page.evaluate(() => window.getSelection().isCollapsed), false);
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    });

    test('initialization, metadata and theme', options, async t => {
      for (const registration of ['before', 'after']) {
        await t.test(`native module loading with island registration ${registration} the guard`, () =>
          verifyNativeHydration(browser, { registration, safari: name === 'webkit' }));
      }
      if (name === 'webkit') {
        await t.test('mobile Safari recovery keeps a focused manual reload after silent storage failure', () =>
          verifyMobileRecovery(browser));
        await t.test('mobile Safari retries only failed header imports without discarding page state', () =>
          verifyMobileImportRecovery(browser));
      }

      await t.test('TOC fill and nested connectors keep native motion and reduced-motion behavior', async () => {
        const scopedCss = await readScopedTocCss();
        const page = await browser.newPage();
        const fixture = `<style>
          @property --toc-fill-top { syntax:"<length>"; inherits:true; initial-value:0px; }
          @property --toc-fill-bottom { syntax:"<length>"; inherits:true; initial-value:0px; }
          @media (prefers-reduced-motion: no-preference) {
            .toc-root[data-toc-measured] { transition: --toc-fill-top 250ms ease-out, --toc-fill-bottom 250ms ease-out; }
          }
          .toc-fill {
            clip-path: inset(clamp(-2px, var(--toc-fill-top) - var(--toc-li-top) - var(--toc-track-top), 100%) 0
              clamp(-2px, var(--toc-li-top) + var(--toc-li-h) - var(--toc-track-bottom) - var(--toc-fill-bottom), 100%) 0 round 1px);
          }
          .toc-connector-fill {
            clip-path: inset(clamp(0px, var(--toc-fill-top) - (var(--toc-li-top) + var(--toc-li-h) - 12px), 100%) 0
              clamp(0px, var(--toc-li-top) + var(--toc-li-h) + 4px - var(--toc-fill-bottom), 100%) 0);
          }
          .toc-item { --toc-li-h: 28px; --toc-track-top: 4px; --toc-track-bottom: 0px; }
        </style><aside id="fern-toc">
          <ul class="toc-root" data-toc-measured style="--toc-fill-top:0px;--toc-fill-bottom:20px">
            <li class="toc-item" style="--toc-li-top:0px"><span class="toc-fill"></span><a href="#one">First</a></li>
            <li class="toc-item" style="--toc-li-top:28px"><span class="toc-connector-fill"></span><span class="toc-fill"></span><a href="#two">Nested</a></li>
            <li class="toc-item" style="--toc-li-top:56px"><span class="toc-fill"></span><a href="#three">Last</a></li>
          </ul>
        </aside>`;
        try {
          for (const reducedMotion of ['no-preference', 'reduce']) {
            await page.emulateMedia({ reducedMotion });
            await page.setContent(fixture);
            await flush(page);
            const live = await sampleTocMotion(page);
            await page.addStyleTag({ content: scopedCss });
            await flush(page);
            const scoped = await sampleTocMotion(page);
            assert.deepEqual(scoped.frames, live.frames);
            assert.notDeepEqual(scoped.frames[0], scoped.frames.at(-1));
            if (reducedMotion === 'no-preference') {
              assert.equal(scoped.frames.length, 5);
              assert.deepEqual(live.owners, ['toc-root']);
              assert.deepEqual(scoped.owners, ['toc-connector-fill', 'toc-fill']);
            } else {
              assert.equal(scoped.frames.length, 2);
              assert.deepEqual(scoped.owners, []);
            }
          }
        } finally { await page.close(); }
      });

      await t.test('reloaded SEO scripts reuse initialization and keep metadata updates working', async () => {
        const source = await readAsset('seo-structured-data.js');
        await withPage(browser, {}, async page => {
          await page.evaluate(() => {
            window.extraSeoSetup = { observers: 0, listeners: 0 };
            const NativeObserver = window.MutationObserver;
            window.MutationObserver = class extends NativeObserver {
              constructor(callback) { super(callback); extraSeoSetup.observers++; }
            };
            const addWindowListener = window.addEventListener.bind(window);
            const addDocumentListener = document.addEventListener.bind(document);
            window.addEventListener = (type, ...args) => {
              if (type === 'popstate' || type === 'pageshow') extraSeoSetup.listeners++;
              return addWindowListener(type, ...args);
            };
            document.addEventListener = (type, ...args) => {
              if (type === 'DOMContentLoaded') extraSeoSetup.listeners++;
              return addDocumentListener(type, ...args);
            };
          });
          for (let reload = 0; reload < 5; reload++) await page.addScriptTag({ content: source });
          await flush(page);
          assert.deepEqual(await page.evaluate(() => extraSeoSetup), { observers: 0, listeners: 0 });
          await page.evaluate(() => {
            history.replaceState({}, '', '/ja/sdk/overview');
            document.title = 'Navigation check | 6MM Docs';
            window.dispatchEvent(new PopStateEvent('popstate'));
          });
          await flush(page);
          const schema = await page.locator('script[data-sixmm-schema="webpage"]').textContent();
          assert.equal(JSON.parse(schema).name, 'Navigation check');
          assert.equal(JSON.parse(schema).url, 'https://docs.6mm.com/ja/sdk/overview');
          assert.equal(JSON.parse(schema).inLanguage, 'ja');
          const breadcrumb = page.locator('script[data-sixmm-schema="breadcrumb"]');
          const trail = await breadcrumb.textContent();
          assert.deepEqual(JSON.parse(trail).itemListElement.map(item => item.name), ['ホーム', 'Navigation check']);
          const serializations = await page.evaluate(async () => {
            const stringify = JSON.stringify;
            let count = 0;
            JSON.stringify = function (value, ...args) {
              if (value?.['@context'] === 'https://schema.org') count++;
              return stringify(value, ...args);
            };
            try {
              document.querySelectorAll('script[data-sixmm-schema]').forEach(node => node.remove());
              await new Promise(requestAnimationFrame);
              await new Promise(requestAnimationFrame);
              return count;
            } finally {
              JSON.stringify = stringify;
            }
          });
          assert.equal(serializations, 0, 'Replacing schema elements on an unchanged page reuses the serialized data');
          await flush(page);
          assert.equal(await page.locator('script[data-sixmm-schema="webpage"]').count(), 1);
          assert.equal(await page.locator('script[data-sixmm-schema="breadcrumb"]').count(), 1);
          assert.equal(await page.locator('script[data-sixmm-schema="webpage"]').textContent(), schema);
          assert.equal(await breadcrumb.textContent(), trail);
        });
      });

      await t.test('structured data ignores body churn and follows navigation and metadata changes', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html><head><title>Guide | 6MM Docs</title></head><body><main></main></body></html>',
        }, async page => {
          await page.evaluate(() => {
            window.seoMutationCount = 0;
            const NativeObserver = window.MutationObserver;
            window.MutationObserver = class extends NativeObserver {
              constructor(callback) {
                super((records, observer) => {
                  seoMutationCount += records.length;
                  callback(records, observer);
                });
              }
            };
          });
          await page.addScriptTag({ content: await readAsset('seo-structured-data.js') });
          await flush(page);
          const schema = async () => JSON.parse(await page.locator('head script[data-sixmm-schema="webpage"]').textContent());
          assert.equal((await schema()).name, 'Guide');
          await page.evaluate(() => {
            seoMutationCount = 0;
            const main = document.querySelector('main');
            for (let i = 0; i < 300; i++) {
              const result = document.createElement('div');
              result.innerHTML = '<span>Search result</span>';
              main.appendChild(result);
              result.remove();
            }
          });
          await flush(page);
          assert.equal(await page.evaluate(() => seoMutationCount), 0);

          // Astro navigation can keep both the head and title unchanged.
          await page.evaluate(() => {
            history.pushState({}, '', '/ar/sdk/overview');
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.equal((await schema()).url, 'https://docs.6mm.com/ar/sdk/overview');
          assert.equal((await schema()).inLanguage, 'ar');
          const trail = await page.locator('script[data-sixmm-schema="breadcrumb"]').textContent();
          assert.deepEqual(JSON.parse(trail).itemListElement.map(item => item.name), ['الرئيسية', 'Guide']);

          await page.evaluate(() => {
            history.pushState({}, '', '/ZH-cn//ja/FR/sdk/ja//intro/');
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.equal((await schema()).url, 'https://docs.6mm.com/zh-CN/sdk/ja/intro');
          assert.equal((await schema()).inLanguage, 'zh-CN');

          await page.evaluate(() => {
            const nextHead = document.createElement('head');
            nextHead.innerHTML = '<title>Replaced | 6MM Docs</title>';
            document.head.replaceWith(nextHead);
          });
          await flush(page);
          assert.equal((await schema()).name, 'Replaced');
          await page.evaluate(() => { document.querySelector('title').firstChild.data = 'Updated | 6MM Docs'; });
          await flush(page);
          assert.equal((await schema()).name, 'Updated');
          await page.evaluate(() => {
            document.querySelector('head script[data-sixmm-schema="webpage"]').remove();
          });
          await flush(page);
          assert.equal((await schema()).name, 'Updated');
        });
      });

      await t.test('localized metadata keeps one breadcrumb without replacing article or third-party data', async () => {
        const url = 'https://docs.6mm.com/zh-CN/customer-support/mcp-connect';
        const article = {
          '@context': 'https://schema.org', '@type': 'TechArticle', url, inLanguage: 'zh-CN',
          headline: '连接指南', description: 'Use <MCP> & tools',
          isPartOf: { '@type': 'WebSite', name: '6MM Docs', url: 'https://docs.6mm.com' },
        };
        const graph = JSON.stringify([
          { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://docs.6mm.com' },
          ] },
          article,
        ]);
        const external = graph.replace('6MM Docs', 'Another site');
        await withDocument(browser, {
          pathname: '/zh-CN/customer-support/mcp-connect?from=test#setup',
          body: `<!doctype html><html><head><title>连接指南 | 6MM Docs</title>
            <script id="server" type="application/ld+json">${graph}</script>
            <script id="external" type="application/ld+json">${external}</script>
            <script type="application/ld+json">{"@type":"BreadcrumbList",</script>
            </head><body><main>Guide</main></body></html>`,
          script: 'seo-structured-data.js',
        }, async page => {
          const verify = async () => {
            const values = await page.locator('#server, script[data-sixmm-schema]').evaluateAll(scripts =>
              scripts.flatMap(script => JSON.parse(script.textContent)));
            assert.deepEqual(values.filter(v => v['@type'] === 'TechArticle'), [article]);
            const trails = values.filter(v => v['@type'] === 'BreadcrumbList');
            assert.equal(trails.length, 1);
            assert.deepEqual(trails[0].itemListElement.map(({ name, item }) => [name, item]), [
              ['首页', 'https://docs.6mm.com/zh-CN'], ['AI 客服', 'https://docs.6mm.com/zh-CN/customer-support/overview'],
              ['连接指南', url],
            ]);
            assert.equal(await page.locator('#external').textContent(), external);
          };
          await verify();
          await page.locator('#server').evaluate((node, graph) => { node.textContent = graph; }, graph);
          await flush(page);
          await verify();
        });
      });

      await t.test('static sidebar links use intent-based prefetch before initial and swapped markup is scanned', async () => {
        const source = await readAsset('language-modal.js');
        const markup = `<aside id="fern-sidebar-static">
          <a id="visible" href="/relative" data-astro-prefetch="viewport">Link</a>
          <a id="eager" href="/eager" data-astro-prefetch="load">Link</a>
          <a id="disabled" href="/disabled" data-astro-prefetch="false">Link</a>
          <astro-island><a id="react" href="/react" data-astro-prefetch="viewport">React link</a></astro-island>
        </aside>
        <main><a id="outside" href="/outside" data-astro-prefetch="viewport">Outside sidebar</a></main>`;
        await withDocument(browser, {
          body: `<!doctype html><head><script>
              document.addEventListener('DOMContentLoaded', () => {
                window.initialSidebarStrategy = document.getElementById('visible').dataset.astroPrefetch;
              });
            </script><script>${source}</script></head><body>${markup}<script>
              (async () => {
                // Let the initial insertion settle, then measure separate
                // mutation batches while the document is still being parsed.
                await Promise.resolve();
                const sidebar = document.getElementById('fern-sidebar-static');
                let fullScans = 0;
                const query = sidebar.querySelectorAll.bind(sidebar);
                sidebar.querySelectorAll = selector => {
                  fullScans++;
                  return query(selector);
                };
                const main = document.querySelector('main');
                let controlChecks = 0;
                const closest = main.closest.bind(main);
                main.closest = selector => {
                  controlChecks++;
                  return closest(selector);
                };
                // The first insertion already covers descendants added in this batch.
                const branch = main.appendChild(document.createElement('p'));
                const child = branch.appendChild(document.createElement('span'));
                const matches = child.matches.bind(child);
                child.matches = selector => {
                  controlChecks++;
                  return matches(selector);
                };
                main.appendChild(document.createElement('p'));
                await Promise.resolve();
                delete child.matches;
                document.dispatchEvent(new Event('fern:island-hydrated'));
                for (let index = 0; index < 24; index++) {
                  main.appendChild(document.createElement('p'));
                  await Promise.resolve();
                }
                const nested = document.createElement('div');
                sidebar.appendChild(nested);
                nested.innerHTML = '<a id="late-nested" href="/nested" data-astro-prefetch="load">Nested</a>';
                const direct = document.createElement('a');
                direct.href = '/direct';
                direct.dataset.astroPrefetch = 'viewport';
                sidebar.appendChild(direct);
                await Promise.resolve();
                window.prefetchDuringParsing = {
                  state: document.readyState,
                  fullScans,
                  controlChecks,
                  nested: document.getElementById('late-nested').dataset.astroPrefetch,
                  direct: direct.dataset.astroPrefetch,
                };
                delete sidebar.querySelectorAll;
                delete main.closest;
              })();
            </script></body>`,
        }, async page => {
          assert.deepEqual(await page.evaluate(() => window.prefetchDuringParsing), {
            state: 'loading', fullScans: 0, controlChecks: 1, nested: 'hover', direct: 'hover',
          });
          assert.equal(await page.evaluate(() => initialSidebarStrategy), 'hover');
          assert.equal(await page.locator('#eager').getAttribute('data-astro-prefetch'), 'hover');
          assert.equal(await page.locator('#disabled').getAttribute('data-astro-prefetch'), 'false');
          assert.equal(await page.locator('#react').getAttribute('data-astro-prefetch'), 'viewport');
          assert.equal(await page.locator('#outside').getAttribute('data-astro-prefetch'), 'viewport');
          assert.equal(await page.locator('#visible').getAttribute('href'), '/relative');
          const swapped = await page.evaluate(markup => {
            const event = new Event('astro:before-swap');
            event.newDocument = new DOMParser().parseFromString(markup, 'text/html');
            document.dispatchEvent(event);
            return ['visible', 'eager', 'disabled', 'react', 'outside'].map(id =>
              event.newDocument.getElementById(id).dataset.astroPrefetch);
          }, markup);
          assert.deepEqual(swapped, ['hover', 'hover', 'false', 'viewport', 'viewport']);
        });
      });

      await t.test('client-mounted language options switch to hover before viewport discovery', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html><body><main></main></body></html>',
          script: 'language-modal.js',
        }, async page => {
          const mounted = await page.evaluate(async () => {
            const make = strategy => '<a role="menuitemradio" class="fern-language-dropdown-item" ' +
              (strategy ? 'data-astro-prefetch="' + strategy + '"' : '') + ' href="/de/guide">Deutsch</a>';
            async function open() {
              const wrapper = document.createElement('div');
              wrapper.setAttribute('data-radix-popper-content-wrapper', '');
              wrapper.innerHTML = '<div class="fern-language-dropdown-content"><div class="fern-language-selector-radio-group">' +
                ['viewport', 'tap', 'false', 'hover', ''].map(make).join('') +
                '<astro-island ssr>' + make('viewport') + '</astro-island>' +
                '<a data-astro-prefetch="viewport" href="/other">Other</a></div></div>' + make('viewport');
              // The host discovers new anchors on insertion, before the queued UI sync.
              const observed = new Promise(resolve => {
                const discovery = new MutationObserver(() => {
                  discovery.disconnect();
                  resolve([...wrapper.querySelectorAll('a')].map(a => a.getAttribute('data-astro-prefetch')));
                });
                discovery.observe(document.body, { childList: true });
              });
              document.body.appendChild(wrapper);
              const strategies = await observed;
              wrapper.remove();
              return strategies;
            }
            return [await open(), await open()];
          });
          const expected = ['hover', 'tap', 'false', 'hover', null, 'viewport', 'viewport', 'viewport'];
          assert.deepEqual(mounted, [expected, expected]);
        });
      });

      await t.test('mobile navigation waits for intent even when its links mount later', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html><body><main></main><div id="fern-mobile-menu-portal"><div></div></div></body></html>',
          script: 'language-modal.js',
        }, async page => {
          const mounted = await page.evaluate(async () => {
            const make = strategy => '<a class="fern-sidebar-link" href="/guide" ' +
              (strategy ? 'data-astro-prefetch="' + strategy + '"' : '') + '>Guide</a>';
            async function open(host, delayed) {
              const drawer = document.createElement('div');
              drawer.id = 'fern-sidebar';
              const area = document.createElement('div');
              area.innerHTML = '<div id="fern-sidebar-mobile-scroll-area">' +
                ['viewport', 'tap', 'false', 'hover', ''].map(make).join('') +
                '<astro-island ssr>' + make('viewport') + '</astro-island>' +
                '<a data-astro-prefetch="viewport" href="/other">Other</a></div>' + make('viewport');
              if (delayed) {
                host.appendChild(drawer);
                await Promise.resolve();
              } else drawer.appendChild(area);
              const observed = new Promise(resolve => {
                const discovery = new MutationObserver(() => {
                  discovery.disconnect();
                  resolve([...area.querySelectorAll('a')].map(a => a.getAttribute('data-astro-prefetch')));
                });
                discovery.observe(host, { childList: true, subtree: true });
              });
              if (delayed) drawer.appendChild(area);
              else host.appendChild(drawer);
              const strategies = await observed;
              drawer.remove();
              return strategies;
            }
            const host = document.querySelector('#fern-mobile-menu-portal > div');
            return [await open(host, false), await open(host, true), await open(document.querySelector('main'), true)];
          });
          const expected = ['hover', 'tap', 'false', 'hover', null, 'viewport', 'viewport', 'viewport'];
          assert.deepEqual(mounted, [expected, expected, ['viewport', ...expected.slice(1)]]);
        });
      });

      await t.test('theme confirmation ignores unrelated document changes', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html><head><title>Theme</title></head><body><main></main></body></html>',
          script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async () => {
            const native = window.MutationObserver;
            let checks = 0;
            window.MutationObserver = class extends native {
              constructor(callback) {
                super((...args) => { checks++; callback(...args); });
              }
            };
            try {
              const dark = window.__sixmmNavigateDocsTheme('dark');
              const root = document.documentElement;
              const main = document.querySelector('main');
              for (let index = 0; index < 24; index++) {
                main.appendChild(document.createElement('p')).className = 'new';
                root.dataset.unrelated = index;
                await Promise.resolve();
              }
              const unrelatedChecks = checks;
              root.dataset.theme = 'dark';
              const darkConfirmed = await dark;
              const light = window.__sixmmNavigateDocsTheme('light');
              root.classList.add('light');
              const lightConfirmed = await light;
              root.classList.remove('light');
              await Promise.resolve();
              return { unrelatedChecks, darkConfirmed, lightConfirmed, checks };
            } finally {
              window.MutationObserver = native;
            }
          });
          assert.deepEqual(result, { unrelatedChecks: 0, darkConfirmed: true, lightConfirmed: true, checks: 2 });
        });
      });

      await t.test('a cached page delivers changed theme preferences to Fern once without writing storage', async () => {
        await withPage(browser, { mobile: true }, async page => {
          const result = await page.evaluate(async () => {
            const events = [];
            const writes = [];
            const get = Storage.prototype.getItem;
            const set = Storage.prototype.setItem;
            let blocked = false;
            window.widgetCalls.length = 0;
            window.addEventListener('storage', event => {
              if (event.key === 'theme') events.push([event.oldValue, event.newValue]);
            });
            Storage.prototype.getItem = function (key) {
              if (blocked && key === 'theme') throw new DOMException('Storage denied', 'SecurityError');
              return get.call(this, key);
            };
            Storage.prototype.setItem = function (key, value) {
              if (key === 'theme') writes.push(value);
              return set.call(this, key, value);
            };
            const show = () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
            async function restore(theme, denied) {
              blocked = denied === 'hide';
              window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
              set.call(localStorage, 'theme', theme);
              blocked = denied === 'show';
              show();
              blocked = false;
              await Promise.resolve();
            }
            try {
              set.call(localStorage, 'theme', 'light');
              await restore('dark');
              await restore('dark');
              await restore('light');
              await restore('system');
              await restore('other');
              await restore('dark', 'hide');
              await restore('light', 'show');
              show();
              return { events, writes, calls: widgetCalls.filter(([name]) => name === 'theme') };
            } finally {
              Storage.prototype.getItem = get;
              Storage.prototype.setItem = set;
            }
          });
          assert.deepEqual(result, {
            events: [['light', 'dark'], ['dark', 'light'], ['light', 'system']],
            writes: [], calls: [['theme', 'dark'], ['theme', 'light']],
          });
        });
      });

      await t.test('rapid theme requests share one wait and a reversal restores storage immediately', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html class="light"><body><main></main></body></html>',
          script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async () => {
            const events = [];
            const timers = new Map();
            const set = window.setTimeout;
            const clear = window.clearTimeout;
            const onStorage = event => { if (event.key === 'theme') events.push(event.newValue); };
            window.addEventListener('storage', onStorage);
            window.setTimeout = function (fn, delay, ...args) {
              const id = set(fn, delay, ...args);
              if (delay === 2500) timers.set(id, fn);
              return id;
            };
            window.clearTimeout = function (id) { timers.delete(id); clear(id); };
            try {
              const navigate = window.__sixmmNavigateDocsTheme;
              const first = navigate('dark');
              const second = navigate('dark');
              const waiting = timers.size;
              const reversed = navigate('light');
              const remaining = timers.size;
              for (const expire of [...timers.values()]) expire();
              const results = await Promise.all([first, second, reversed]);
              const stored = localStorage.getItem('theme');
              const third = navigate('dark');
              const fourth = navigate('dark');
              document.documentElement.className = 'dark';
              results.push(...await Promise.all([third, fourth]));
              return { events, waiting, remaining, results, stored, after: timers.size };
            } finally {
              window.setTimeout = set;
              window.clearTimeout = clear;
              window.removeEventListener('storage', onStorage);
            }
          });
          assert.deepEqual(result, {
            events: ['dark', 'light', 'dark'], waiting: 1, remaining: 0,
            results: [false, false, true, true, true], stored: 'light', after: 0,
          });
        });
      });

      await t.test('widget theme failures and stale completions cannot suppress a new host update', async () => {
        await withPage(browser, {}, async page => {
          const result = await page.evaluate(async () => {
            const root = document.documentElement;
            const emit = theme => window.dispatchEvent(new CustomEvent('cs-widget-theme-change', { detail: { theme } }));
            const failures = [];
            window.addEventListener('error', event => failures.push(event.message));
            window.addEventListener('unhandledrejection', event => failures.push(event.reason.message));
            window.widgetCalls.length = 0;
            window.__sixmmNavigateDocsTheme = () => { throw new Error('host theme unavailable'); };
            emit('dark');
            root.className = 'dark';
            await Promise.resolve();
            window.__sixmmNavigateDocsTheme = () => Promise.reject(new Error('delayed host failure'));
            emit('light');
            await new Promise(resolve => setTimeout(resolve, 20));
            root.className = 'light';
            await Promise.resolve();
            const hostChanges = window.widgetCalls.splice(0);
            const transitions = [];
            window.__sixmmNavigateDocsTheme = () => new Promise(resolve => transitions.push(resolve));
            emit('dark');
            emit('light');
            emit('dark');
            transitions[0](false);
            transitions[1](false);
            await Promise.resolve();
            root.classList.add('unrelated');
            await Promise.resolve();
            root.className = 'dark';
            await Promise.resolve();
            transitions[2](true);
            await Promise.resolve();
            return { failures, hostChanges, echo: window.widgetCalls.slice() };
          });
          assert.deepEqual(result, { failures: [], hostChanges: [['theme', 'dark'], ['theme', 'light']], echo: [] });
        });
      });
    });

    test('language switching and mobile menus', options, async t => {
      await t.test('all locales retain the page, query, section and support frame', async () => {
        await withPage(browser, {}, async page => {
          for (const locale of locales) {
            const route = locale.default ? '' : locale.code;
            const option = page.locator(`[role="menuitemradio"][data-sixmm-locale="${route}"]`);
            await option.click();
            await flush(page);
            assert.equal(page.url(), `${origin}${route ? '/' + route : ''}/guide?mode=example#section`);
            assert.equal(await option.getAttribute('aria-checked'), 'true');
            assert.equal(await page.locator('html').getAttribute('lang'), locale.code);
            assert.equal(await page.locator('html').getAttribute('dir'), locale.code === 'ar' ? 'rtl' : 'ltr');
            assert.equal(await page.evaluate(() => document.querySelector('iframe') === window.originalSupportFrame), true);
          }
          await page.locator('#theme').click();
          await flush(page);
          assert.equal(await page.locator('html').evaluate(node => node.classList.contains('dark')), true);
          assert.deepEqual(await page.evaluate(() => widgetCalls.filter(([kind]) => kind === 'theme').at(-1)), ['theme', 'dark']);
          await page.evaluate(() => window.dispatchEvent(new CustomEvent('cs-widget-theme-change', { detail: { theme: 'light' } })));
          await flush(page);
          assert.equal(await page.locator('html').evaluate(node => node.classList.contains('light')), true);
          await page.evaluate(() => window.dispatchEvent(new CustomEvent('cs-widget-lang-change', { detail: { lang: 'ja' } })));
          await flush(page);
          assert.equal(new URL(page.url()).pathname, '/ja/guide');
          await page.goBack();
          await flush(page);
          assert.equal(new URL(page.url()).pathname, '/ar/guide');
          assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
        });
      });

      await t.test('a local-only heading switches to its shared parent and keeps the query', async () => {
        const markup = '<main><article><span data-sixmm-canonical-anchor="准备" data-sixmm-anchor-target="setup"></span>' +
          '<h3 id="准备">准备</h3></article></main>';
        await withPage(browser, { pathname: '/zh-CN/guide?mode=demo#准备', markup }, async page => {
          assert.ok(await page.evaluate(() => window.__sixmmNavigateDocsLocale('')));
          assert.equal(page.url(), origin + '/guide?mode=demo#setup');
        });
      });

      await t.test('mobile related links keep supported bookmarks and only fall back to shared chapters', async () => {
        const route = '/developer-api/rest-api/position?mode=demo';
        for (const [hash, target, fallback, expected] of [
          ['صفحات-ذات-صلة', 'zh-TW', true, '#localized-page-links'],
          ['localized-page-links', '', true, '#related-documentation'],
          ['صفحات-ذات-صلة', 'ja', true, '#related-documentation'],
          ['localized-page-links', 'ja', false, ''],
        ]) {
          const extra = fallback ? ' data-sixmm-related-fallback="related-documentation"' : '';
          const markup = '<header><button class="fern-language-selector">Languages</button></header>' +
            '<main><article><span id="localized-page-links" data-sixmm-canonical-anchor="localized-page-links"' +
            ' data-sixmm-related-locales="zh-TW pt-BR es-ES ar"' + extra + '></span><h2 id="صفحات-ذات-صلة">صفحات ذات صلة</h2></article></main>';
          await withPage(browser, { pathname: '/ar' + route + '#' + hash, markup, mobile: true }, async page => {
            await page.locator('.fern-language-selector').click();
            await page.locator('.sixmm-mobile-language-dialog-option[data-sixmm-locale="' + target + '"]').click();
            assert.equal(page.url(), origin + (target ? '/' + target : '') + route + expected);
          });
        }
      });

      await t.test('localized support questions use the same slot in the shared chapter', async () => {
        const route = '/customer-support/workbench?mode=demo';
        const group = (ids, chapter = 'common-questions') => `<main><article>
          <span data-sixmm-canonical-anchor="${chapter}"></span><h2>Questions</h2>
          <div class="fern-accordion">${ids.map(id => `<details class="fern-accordion-item" id="${id}"></details>`).join('')}</div>
          </article></main>`;
        await withDocument(browser, {
          body: group(['owner', 'source']), pathname: route + '#source', script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async samples => {
            const hashes = [];
            document.addEventListener('click', event => {
              const link = event.target.closest('a[hidden]');
              if (!link) return;
              event.preventDefault();
              for (const [markup, otherPage] of samples) {
                const newDocument = new DOMParser().parseFromString(markup, 'text/html');
                const to = new URL(link.href);
                if (otherPage) to.pathname = '/ja/customer-support/team';
                document.dispatchEvent(Object.assign(new Event('astro:before-swap'), { newDocument, to, sourceElement: link }));
                hashes.push(decodeURIComponent(to.hash));
              }
              history.pushState({}, '', link.href);
              document.querySelector('article').textContent = 'Next';
            });
            await window.__sixmmNavigateDocsLocale('ja');
            return { hashes, fallback: location.pathname + location.search + location.hash };
          }, [
            [group(['担当', '情報源'])], [group(['担当'])],
            [group(['担当', '情報源'], 'other')], [group(['担当', '情報源']), true],
          ]);
          assert.deepEqual(result.hashes, ['#情報源', '#common-questions', '#common-questions', '#common-questions']);
          assert.equal(result.fallback, '/ja' + route + '#common-questions');
        });
      });

      await t.test('locale navigation reads incoming article text only when the element is reused', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html><body><main><article>English content</article></main></body></html>',
          pathname: '/guide?source=test#section',
          script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async () => {
            let articleReads = 0;
            let replaceArticle = true;
            const getText = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent').get;
            document.addEventListener('click', event => {
              const link = event.target.closest('a[hidden]');
              if (!link) return;
              event.preventDefault();
              history.pushState({}, '', link.href);
              const current = document.querySelector('article');
              if (replaceArticle) {
                const incoming = document.createElement('article');
                incoming.textContent = current.textContent;
                Object.defineProperty(incoming, 'textContent', { get() { articleReads++; return getText.call(this); } });
                current.replaceWith(incoming);
                replaceArticle = false;
              } else {
                current.firstChild.data = 'Reused article';
              }
            });
            const replaced = await window.__sixmmNavigateDocsLocale('ja');
            const replacementReads = articleReads;
            const reused = await window.__sixmmNavigateDocsLocale('ko');
            return { replaced, replacementReads, reused, reuseReads: articleReads - replacementReads,
              url: location.pathname + location.search + location.hash };
          });
          assert.deepEqual(result, {
            replaced: true, replacementReads: 0, reused: true, reuseReads: 2, url: '/ko/guide?source=test#section',
          });
        });
      });

      await t.test('locale wait sees asynchronous text edits and cancels a superseded wait', async () => {
        await withDocument(browser, {
          body: '<!doctype html><aside><div></div></aside><main><article>English</article></main>',
          script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async () => {
            const title = document.querySelector('main article').firstChild;
            const deadlines = new Set();
            const startTimer = window.setTimeout.bind(window);
            const clearTimer = window.clearTimeout.bind(window);
            window.setTimeout = (cb, delay, ...args) => {
              const timer = startTimer(cb, delay, ...args);
              if (delay === 15000) deadlines.add(timer);
              return timer;
            };
            window.clearTimeout = timer => {
              deadlines.delete(timer);
              clearTimer(timer);
            };
            document.addEventListener('click', event => {
              const link = event.target.closest('a[hidden]');
              if (!link) return;
              event.preventDefault();
              history.pushState({}, '', link.href);
            });
            const old = window.__sixmmNavigateDocsLocale('ja');
            const current = window.__sixmmNavigateDocsLocale('ko');
            const liveWaits = deadlines.size;
            const superseded = await old;
            document.querySelector('aside div').textContent = 'Unrelated update';
            await Promise.resolve();
            const stillWaiting = deadlines.size;
            title.data = '한국어';
            const confirmed = await current;
            return { liveWaits, superseded, stillWaiting, confirmed, remaining: deadlines.size };
          });
          assert.deepEqual(result, { liveWaits: 1, superseded: false, stillWaiting: 1, confirmed: true, remaining: 0 });
        });
      });

      await t.test('back-forward cache restoration allows the same pending locale and theme requests again', async () => {
        await withDocument(browser, {
          body: '<!doctype html><html class="light"><body><main><article>English</article></main></body></html>',
          pathname: '/guide?source=test#section',
          script: 'language-modal.js',
        }, async page => {
          const state = await page.evaluate(async () => {
            const clicks = [];
            const themes = [];
            const results = [];
            document.addEventListener('click', event => {
              const link = event.target.closest('a[hidden]');
              if (!link) return;
              event.preventDefault();
              clicks.push(link.pathname + link.search + link.hash);
              if (clicks.length === 2) {
                history.pushState({}, '', link.href);
                document.querySelector('article').textContent = '日本語';
              }
            });
            window.addEventListener('storage', event => {
              if (event.key !== 'theme') return;
              themes.push(event.newValue);
              if (themes.length === 2) document.documentElement.className = event.newValue;
            });
            function request() {
              Promise.all([window.__sixmmNavigateDocsLocale('ja'), window.__sixmmNavigateDocsTheme('dark')])
                .then(values => results.push(values));
            }
            // A full document navigation can put the previous page in the
            // cache before its own router or theme provider acknowledges it.
            request();
            window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
            window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
            request();
            await new Promise(resolve => setTimeout(resolve, 0));
            return { clicks, themes, results };
          });
          assert.deepEqual(state, {
            clicks: ['/ja/guide?source=test#section', '/ja/guide?source=test#section'],
            themes: ['dark', 'dark'], results: [[false, false], [true, true]],
          });
        });
      });

      await t.test('reselecting the visible language cancels its outstanding Astro navigation', async () => {
        await withDocument(browser, {
          body: '<!doctype html><body style="height:3000px"><button id="trigger">Language</button>' +
            '<main><article id="section">English</article></main></body>',
          pathname: '/guide?x=a%2Bb#section', script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async () => {
            const article = document.querySelector('article');
            const trigger = document.getElementById('trigger');
            const clicks = [], loads = [];
            let controller, canceled = 0, swaps = 0;
            let expire;
            const timer = window.setTimeout.bind(window);
            window.setTimeout = (callback, delay, ...args) => {
              if (delay === 15000) expire = callback;
              return timer(callback, delay, ...args);
            };
            document.addEventListener('click', event => {
              const link = event.target.closest('a[hidden]');
              if (!link) return;
              event.preventDefault();
              clicks.push(link.pathname + link.search + link.hash);
              controller?.abort();
              controller = new AbortController();
              const signal = controller.signal;
              signal.addEventListener('abort', () => canceled++);
              const prep = Object.assign(new Event('astro:before-preparation'), {
                signal, sourceElement: link, to: new URL(link.href), loader() { loads.push(link.pathname); },
              });
              document.dispatchEvent(prep);
              prep.loader();
              if (link.pathname !== '/guide') return;
              const swap = Object.assign(new Event('astro:before-swap'), {
                signal, sourceElement: link, swap() { swaps++; },
              });
              document.dispatchEvent(swap);
              swap.swap();
              history.replaceState({}, '', prep.to);
              trigger.blur();
              scrollTo(0, 0);
              document.dispatchEvent(new Event('astro:after-swap'));
              controller = undefined;
            });
            const results = [];
            for (const timedOut of [false, true]) {
              const first = window.__sixmmNavigateDocsLocale('de');
              if (timedOut) expire();
              trigger.focus();
              scrollTo(0, 720);
              const second = window.__sixmmNavigateDocsLocale('');
              results.push({ resolved: await Promise.all([first, second]), scrollY,
                same: article === document.querySelector('article'), focus: document.activeElement === trigger });
            }
            return { results, clicks, loads, canceled, swaps };
          });
          assert.deepEqual(result, {
            results: Array(2).fill({ resolved: [false, true], scrollY: 720, same: true, focus: true }),
            clicks: Array(2).fill(['/de/guide?x=a%2Bb#section', '/guide?x=a%2Bb']).flat(),
            loads: ['/de/guide', '/de/guide'], canceled: 2, swaps: 0,
          });
          assert.equal(page.url(), origin + '/guide?x=a%2Bb#section');
        });
      });

      await t.test('a repeated locale selection follows a newer section or query while loading', async () => {
        await withDocument(browser, {
          body: '<!doctype html><main><article><span data-sixmm-canonical-anchor="batch-place-orders"></span>' +
            '<h2 id="批量下单">批量下单</h2></article></main>',
          pathname: '/zh-CN/guide?from=a%2Bb&item=1#place-order',
          script: 'language-modal.js',
        }, async page => {
          const result = await page.evaluate(async () => {
            const links = [];
            document.addEventListener('click', event => {
              const link = event.target.closest('a[hidden]');
              if (!link) return;
              event.preventDefault();
              links.push(link.pathname + link.search + link.hash);
            });
            const select = () => window.__sixmmNavigateDocsLocale('de');
            const requests = [select(), select()];
            history.replaceState({}, '', '#批量下单');
            requests.push(select());
            history.replaceState({}, '', '?from=a%2Bb&item=2#批量下单');
            requests.push(select(), select());
            // A URL commit may precede the translated article replacement.
            history.pushState({}, '', links.at(-1));
            requests.push(select());
            document.querySelector('article').textContent = 'Deutsch';
            return { links, results: await Promise.all(requests) };
          });
          assert.deepEqual(result, {
            links: ['/de/guide?from=a%2Bb&item=1#place-order', '/de/guide?from=a%2Bb&item=1#batch-place-orders',
              '/de/guide?from=a%2Bb&item=2#batch-place-orders'],
            results: [false, false, false, true, true, true],
          });
        });
      });

      await t.test('locale navigation waits through split article swaps and shares repeated requests', async () => {
        await withDocument(browser, {
          body: '<!doctype html><main><article>English</article></main>',
          pathname: '/guide?source=test#section',
          script: 'language-modal.js',
        }, async page => {
          const results = await page.evaluate(async () => {
            const tick = () => new Promise(resolve => setTimeout(resolve, 0));
            const results = [];
            for (const locale of ['ja', 'ko', 'de']) {
              if (locale === 'de') document.querySelector('article').remove();
              const completed = [];
              const main = document.createElement('main');
              function swap() { document.querySelector('main').replaceWith(main); }
              let clicks = 0;
              let target;
              function click(event) {
                const link = event.target.closest('a[hidden]');
                if (!link) return;
                event.preventDefault();
                clicks++;
                target = link.href;
                if (locale !== 'ko') {
                  history.pushState({}, '', target);
                  swap();
                }
              }
              document.addEventListener('click', click);
              for (let i = 0; i < 2; i++) {
                window.__sixmmNavigateDocsLocale(locale).then(ok => completed.push(ok));
              }
              await tick();
              if (locale === 'ko') {
                history.pushState({}, '', target);
                swap();
              }
              await tick();
              const wrapper = main.appendChild(document.createElement('section'));
              await tick();
              const early = completed.length;
              wrapper.innerHTML = '<article>Incoming</article>';
              await tick();
              document.removeEventListener('click', click);
              results.push({ clicks, early, completed: [...completed], url: location.pathname + location.search + location.hash });
            }
            return results;
          });
          assert.deepEqual(results, ['ja', 'ko', 'de'].map(lang => ({
            clicks: 1, early: 0, completed: [true, true], url: '/' + lang + '/guide?source=test#section',
          })));
        });
      });

      await t.test('late language assets do not break direction, interface labels or support', async () => {
        const body = `<!doctype html><html lang="ar" dir="rtl"><head><meta name="astro-view-transitions-enabled"></head><body>
          <header id="fern-header"><button id="search">Search</button></header>
          <main><article>Guide</article></main><button id="cs-widget-bubble"></button>
          <div id="cs-widget-container" style="display:none"></div>
          <script data-sixmm-support-widget="true"></script></body></html>`;
        for (const first of ['support-widget.js', 'language-modal.js']) {
          await withDocument(browser, { body, pathname: '/ar/guide' }, async page => {
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            const load = async file => page.addScriptTag({ content: await readAsset(file) });
            await page.evaluate(() => {
              window.settings = [];
              window.CSWidget = { setLang: lang => settings.push(lang), setTheme() {} };
            });
            await page.evaluate(() => history.replaceState({ index: 0 }, '', location.href));
            await load('locale-direction.js');
            await load('docs-interface.js');
            await flush(page);
            assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
            await load(first);
            await flush(page);
            assert.deepEqual(errors, []);
            assert.equal(await page.locator('#search').textContent(), 'بحث');
            if (first === 'support-widget.js') {
              assert.equal(await page.locator('#cs-widget-bubble').getAttribute('aria-label'), 'فتح دعم العملاء');
            }
            await load(first === 'support-widget.js' ? 'language-modal.js' : 'support-widget.js');
            await page.evaluate(() => {
              history.pushState({}, '', '/zh-CN/guide');
              document.dispatchEvent(new Event('astro:page-load'));
            });
            await flush(page);
            assert.equal(await page.locator('#search').textContent(), '搜索');
            assert.equal(await page.locator('#cs-widget-bubble').getAttribute('aria-label'), '打开在线客服');
            assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
            assert.equal(await page.locator('script[data-sixmm-support-widget]').count(), 1);
            assert.deepEqual(await page.evaluate(() => settings), ['zh-CN']);
            await page.goBack();
            await page.waitForURL(origin + '/ar/guide');
            await flush(page);
            assert.deepEqual(await page.evaluate(() => settings), ['zh-CN'], first + ' should hold widget language');
            await page.evaluate(() => document.dispatchEvent(new Event('astro:page-load')));
            await flush(page);
            assert.deepEqual(await page.evaluate(() => settings), ['zh-CN', 'ar']);
            assert.deepEqual(errors, []);
          });
        }
      });

      await t.test('a missing direction asset cannot leave Arabic pages left-to-right', async () => {
        const body = `<!doctype html><html lang="ar"><body>
          <main><article>Guide</article></main><script data-sixmm-support-widget="true"></script>
          </body></html>`;
        await withDocument(browser, { body, pathname: '/ar/guide' }, async page => {
          for (const file of ['language-modal.js', 'support-widget.js']) {
            await page.addScriptTag({ content: await readAsset(file) });
          }
          const state = () => page.evaluate(() => [
            document.documentElement.lang, document.documentElement.dir,
            getComputedStyle(document.querySelector('article')).direction,
          ]);
          assert.deepEqual(await state(), ['ar', 'rtl', 'rtl']);
          await page.evaluate(() => {
            history.pushState({}, '', '/zh-TW/guide');
            document.dispatchEvent(new Event('astro:page-load'));
          });
          assert.deepEqual(await state(), ['zh-TW', 'ltr', 'ltr']);
          await page.goBack();
          await page.waitForURL(origin + '/ar/guide');
          assert.deepEqual(await state(), ['ar', 'rtl', 'rtl']);
        });
      });

      await t.test('history traversal keeps the displayed language until Astro swaps pages', async () => {
        await withPage(browser, { pathname: '/ar/guide?mode=1#section' }, async page => {
          const state = () => page.evaluate(() => {
            const root = document.documentElement;
            return [root.lang, root.dir, root.dataset.sixmmDocsLocale, document.getElementById('search').textContent,
              document.querySelector('.fern-language-selector .truncate').textContent];
          });
          const commit = async () => {
            await page.evaluate(() => {
              document.dispatchEvent(new Event('astro:after-swap'));
              document.dispatchEvent(new Event('astro:page-load'));
            });
            await flush(page);
          };
          const traverse = async direction => {
            await page.evaluate(direction => new Promise(resolve => {
              window.addEventListener('popstate', () => resolve(), { once: true });
              history[direction]();
            }), direction);
            // A control can be rerendered while the next HTML request is pending.
            await page.evaluate(() => { document.getElementById('search').textContent = 'Search'; });
            await flush(page);
          };
          const ar = ['ar', 'rtl', 'ar', 'بحث', 'العربية'];
          const zh = ['zh-CN', 'ltr', 'zh-CN', '搜索', '简体中文'];
          assert.deepEqual(await state(), ar);
          await page.evaluate(() => {
            const meta = document.createElement('meta');
            meta.name = 'astro-view-transitions-enabled';
            document.head.appendChild(meta);
            history.replaceState({ index: 0 }, '', location.href);
            history.pushState({ index: 1 }, '', '/zh-CN/guide?mode=1#section');
          });
          await commit();
          assert.deepEqual(await state(), zh);
          await page.evaluate(() => { window.widgetCalls.length = 0; });
          await traverse('back');
          assert.deepEqual(await state(), zh);
          assert.deepEqual(await page.evaluate(() => window.widgetCalls), []);
          await commit();
          assert.deepEqual(await state(), ar);
          await traverse('forward');
          assert.deepEqual(await state(), ar);
          // Astro can fall back to the same fragment after a failed fetch.
          await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate', { state: null })));
          await flush(page);
          assert.deepEqual(await state(), ar, 'A failed request did not replace the article');
          await traverse('back');
          assert.deepEqual(await state(), ar, 'Reversing a pending traversal keeps the current document');
          await traverse('forward');
          await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
          await flush(page);
          assert.deepEqual(await state(), zh, 'A restored page must release stale pending state');
          await traverse('back');
          const select = () => page.locator('[role="menuitemradio"][data-sixmm-locale="ar"]').evaluate(el => el.click());
          await select();
          await flush(page);
          assert.deepEqual(await state(), zh, 'Selecting a language already loading must not start another request');
          await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate', { state: null })));
          await select();
          await flush(page);
          assert.deepEqual(await state(), ar, 'A user can select the destination again after its request failed');
        });
      });

      await t.test('same-route page restores correct stale language and direction exactly once', async () => {
        await withPage(browser, { pathname: '/ar/guide' }, async page => {
          const result = await page.evaluate(() => {
            const root = document.documentElement;
            root.lang = 'en';
            root.dir = 'ltr';
            const writes = new MutationObserver(() => {});
            writes.observe(root, { attributes: true, attributeFilter: ['lang', 'dir'] });
            window.dispatchEvent(new Event('pageshow'));
            document.dispatchEvent(new Event('astro:page-load'));
            const changed = writes.takeRecords().map(record => record.attributeName);
            writes.disconnect();
            return [root.lang, root.dir, changed];
          });
          assert.deepEqual(result, ['ar', 'rtl', ['lang', 'dir']]);
        });
      });

      await t.test('language direction follows updated definitions without a route change', async () => {
        await withPage(browser, { pathname: '/ar/guide' }, async page => {
          const states = await page.evaluate(() => {
            const states = [];
            const sync = () => {
              document.dispatchEvent(new Event('astro:page-load'));
              states.push([document.documentElement.lang, document.documentElement.dir]);
            };
            sync();
            const arabic = window.__sixmmDocsLocales.find(locale => locale.code === 'ar');
            arabic.htmlLang = 'en';
            sync();
            arabic.htmlLang = 'ar';
            sync();
            delete window.__sixmmDocsLocales;
            sync();
            window.__sixmmDocsLocales = [{ code: 'ar', htmlLang: 'ar' }];
            sync();
            return states;
          });
          assert.deepEqual(states, [['ar', 'rtl'], ['en', 'ltr'], ['ar', 'rtl'], ['en', 'ltr'], ['ar', 'rtl']]);
          await flush(page);
          assert.equal(new URL(page.url()).pathname, '/ar/guide');
        });
      });

      await t.test('mobile menu controls keep their touch targets across a queued refresh', async () => {
        await withPage(browser, { mobile: true }, async page => {
          await page.evaluate(() => {
            document.dispatchEvent(new Event('astro:page-load'));
            document.querySelector('header').insertAdjacentHTML('beforeend',
              '<button aria-label="Open menu"></button><button aria-label="Close menu"></button>');
          });
          await flush(page);
          const sizes = await page.locator('header .sixmm-mobile-menu-trigger').evaluateAll(buttons =>
            buttons.map(button => [button.getAttribute('aria-label'), button.offsetWidth, button.offsetHeight]));
          assert.deepEqual(sizes, [['Open menu', 44, 44], ['Close menu', 44, 44]]);
        });
      });

      await t.test('mobile language dialog keeps focus, closes and navigates', async () => {
        await withPage(browser, { mobile: true }, async page => {
          const trigger = page.locator('.fern-language-selector');
          await trigger.click();
          const panel = page.locator('.sixmm-mobile-language-dialog-panel');
          await panel.waitFor({ state: 'visible' });
          const buttons = panel.locator('button:not([disabled])');
          await buttons.last().focus();
          await page.keyboard.press('Tab');
          assert.equal(await buttons.first().evaluate(node => node === document.activeElement), true);
          await page.keyboard.press('Shift+Tab');
          assert.equal(await buttons.last().evaluate(node => node === document.activeElement), true);
          await page.keyboard.press('Escape');
          await panel.waitFor({ state: 'detached' });
          assert.equal(await trigger.evaluate(node => node === document.activeElement), true);
          await trigger.click();
          await page.keyboard.press('Tab');
          assert.equal(await page.locator('.sixmm-mobile-language-dialog-option[aria-current="true"]').evaluate(
            option => option === document.activeElement), true);
          await page.keyboard.press('Enter');
          assert.equal(await panel.count(), 0);
          assert.equal(await trigger.evaluate(node => node === document.activeElement), true);
          assert.equal(page.url(), origin + '/guide?mode=example#section');
          await trigger.click();
          await page.locator('.sixmm-mobile-language-dialog-option').filter({ hasText: '日本語' }).click();
          await flush(page);
          assert.equal(new URL(page.url()).pathname, '/ja/guide');
          assert.equal(await panel.count(), 0);
          await trigger.click();
          await panel.locator('[data-sixmm-locale=""]').evaluate(button => {
            const label = document.createElement('span');
            label.textContent = button.textContent;
            button.replaceChildren(label);
            label.click();
          });
          await flush(page);
          assert.equal(page.url(), origin + '/guide?mode=example#section');
          assert.equal(await panel.count(), 0);
        });
      });

      await t.test('removing the mobile language dialog releases the scroll lock and lets it reopen', async () => {
        await withPage(browser, { mobile: true }, async page => {
          const trigger = page.locator('.fern-language-selector');
          const dialog = page.locator('.sixmm-mobile-language-dialog');
          const overflow = () => page.evaluate(() => getComputedStyle(document.documentElement).overflowY);
          const initial = await overflow();
          await trigger.click();
          assert.equal(await overflow(), 'hidden');
          await dialog.evaluate(node => {
            document.dispatchEvent(new Event('astro:page-load'));
            node.remove();
          });
          await flush(page);
          assert.equal(await overflow(), initial);
          await trigger.click();
          assert.equal(await dialog.count(), 1);
          await page.evaluate(() => {
            const next = document.implementation.createHTMLDocument();
            next.body.innerHTML = '<header id="fern-header"><button class="fern-language-selector">Language</button></header>';
            document.dispatchEvent(Object.assign(new Event('astro:before-swap'), { newDocument: next }));
            history.pushState({}, '', '/next');
            document.body.replaceWith(next.body);
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.equal(await overflow(), initial);
          await trigger.click();
          assert.equal(await dialog.count(), 1);
          await page.keyboard.press('Escape');
          assert.equal(await overflow(), initial);
          assert.ok(await trigger.evaluate(node => node === document.activeElement));
        });
      });

      await t.test('cloned mobile language triggers still open a single dialog', async () => {
        await withPage(browser, { mobile: true }, async page => {
          const trigger = page.locator('.fern-language-selector');
          await trigger.evaluate(node => node.replaceWith(node.cloneNode(true)));
          await flush(page);
          await trigger.click();
          assert.equal(await page.locator('.sixmm-mobile-language-dialog-panel').count(), 1);
          await page.keyboard.press('Escape');
          assert.ok(await trigger.evaluate(node => node === document.activeElement));
        });
      });

      await t.test('native language menus reveal only an initially hidden keyboard focus', async () => {
        const body = `<!doctype html><html dir="rtl"><body style="height:2600px">
          <button id="outside">Other menu</button>
          <div class="fern-language-dropdown-content" data-state="open" style="position:fixed;top:10px">
            <div class="fern-scroll-area-viewport" style="overflow:auto;height:60px">
              <div class="fern-language-selector-radio-group">
                ${['en', 'de', 'el', 'ar'].map(code =>
                  `<a id="${code}" role="menuitemradio" data-sixmm-locale="${code === 'en' ? '' : code}"
                    href="/${code}" style="display:block;height:40px">${code}</a>`).join('')}
              </div>
            </div>
          </div></body></html>`;
        await withDocument(browser, { body, pathname: '/ar/guide', script: 'language-modal.js' }, async page => {
          await flush(page);
          await page.keyboard.press('Tab');
          const open = async (id, scroll, moveFocus = false) => {
            await page.evaluate(async ({ id, scroll, moveFocus }) => {
              scrollTo(0, 400);
              const previous = document.querySelector('.fern-language-dropdown-content');
              previous.replaceWith(previous.cloneNode(true));
              document.querySelector('.fern-scroll-area-viewport').scrollTop = scroll;
              document.getElementById(id).focus({ preventScroll: true });
              if (moveFocus) {
                await Promise.resolve();
                requestAnimationFrame(() => document.getElementById('outside').focus({ preventScroll: true }));
              }
            }, { id, scroll, moveFocus });
            await flush(page);
            return page.evaluate(() => [document.activeElement.id, scrollY,
              document.querySelector('.fern-scroll-area-viewport').scrollTop]);
          };
          assert.deepEqual(await open('en', 100), ['en', 400, 0]);
          assert.deepEqual(await open('ar', 0), ['ar', 400, 100]);
          assert.deepEqual(await open('en', 12), ['en', 400, 12], 'Do not move a partly visible option');
          assert.deepEqual(await open('outside', 100), ['outside', 400, 100]);
          assert.deepEqual(await open('en', 100, true), ['outside', 400, 100]);
        });
      });

      await t.test('native language links share current bookmarks and leave modified clicks to the browser', async () => {
        const query = '?from=x%2By&item=a%3Db&item=%E2%9C%93';
        const route = '/customer-support/workbench' + query;
        const markup = '<main><article><span data-sixmm-anchor-target="setup"></span><h2 id="旧书签">Setup</h2>' +
          '<span id="localized-page-links" data-sixmm-canonical-anchor="localized-page-links" ' +
          'data-sixmm-related-locales="ar zh-TW" data-sixmm-related-fallback="setup"></span>' +
          '<span data-sixmm-canonical-anchor="common-questions"></span><h2>Questions</h2>' +
          '<div class="fern-accordion"><details class="fern-accordion-item" id="owner"></details>' +
          '<details class="fern-accordion-item" id="source"></details></div></article></main>' +
          '<div class="fern-language-dropdown-content"><div class="fern-language-selector-radio-group"></div></div>';
        await withPage(browser, { pathname: '/zh-CN' + route + '#旧书签', markup }, async page => {
          const option = page.locator('[role="menuitemradio"][data-sixmm-locale="ja"]');
          const links = await page.locator('[role="menuitemradio"]').evaluateAll(items => items.map(a => a.getAttribute('href')));
          assert.deepEqual(links, locales.map(locale => (locale.default ? '' : '/' + locale.code) + route + '#setup'));
          const native = await option.evaluate(link => {
            const handled = [];
            function observe(event) {
              handled.push(event.defaultPrevented);
              event.preventDefault(); // Keep test tabs closed after checking the menu guard.
            }
            link.addEventListener('click', observe);
            for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
              link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
            }
            link.removeEventListener('click', observe);
            return handled;
          });
          assert.deepEqual(native, [false, false, false, false, false]);
          const restore = async hash => {
            await page.evaluate(hash => {
              history.replaceState({}, '', hash);
              window.dispatchEvent(new PopStateEvent('popstate'));
            }, hash);
            await flush(page);
          };
          await restore('#localized-page-links');
          assert.equal(await option.getAttribute('href'), '/ja' + route + '#setup');
          assert.equal(await page.locator('[data-sixmm-locale="ar"]').getAttribute('href'), '/ar' + route + '#localized-page-links');
          await restore('#source');
          assert.equal(await option.getAttribute('href'), '/ja' + route + '#common-questions');
          // An ordinary click must still resolve a change made after the last menu sync.
          await option.evaluate(link => { history.replaceState({}, '', '#%E0%A4%A'); link.click(); });
          assert.equal(page.url(), origin + '/ja' + route + '#%E0%A4%A');
        });
      });

      await t.test('a duplicate language option does not trigger repeated reordering', async () => {
        await withPage(browser, {}, async page => {
          const changes = await page.evaluate(async () => {
            const group = document.querySelector('.fern-language-selector-radio-group');
            const duplicate = group.querySelector('[data-sixmm-locale="ja"]').cloneNode(true);
            group.appendChild(duplicate);
            let mutations = 0;
            const observer = new MutationObserver(records => { mutations += records.length; });
            observer.observe(group, { childList: true });
            for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
            observer.disconnect();
            return [mutations, group.lastElementChild === duplicate];
          });
          assert.deepEqual(changes, [0, true]);
        });
      });

      await t.test('rebuilt desktop language menus preserve the heading, query string and fragment', async () => {
        await withPage(browser, {}, async page => {
          const menu = page.locator('.fern-language-dropdown-content');
          const heading = menu.locator('.sixmm-native-language-heading');
          const title = await heading.textContent();
          await menu.evaluate(node => {
            const replacement = node.cloneNode(true);
            const group = replacement.querySelector('.fern-language-selector-radio-group');
            group.replaceChildren(...Array.from(group.children).reverse());
            replacement.replaceChildren(group);
            node.replaceWith(replacement);
            group.querySelector('[data-sixmm-locale="ja"]').focus();
          });
          await flush(page);
          assert.deepEqual(await heading.allTextContents(), [title]);
          assert.ok(await menu.locator('[data-sixmm-locale="ja"]').evaluate(node => node === document.activeElement));
          assert.deepEqual(await menu.locator('[role="menuitemradio"]').allTextContents(), locales.map(l => l.label));
          await menu.locator('[data-sixmm-locale="ja"]').evaluate(node => node.click());
          await flush(page);
          assert.equal(page.url(), origin + '/ja/guide?mode=example#section');
          assert.equal(await heading.count(), 1);
        });
      });
    });

    test('hydration and interactive cards', options, async t => {
      await t.test('long home titles wrap only when a word would leave the viewport', async () => {
        const body = `<!doctype html><html lang="de"><body style="margin:0">
          <main style="--page-padding:1rem;padding-inline:var(--page-padding)">
            <div class="sixmm-home">
              <h1 class="sixmm-home-title" style="font:700 30px monospace">6MM Dokumentation der Handelsinfrastruktur</h1>
            </div>
          </main></body></html>`;
        await withDocument(browser, { body, pathname: '/de' }, async page => {
          await page.addStyleTag({ content: await readAsset('styles.css') });
          // A reserved gutter reduces usable width even when 100vw stays unchanged.
          for (const [width, gutter] of [[320, 0], [360, 16], [390, 0]]) {
            await page.setViewportSize({ width, height: 680 });
            const result = await page.evaluate(gutter => {
              document.body.style.marginRight = gutter + 'px';
              const heading = document.querySelector('.sixmm-home-title');
              const range = document.createRange();
              range.selectNodeContents(heading);
              const limit = document.body.clientWidth;
              const visible = [...range.getClientRects()].every(r => r.left >= 0 && r.right <= limit);
              range.setStart(heading.firstChild, heading.textContent.lastIndexOf(' ') + 1);
              return { visible, wraps: range.getClientRects().length > 1 };
            }, gutter);
            assert.deepEqual(result, { visible: true, wraps: width < 390 }, `title at ${width}px`);
          }
        });
      });

      await t.test('locale swaps preserve incoming SSR labels and hydration strategies at every loading phase', async () => {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        try {
          await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><body></body></html>' }));
          await page.goto(origin);
          for (const script of ['language-modal.js', 'docs-interface.js']) {
            await page.addScriptTag({ content: await readAsset(script) });
            const results = await page.evaluate(locales => {
              return locales.flatMap(locale => {
                const target = locale.default ? '' : '/' + locale.code;
                return [target, '', '/ja', '/ar'].map(source => {
                  const incoming = new DOMParser().parseFromString('<!doctype html><html><body></body></html>', 'text/html');
                  incoming.documentElement.lang = locale.code;
                  incoming.body.innerHTML = ['load', 'idle', 'visible', 'lazy', 'only'].map((strategy, index) =>
                    `<astro-island client="${strategy}" opts='{"name":"PageHeaderIsland","value":true}'>
                      <header id="${index ? 'header-' + index : 'fern-header'}"><button aria-label="搜索">搜索</button></header>
                      <div class="fern-page-actions"><button title="Copy page">Copy page</button><button>编辑此页面</button></div>
                      <p>${locale.label}</p><astro-slot>Localized content</astro-slot>
                    </astro-island>`).join('');
                  const before = incoming.documentElement.outerHTML;
                  const event = new Event('astro:before-swap');
                  Object.assign(event, { from: new URL(source + '/guide', location.origin), to: new URL(target + '/guide', location.origin), newDocument: incoming });
                  document.dispatchEvent(event);
                  return { locale: locale.code, source, preserved: incoming.documentElement.outerHTML === before };
                });
              });
            }, locales);
            assert.equal(results.length, locales.length * 4);
            assert.deepEqual(results.filter(result => !result.preserved), [], `${script}: incoming text, attributes and loading strategies must survive until native hydration`);
          }
          assert.deepEqual(errors, []);
        } finally { await page.close(); }
      });

      await t.test('Traditional Chinese and Arabic controls translate without carrying earlier labels across swaps', async () => {
        const markup = `<main><article>Copy to clipboard</article></main>
          <div id="fern-header"><button title="Theme">Theme</button>
            <button class="sixmm-mobile-menu-trigger" aria-label="打开菜单"></button></div>
          <div id="fern-ask-ai-panel"><button>Send</button><input placeholder="Ask AI a question..."></div>
          <div id="fern-toc"><button title="复制到剪贴板">报告错误代码</button></div>
          <div id="fern-search-panel"><span>No results</span><span>No results found</span></div>
          <footer id="fern-footer"><nav class="fern-footer-nav" aria-label="接下来"><a>Next</a></nav>
            <span>Last updated</span></footer>`;
        await withPage(browser, { pathname: '/zh-TW/guide', markup }, async page => {
          const labels = () => page.evaluate(() => [
            document.querySelector('#fern-header button').title,
            document.querySelector('#fern-ask-ai-panel button').textContent,
            document.querySelector('#fern-ask-ai-panel input').placeholder,
            document.querySelector('#fern-toc button').title,
            document.querySelector('#fern-toc button').textContent,
          ]);
          const change = async locale => {
            await page.evaluate(locale => {
              history.pushState({}, '', locale + '/guide');
              document.dispatchEvent(new Event('astro:page-load'));
            }, locale);
            await flush(page);
          };
          assert.deepEqual(await labels(), ['主題', '傳送', '向 AI 提問...', '複製到剪貼簿', '回報程式碼錯誤']);
          const menu = page.locator('.sixmm-mobile-menu-trigger');
          const results = () => page.locator('#fern-search-panel span').allTextContents();
          assert.equal(await menu.getAttribute('aria-label'), '開啟選單');
          await change('/id');
          assert.deepEqual(await results(), ['Tidak ada hasil', 'Hasil tidak ditemukan']);
          await change('/ar');
          assert.deepEqual(await results(), ['لا توجد نتائج', 'لم يتم العثور على نتائج']);
          assert.equal(await page.locator('footer span').textContent(), 'آخر تحديث');
          assert.equal(await page.locator('footer nav').getAttribute('aria-label'), 'التالي في الدليل');
          // Japanese uses the same string for the navigation region and its link.
          await change('/ja');
          assert.equal(await page.locator('footer a').textContent(), '次へ');
          await change('');
          assert.equal(await page.locator('footer nav').getAttribute('aria-label'), 'Up next');
          assert.equal(await page.locator('footer a').textContent(), 'Next');
          assert.equal(await menu.getAttribute('aria-label'), 'Open menu');
          assert.deepEqual(await results(), ['No results', 'No results found']);
          assert.deepEqual(await labels(), ['Theme', 'Send', 'Ask AI a question...', 'Copy to clipboard', 'Report incorrect code']);
          assert.equal(await page.locator('main article').textContent(), 'Copy to clipboard');
        });
      });

      await t.test('footer accessible names keep the page title after a locale change', async () => {
        const markup = `<footer id="fern-footer"><nav class="fern-footer-nav">
          <a class="fern-footer-prev" href="/one" aria-label="上一个: API: Search"></a>
          <a class="fern-footer-next" href="/two" aria-label="下一个: Next: 章節"></a>
          <a class="fern-footer-next" aria-label="Other: Next"></a>
          <a class="fern-footer-next" aria-label="Search"></a>
          <a class="fern-footer-prev" aria-label="Previous"></a>
          <a aria-label="Next: custom link"></a>
        </nav></footer>`;
        await withPage(browser, { pathname: '/zh-TW/guide', markup }, async page => {
          const names = () => page.locator('footer a').evaluateAll(links => links.map(link => link.getAttribute('aria-label')));
          assert.deepEqual(await names(), ['上一頁: API: Search', '下一頁: Next: 章節', 'Other: Next', 'Search', '上一頁', 'Next: custom link']);
          await page.evaluate(() => {
            history.pushState({}, '', '/ar/guide');
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.deepEqual(await names(), ['السابق: API: Search', 'التالي: Next: 章節', 'Other: Next', 'Search', 'السابق', 'Next: custom link']);
        });
      });

      await t.test('nested hydration and excluded content preserve server text', async () => {
        const markup = `<astro-island id="layout"><astro-island id="header-island"><header id="fern-header"><button id="search">Search</button></header></astro-island></astro-island>
          <div id="fern-ask-ai-panel"><pre><code>${'<span>Search</span>'.repeat(100)}</code></pre>
          <main><article><p>Search</p><button id="article-copy">Copy page</button></article></main>
          <astro-island id="late"><button id="late-search">Search</button></astro-island></div>`;
        await withPage(browser, { pathname: '/ar/guide', markup }, async page => {
          assert.equal(await page.locator('#search').textContent(), 'Search');
          assert.equal(await page.locator('#late-search').textContent(), 'Search');
          await page.evaluate(() => {
            document.getElementById('header-island').setAttribute('data-fern-hydrated', '');
            document.dispatchEvent(new Event('fern:island-hydrated'));
          });
          await flush(page);
          assert.equal(await page.locator('#search').textContent(), 'Search');
          await page.evaluate(() => {
            document.getElementById('layout').setAttribute('data-fern-hydrated', '');
            document.dispatchEvent(new Event('fern:island-hydrated'));
            document.getElementById('late').setAttribute('data-fern-hydrated', '');
          });
          await flush(page);
          assert.equal(await page.locator('#search').textContent(), 'بحث');
          assert.equal(await page.locator('#late-search').textContent(), 'بحث');
          assert.equal(await page.locator('article p').textContent(), 'Search');
          assert.equal(await page.locator('#article-copy').textContent(), 'نسخ الصفحة');
          assert.equal(await page.locator('pre').textContent(), 'Search'.repeat(100));
          await page.evaluate(() => {
            document.getElementById('late').removeAttribute('data-fern-hydrated');
            document.getElementById('late-search').textContent = 'Search';
          });
          await flush(page);
          assert.equal(await page.locator('#late-search').textContent(), 'Search');
        });
      });

      await t.test('a late AI button readiness change resumes labels and links even without another island event', async () => {
        const markup = `<header id="fern-header"><button id="search">Search</button>
          <button id="fern-ask-ai-button" aria-disabled="true">Ask AI</button></header>
          <a id="late-link" data-astro-prefetch="load" href="/next">Next</a>`;
        await withPage(browser, { pathname: '/uk/guide', markup }, async page => {
          const search = page.locator('#search');
          const link = page.locator('#late-link');
          const ai = page.locator('#fern-ask-ai-button');
          assert.equal(await search.textContent(), 'Search');
          assert.equal(await link.getAttribute('data-astro-prefetch'), 'load');
          await ai.evaluate(node => node.setAttribute('aria-disabled', 'false'));
          await flush(page);
          assert.equal(await search.textContent(), 'Пошук');
          assert.equal(await link.getAttribute('data-astro-prefetch'), 'hover');
          await ai.evaluate(node => {
            node.setAttribute('aria-disabled', 'true');
            document.getElementById('search').textContent = 'Search';
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.equal(await search.textContent(), 'Search');
          await ai.evaluate(node => node.replaceWith(node.cloneNode(true)));
          await flush(page);
          assert.equal(await search.textContent(), 'Search');
          await ai.evaluate(node => node.remove());
          await flush(page);
          assert.equal(await search.textContent(), 'Пошук');
          await search.evaluate(node => { node.textContent = 'Search'; });
          await flush(page);
          assert.equal(await search.textContent(), 'Пошук', 'The panel still observes labels after recovery');
        });
      });

      await t.test('header translations wait for the matching React branch and retire static wrappers', async () => {
        const row = id => `<div id="${id}"><button class="fern-copy-button" aria-label="Search">Search</button></div>`;
        const body = `<!doctype html><body>
          <astro-island id="header" component-url="/_astro/CustomHeaderIsland.test.js" data-fern-hydrated>
            <style></style>${row('ready')}${row('deferred')}${row('static')}
            <astro-island id="page" component-url="/_astro/PageHeaderIsland.test.js" data-fern-hydrated>
              <link rel="stylesheet">${row('nested')}
            </astro-island>
          </astro-island>
          <astro-island id="other" component-url="/_astro/Other.test.js" data-fern-hydrated>${row('ordinary')}</astro-island>
          <astro-island component-url="/_astro/PageHeaderIsland.test.js" data-fern-hydrated>${row('plain')}</astro-island>
          </body>`;
        await withDocument(browser, { body, pathname: '/ar/guide', script: 'language-modal.js' }, async page => {
          await page.clock.install();
          await page.evaluate(() => {
            window.checks = 0;
            const timeout = window.setTimeout;
            window.setTimeout = (callback, delay, ...args) => {
              if (delay === 50) window.checks++;
              return timeout(callback, delay, ...args);
            };
            for (const id of ['header', 'other', 'page']) {
              const island = document.getElementById(id);
              island['__reactContainer$' + id] = {};
              for (const button of island.querySelectorAll(':scope > div > button')) {
                button['__reactProps$' + id] = {};
              }
            }
            document.getElementById('ready').__reactProps$header = {};
            document.getElementById('nested').__reactProps$header = {};
          });
          await page.addScriptTag({ content: await readAsset('docs-interface.js') });
          const labels = () => page.evaluate(() => [...document.querySelectorAll('button')].map(node => {
            if (node.getAttribute('aria-label') !== node.textContent) throw new Error('Mismatched label');
            return node.textContent;
          }));
          const old = 'Search', translated = 'بحث';
          await page.clock.runFor(100);
          assert.deepEqual(await labels(), [translated, old, old, old, translated, translated]);
          await page.evaluate(() => {
            document.getElementById('deferred').__reactProps$header = {};
            document.getElementById('nested').__reactProps$page = {};
          });
          await page.clock.runFor(3500);
          assert.deepEqual(await labels(), [translated, translated, old, translated, translated, translated]);
          const checks = await page.evaluate(() => window.checks);
          assert.ok(checks > 0);
          await page.clock.runFor(1000);
          assert.equal(await page.evaluate(() => window.checks), checks);
          await page.evaluate(() => {
            document.getElementById('static').__reactProps$header = {};
            document.dispatchEvent(new Event('fern:island-hydrated'));
          });
          await page.clock.runFor(100);
          assert.deepEqual(await labels(), Array(6).fill(translated));
        });
      });

      await t.test('pending React bindings pause retries in hidden tabs and recover when visible', async () => {
        await withPage(browser, { pathname: '/uk/guide' }, async page => {
          await page.evaluate(() => {
            const timeout = window.setTimeout;
            window.retryCount = 0;
            window.setTimeout = function (callback, delay, ...args) {
              if (delay === 50) window.retryCount++;
              return timeout(callback, delay, ...args);
            };
            window.setHidden = value => {
              Object.defineProperty(document, 'hidden', { configurable: true, value });
              document.dispatchEvent(new Event('visibilitychange'));
            };
            const island = document.createElement('astro-island');
            island.setAttribute('data-fern-hydrated', '');
            island.__reactContainer$fixture = {};
            island.innerHTML = '<button id="deferred-copy" class="fern-copy-button">Search</button>';
            document.body.appendChild(island);
          });
          await page.waitForFunction(() => window.retryCount > 0);
          await page.evaluate(() => {
            window.setHidden(true);
            window.retryCount = 0;
            const button = document.getElementById('deferred-copy');
            button.insertAdjacentHTML('afterend', '<button id="second-copy" class="fern-copy-button">Search</button>');
          });
          await page.waitForTimeout(210);
          assert.equal(await page.evaluate(() => window.retryCount), 0);
          await page.evaluate(() => {
            document.getElementById('deferred-copy').__reactProps$fixture = {};
            document.getElementById('second-copy').remove();
            window.setHidden(false);
          });
          await page.waitForFunction(() => document.getElementById('deferred-copy').textContent === 'Пошук');
          const count = await page.evaluate(() => window.retryCount);
          await page.waitForTimeout(120);
          assert.equal(await page.evaluate(() => window.retryCount), count, 'Detached or resolved controls need no more retries');
        });
      });

      await t.test('outer readiness does not translate React content before deferred host bindings attach', async () => {
        await withPage(browser, { pathname: '/uk/guide' }, async page => {
          await page.evaluate(() => {
            const island = document.createElement('astro-island');
            island.setAttribute('data-fern-hydrated', '');
            island.__reactContainer$fixture = {};
            island.setAttribute('component-url', '/FooterIsland.fixture.js');
            island.innerHTML = '<div id="fern-search-panel"><button id="deferred-label" aria-label="Search">Search</button></div>' +
              '<a id="deferred-edit" href="https://github.com/6mm-com/docs/blob/main/fern/docs/pages/guide.mdx?plain=1" data-astro-prefetch="load">Edit</a>';
            island.firstElementChild.__reactProps$fixture = {};
            const outer = document.createElement('astro-island');
            outer.setAttribute('data-fern-hydrated', '');
            outer.__reactContainer$outer = {};
            outer.appendChild(island);
            document.body.appendChild(outer);
            document.dispatchEvent(new Event('fern:island-hydrated'));
          });
          await page.waitForTimeout(120);
          const label = page.locator('#deferred-label');
          const edit = page.locator('#deferred-edit');
          assert.equal(await label.textContent(), 'Search');
          assert.equal(await label.getAttribute('aria-label'), 'Search');
          assert.equal(await edit.getAttribute('data-astro-prefetch'), 'load');
          assert.match(await edit.getAttribute('href'), /\/fern\/docs\//);
          await page.evaluate(() => {
            window.deferredFullScans = 0;
            const query = document.querySelectorAll.bind(document);
            document.querySelectorAll = (selector, ...args) => {
              if (selector.startsWith('#fern-header,') || selector.startsWith('a[href^="https://github.com/6mm-com/docs/') ||
                  selector.startsWith('a[data-astro-prefetch="viewport"]')) window.deferredFullScans++;
              return query(selector, ...args);
            };
          });
          // React attaches host bindings without changing matching server markup.
          await label.evaluate(node => { node.__reactProps$fixture = {}; });
          await page.waitForFunction(() => document.getElementById('deferred-label').textContent === 'Пошук');
          assert.equal(await label.getAttribute('aria-label'), 'Пошук');
          assert.equal(await edit.getAttribute('data-astro-prefetch'), 'load', 'Other deferred controls must stay untouched');
          await edit.evaluate(node => { node.__reactProps$fixture = {}; });
          await page.waitForFunction(() => document.getElementById('deferred-edit').dataset.astroPrefetch === 'hover');
          assert.equal(await edit.getAttribute('href'), 'https://github.com/6mm-com/docs/blob/main/fern/translations/uk/docs/pages/guide.mdx?plain=1');
          assert.equal(await page.evaluate(() => window.deferredFullScans), 0, 'Ready bindings must not cause document-wide scans');
          await label.evaluate(node => node.closest('astro-island').remove());
        });
      });

      await t.test('new edit and prefetch links outside the header update without a full page scan', async () => {
        await withPage(browser, { pathname: '/uk/guide' }, async page => {
          await page.evaluate(() => {
            window.linkScans = 0;
            const query = document.querySelectorAll.bind(document);
            document.querySelectorAll = (selector, ...args) => {
              if (selector.startsWith('#fern-header,') || selector.startsWith('a[data-astro-prefetch=') ||
                  selector.startsWith('a[href^="https://github.com/6mm-com/docs/')) window.linkScans++;
              return query(selector, ...args);
            };
            const article = document.querySelector('article');
            const edit = 'https://github.com/6mm-com/docs/blob/main/fern/docs/pages/guide.mdx?plain=1#notes';
            article.insertAdjacentHTML('beforeend', `
              <a id="late-edit" href="${edit}">Edit page</a>
              <section><a id="late-eager" data-astro-prefetch="viewport" href="/next">Next page</a></section>
              <a id="non-eager" data-astro-prefetch="tap" href="/other">Other</a>
              <astro-island id="late-ssr"><a id="island-link" href="${edit}" data-astro-prefetch="load">Edit page</a></astro-island>
            `);
          });
          await flush(page);
          const expected = 'https://github.com/6mm-com/docs/blob/main/fern/translations/uk/docs/pages/guide.mdx?plain=1#notes';
          assert.equal(await page.locator('#late-edit').getAttribute('href'), expected);
          assert.equal(await page.locator('#late-eager').getAttribute('data-astro-prefetch'), 'hover');
          assert.equal(await page.locator('#non-eager').getAttribute('data-astro-prefetch'), 'tap');
          assert.equal(await page.evaluate(() => window.linkScans), 0);
          const delayed = page.locator('#island-link');
          assert.equal(await delayed.getAttribute('data-astro-prefetch'), 'load');
          assert.match(await delayed.getAttribute('href'), /\/fern\/docs\//);
          await page.evaluate(() => {
            document.getElementById('late-ssr').setAttribute('data-fern-hydrated', '');
            document.dispatchEvent(new Event('fern:island-hydrated'));
          });
          await flush(page);
          assert.equal(await delayed.getAttribute('href'), expected);
          assert.equal(await delayed.getAttribute('data-astro-prefetch'), 'hover');
        });
      });

      await t.test('controls inserted in an observed panel use the existing observer', async () => {
        await withPage(browser, { pathname: '/uk/guide' }, async page => {
          await page.evaluate(() => {
            window.panelScans = 0;
            const query = document.querySelectorAll.bind(document);
            document.querySelectorAll = (selector, ...args) => {
              if (selector.startsWith('#fern-header,')) window.panelScans++;
              return query(selector, ...args);
            };
          });
          for (let index = 0; index < 4; index++) {
            await page.evaluate(() => {
              const button = document.createElement('button');
              button.className = 'fern-copy-button';
              button.textContent = 'Search';
              document.getElementById('fern-header').appendChild(button);
            });
            await flush(page);
            assert.equal(await page.locator('.fern-copy-button').last().textContent(), 'Пошук');
          }
          assert.equal(await page.evaluate(() => window.panelScans), 0);
        });
      });

      await t.test('opening transient poppers observes their controls without rediscovering the page', async () => {
        await withPage(browser, { pathname: '/uk/guide' }, async page => {
          await page.evaluate(() => {
            const query = document.querySelectorAll.bind(document);
            window.portalScans = 0;
            document.querySelectorAll = (selector, ...args) => {
              if (selector.startsWith('#fern-header,')) window.portalScans++;
              return query(selector, ...args);
            };
          });
          for (let i = 0; i < 3; i++) {
            await page.evaluate(() => {
              const panel = document.createElement('div');
              panel.setAttribute('data-radix-popper-content-wrapper', '');
              panel.innerHTML = '<span role="tooltip">Copy to clipboard</span>' +
                '<a data-astro-prefetch="viewport" href="/guide">Guide</a>';
              document.body.appendChild(panel);
            });
            await flush(page);
            const panel = page.locator('[data-radix-popper-content-wrapper]');
            const tooltip = panel.getByRole('tooltip');
            assert.equal(await tooltip.textContent(), 'Копіювати до буфера обміну');
            assert.equal(await panel.locator('a').getAttribute('data-astro-prefetch'), 'hover');
            await tooltip.evaluate(node => { node.textContent = 'Copied!'; });
            await flush(page);
            assert.equal(await tooltip.textContent(), 'Скопійовано!');
            await panel.evaluate(node => node.remove());
            await flush(page);
          }
          assert.equal(await page.evaluate(() => window.portalScans), 0);
        });
      });

      await t.test('unrelated element updates do not rescan cards', async () => {
        await withPage(browser, {}, async page => {
          await flush(page);
          await page.evaluate(() => {
            window.cardScans = 0;
            window.leafCardQueries = 0;
            const query = document.querySelectorAll.bind(document);
            document.querySelectorAll = (selector, ...args) => {
              if (selector === 'article') cardScans++;
              return query(selector, ...args);
            };
          });
          // Separate frames model repeated search results, support messages and
          // article content updates rather than a single coalesced mutation.
          for (let update = 0; update < 12; update++) {
            await page.evaluate(() => {
              for (const root of [document.querySelector('article'), document.querySelector('#cs-widget-container'), document.body]) {
                const content = document.createElement('div');
                content.innerHTML = '<p>Updated content <span>with nested markup</span></p>';
                root.appendChild(content);
                content.remove();
                const leaf = document.createElement('span');
                leaf.textContent = 'Updated text';
                const query = leaf.querySelector.bind(leaf);
                leaf.querySelector = selector => {
                  if (selector.includes('card')) leafCardQueries++;
                  return query(selector);
                };
                root.appendChild(leaf);
                leaf.remove();
              }
            });
            await flush(page);
          }
          assert.equal(await page.evaluate(() => cardScans), 0);
          assert.equal(await page.evaluate(() => leafCardQueries), 0);
          const pendingScan = await page.evaluate(async () => {
            document.dispatchEvent(new Event('astro:page-load'));
            const card = document.createElement('a');
            card.className = 'fern-card';
            let checks = 0;
            const matches = card.matches.bind(card);
            card.matches = selector => { if (selector.includes('.fern-card')) checks++; return matches(selector); };
            document.querySelector('article').append(card);
            await new Promise(requestAnimationFrame);
            return { checks, registered: card.classList.contains('sixmm-content-card') };
          });
          assert.deepEqual(pendingScan, { checks: 0, registered: true });
          // New targets still register, including direct children whose target
          // selector depends on an ancestor outside the added subtree.
          for (const [container, child, effect] of [
            ['<article><div class="fern-card-group"></div></article>', '<a class="fern-card">Card</a>', 'sixmm-content-card'],
            ['<article><div class="sixmm-stat-grid"></div></article>', '<div>Statistic</div>', 'sixmm-content-card'],
            ['<footer class="fern-layout-footer"><nav class="fern-footer-nav"></nav></footer>', '<a>Next page</a>', 'sixmm-content-card'],
            ['<div class="sixmm-language-menu-enhanced"><div class="fern-language-selector-radio-group"></div></div>', '<a class="fern-language-dropdown-item">Language</a>', 'sixmm-language-option-effect'],
            ['<div class="fern-language-dropdown-content"><div class="fern-language-selector-radio-group"></div></div>', '<a class="fern-language-dropdown-item" role="menuitemradio" href="/guide"><span class="fern-language-dropdown-item-label">English</span></a>', 'sixmm-language-option-effect'],
            ['<div class="sixmm-mobile-language-dialog-options"></div>', '<button class="sixmm-mobile-language-dialog-option">Language</button>', 'sixmm-language-option-effect'],
          ]) {
            await page.evaluate(({ container, child }) => {
              const wrapper = document.createElement('section');
              wrapper.id = 'dynamic-effect-fixture';
              wrapper.innerHTML = container;
              document.body.appendChild(wrapper);
              let parent = wrapper;
              while (parent.firstElementChild) parent = parent.firstElementChild;
              parent.insertAdjacentHTML('beforeend', child);
              window.dynamicEffectTarget = parent.lastElementChild;
            }, { container, child });
            await flush(page);
            assert.equal(await page.evaluate(effect => dynamicEffectTarget.classList.contains(effect), effect), true);
            const beforeRemoval = await page.evaluate(() => cardScans);
            await page.evaluate(() => dynamicEffectTarget.remove());
            await flush(page);
            assert.equal(await page.evaluate(() => cardScans), beforeRemoval + 1, 'Detached targets must trigger group cleanup');
            await page.locator('#dynamic-effect-fixture').evaluate(node => node.remove());
            await flush(page);
          }
        });
      });

      await t.test('replacing code toolbars walks each control once and keeps pending roots observed', async () => {
        await withPage(browser, { pathname: '/uk/guide' }, async page => {
          await page.evaluate(() => {
            const create = document.createTreeWalker;
            window.toolbarWalks = 0;
            document.createTreeWalker = function (root, ...args) {
              if (root.matches?.('.fern-copy-button')) window.toolbarWalks++;
              return create.call(this, root, ...args);
            };
            const block = '<div class="fern-code-block"><pre><code>Search</code></pre>' +
              '<button class="fern-copy-button" aria-label="Copy to clipboard"></button></div>';
            document.querySelector('main').innerHTML = '<article>' + block.repeat(24) + '</article>' +
              '<astro-island component-url="/FooterIsland.test.js"><button id="pending">Search</button></astro-island>';
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          const copies = page.locator('.fern-copy-button');
          assert.deepEqual(await copies.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))),
            Array(24).fill('Копіювати до буфера обміну'));
          assert.equal(await page.evaluate(() => window.toolbarWalks), 24, 'Do not walk the same controls after our own writes');
          assert.equal(await page.locator('pre code').first().textContent(), 'Search');
          assert.equal(await page.locator('#pending').textContent(), 'Search');
          await copies.first().evaluate(button => button.setAttribute('aria-label', 'Copied!'));
          await page.locator('astro-island').evaluate(root => root.setAttribute('data-fern-hydrated', ''));
          await flush(page);
          assert.equal(await copies.first().getAttribute('aria-label'), 'Скопійовано!');
          assert.equal(await page.locator('#pending').textContent(), 'Пошук');
        });
      });

      await t.test('incremental label writes skip their own mutations and retain component updates', async () => {
        await withPage(browser, { pathname: '/uk/guide', markup: `
          <header id="fern-header"><button id="search">Search</button></header>
          <main><article><div class="fern-code-block">
            ${'<button class="fern-copy-button">Copy to clipboard</button>'.repeat(24)}
          </div></article>
          <sixmm-test-label class="fern-copy-button"></sixmm-test-label></main>` }, async page => {
          await page.evaluate(() => {
            const create = document.createTreeWalker;
            window.labelWalks = 0;
            document.createTreeWalker = function (root, ...args) {
              if (root.matches?.('button.fern-copy-button')) window.labelWalks++;
              return create.call(this, root, ...args);
            };
          });
          const buttons = page.locator('button.fern-copy-button');
          for (const [source, label] of [['Copied!', 'Скопійовано!'], ['Copy to clipboard', 'Копіювати до буфера обміну']]) {
            await buttons.evaluateAll((nodes, value) => {
              window.labelWalks = 0;
              for (const node of nodes) {
                node.firstChild.nodeValue = value;
                node.setAttribute('aria-label', value);
                node.title = value;
              }
            }, source);
            await flush(page);
            assert.deepEqual(await buttons.evaluateAll(nodes => nodes.map(node => [node.textContent, node.getAttribute('aria-label'), node.title])),
              Array(24).fill([label, label, label]));
            assert.equal(await page.evaluate(() => window.labelWalks), 24);
          }
          await page.evaluate(() => {
            customElements.define('sixmm-test-label', class extends HTMLElement {
              static get observedAttributes() { return ['title']; }
              attributeChangedCallback(name, oldValue, value) {
                if (value === 'Скопійовано!') document.getElementById('search').textContent = 'Copy page';
              }
            });
            document.querySelector('sixmm-test-label').title = 'Copied!';
          });
          await page.waitForFunction(() => document.getElementById('search').textContent === 'Копіювати сторінку');
        });
      });

      await t.test('nested UI controls share the parent observer and are rediscovered after a move', async () => {
        await withPage(browser, { pathname: '/uk/guide', markup: `
          <header id="fern-header">
            <button class="fern-copy-button" id="nested-control">Search</button>
            ${'<button class="fern-copy-button">Search</button>'.repeat(23)}
          </header>
          <main><article>Guide</article></main>` }, async page => {
          const control = page.locator('#nested-control');
          assert.equal(await control.textContent(), 'Пошук');
          await page.evaluate(() => {
            const observe = MutationObserver.prototype.observe;
            window.observedLabels = [];
            MutationObserver.prototype.observe = function (target, options) {
              if (options?.attributeFilter?.includes('data-fern-hydrated')) window.observedLabels.push(target.id);
              observe.call(this, target, options);
            };
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.deepEqual(await page.evaluate(() => observedLabels), ['fern-header']);
          await control.evaluate(node => { node.textContent = 'Search'; });
          await page.waitForFunction(() => document.getElementById('nested-control').textContent === 'Пошук');
          await control.evaluate(node => document.body.appendChild(node));
          await page.waitForFunction(() => observedLabels.includes('nested-control'));
          await control.evaluate(node => { node.textContent = 'Search'; });
          await page.waitForFunction(() => document.getElementById('nested-control').textContent === 'Пошук');
        });
      });

      await t.test('card glow skips invisible and unchanged values without changing the fade', async () => {
        await withPage(browser, { markup: `<main><article>
          <div class="fern-card-group" style="display:flex;justify-content:space-between;width:900px">
            <a class="fern-card" id="near-card" style="display:block;width:120px;height:96px" href="#near">Near</a>
            <a class="fern-card" id="far-card" style="display:block;width:120px;height:96px" href="#far">Far</a>
          </div></article></main>` }, async page => {
          const result = await page.evaluate(async () => {
            const near = document.getElementById('near-card');
            const far = document.getElementById('far-card');
            const intensity = '--sixmm-card-intensity';
            const x = '--sixmm-card-x';
            const writes = { near: 0, far: 0, nearX: 0 };
            for (const [key, card] of Object.entries({ near, far })) {
              const write = card.style.setProperty.bind(card.style);
              card.style.setProperty = (name, value) => {
                if (name === intensity) writes[key]++;
                if (key === 'near' && name === x) writes.nearX++;
                return write(name, value);
              };
            }
            async function move(card, offset) {
              const { left, top } = card.getBoundingClientRect();
              card.dispatchEvent(new PointerEvent('pointermove', {
                pointerType: 'mouse', bubbles: true, clientX: left + offset, clientY: top + 40,
              }));
              await new Promise(requestAnimationFrame);
            }
            await move(near, 25);
            const first = {
              near: near.style.getPropertyValue(intensity),
              far: getComputedStyle(far, '::before').opacity,
              farX: far.style.getPropertyValue(x),
            };
            await move(near, 35);
            // The card is still translating vertically. Its horizontal
            // position stays fixed, so this frame only needs the new Y.
            await move(near, 35);
            const steady = { x: near.style.getPropertyValue(x), writes: { ...writes } };
            async function settleGlow() {
              for (const animation of document.getAnimations()) {
                if (animation.transitionProperty === 'opacity') animation.finish();
              }
              for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
            }
            await settleGlow();
            await move(far, 30);
            const fading = {
              near: near.style.getPropertyValue(intensity),
              nearX: parseFloat(near.style.getPropertyValue(x)),
              far: far.style.getPropertyValue(intensity),
            };
            await settleGlow();
            const previousWrites = writes.nearX;
            await move(far, 45);
            const hiddenWrites = writes.nearX - previousWrites;
            document.dispatchEvent(new Event('scroll'));
            const reset = far.style.getPropertyValue(intensity);
            const hovered = far.hasAttribute('data-sixmm-card-hovered');
            await move(near, 65);
            return { first, steady, fading, reset, hovered, hiddenWrites,
              restored: [near.style.getPropertyValue(x), near.style.getPropertyValue(intensity)] };
          });
          assert.deepEqual(result.first, { near: '1.000', far: '0', farX: '' });
          assert.deepEqual(result.steady, { x: '35px', writes: { near: 1, far: 0, nearX: 2 } });
          assert.equal(result.fading.near, '0.000');
          assert.ok(result.fading.nearX > 700, 'A fading gradient must keep following the pointer');
          assert.equal(result.fading.far, '1.000');
          assert.equal(result.reset, '0.000');
          assert.equal(result.hovered, false);
          assert.equal(result.hiddenWrites, 0, 'A fully faded card needs no coordinate writes');
          assert.deepEqual(result.restored, ['65px', '1.000']);
        });
      });

      await t.test('moving a live card releases its old group and clears a detached hover', async () => {
        await withPage(browser, { markup: `<main><article>
          <div class="fern-card-group" id="original">
            <a class="fern-card" id="first" href="#first"><span>First</span></a>
            <a class="fern-card" id="moving" href="#moving">Moving</a>
          </div><div class="fern-card-group" id="next"></div>
          <aside id="excluded"></aside>
          </article></main>` }, async page => {
          const moved = page.locator('#moving');
          await moved.hover();
          await flush(page);
          assert.equal(await moved.getAttribute('data-sixmm-card-hovered'), 'true');
          await moved.evaluate(card => {
            window.movedReads = 0;
            const read = card.getBoundingClientRect.bind(card);
            card.getBoundingClientRect = () => { window.movedReads++; return read(); };
            document.getElementById('next').append(card);
          });
          await flush(page);
          assert.equal(await moved.getAttribute('data-sixmm-card-hovered'), null);
          assert.equal(await moved.evaluate(card => card.style.getPropertyValue('--sixmm-card-intensity')), '0.000');
          await page.evaluate(() => { window.movedReads = 0; });
          await page.locator('#first span').hover();
          await flush(page);
          assert.equal(await page.evaluate(() => movedReads), 0, 'The old group must stop measuring the moved card');
          await moved.hover();
          await flush(page);
          assert.equal(await moved.evaluate(card => card.style.getPropertyValue('--sixmm-card-intensity')), '1.000');
          await moved.evaluate(card => document.getElementById('excluded').append(card));
          await flush(page);
          assert.equal(await moved.getAttribute('data-sixmm-card-hovered'), null);
          assert.equal(await moved.evaluate(card => card.classList.contains('sixmm-content-card')), false);
          await moved.evaluate(card => document.getElementById('original').append(card));
          await flush(page);
          await moved.hover();
          await flush(page);
          assert.equal(await moved.getAttribute('data-sixmm-card-hovered'), 'true');
        });
      });

      await t.test('late cards retain their existing effects after body replacements', async () => {
        await withPage(browser, {}, async page => {
          for (let swap = 0; swap < 2; swap++) {
            await page.evaluate(() => {
              document.dispatchEvent(new Event('astro:before-swap'));
              const nextBody = document.createElement('body');
              while (document.body.firstChild) nextBody.appendChild(document.body.firstChild);
              document.body.replaceWith(nextBody);
              document.dispatchEvent(new Event('astro:page-load'));
            });
            await flush(page);
            await page.evaluate(() => {
              const group = document.createElement('div');
              group.className = 'fern-card-group';
              const card = document.createElement('a');
              card.className = 'fern-card';
              card.textContent = 'Existing card content';
              card.style.cssText = 'display:block;width:220px;height:120px';
              group.appendChild(card);
              document.querySelector('article').appendChild(group);
            });
            await flush(page);
            const card = page.locator('.fern-card').last();
            assert.equal(await card.evaluate(node => node.classList.contains('sixmm-content-card')), true);
            await card.hover();
            await flush(page);
            assert.equal(await card.getAttribute('data-sixmm-card-hovered'), 'true');
            assert.equal(await card.evaluate(node => node.style.getPropertyValue('--sixmm-card-intensity')), '1.000');
            await page.evaluate(() => document.dispatchEvent(new Event('pointerleave')));
            assert.equal(await card.getAttribute('data-sixmm-card-hovered'), null);
          }
        });
      });
    });

    test('support widget', options, async t => {
      await t.test('SDK failure, retry and a late native launcher never duplicate support', async () => {
        // Start without the usual fixture's pre-mounted SDK, launcher or iframe.
        const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
        const failures = [];
        page.on('pageerror', error => failures.push(error.message));
        let attempts = 0;
        try {
          page.setDefaultTimeout(8000);
          await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin === origin) return route.fulfill({
              contentType: 'text/html', body: '<!doctype html><main><article>Support</article></main>',
            });
            if (url.href !== 'https://widget.chatvow.com/widget/widget.js') {
              failures.push(url.href);
              return route.abort();
            }
            if (++attempts === 1) return route.abort();
            return route.fulfill({ contentType: 'application/javascript', body: `
              window.mountSupport = () => {
                const bubble = document.createElement('button');
                bubble.id = 'cs-widget-bubble';
                const panel = document.createElement('div');
                panel.id = 'cs-widget-container';
                panel.style.display = 'none';
                document.body.append(bubble, panel);
              };` });
          });
          await page.goto(origin + '/zh-CN/guide');
          await page.evaluate(() => {
            const timeout = window.setTimeout;
            const clear = window.clearTimeout;
            const pending = new Set();
            window.syncRetryCount = () => pending.size;
            window.clearTimeout = id => { pending.delete(id); clear(id); };
            window.setTimeout = (fn, delay, ...args) => {
              if (delay === 100) {
                const id = timeout(() => { pending.delete(id); fn(...args); }, delay);
                pending.add(id);
                return id;
              }
              if (delay === 12000) {
                window.expireSdkDeadline = fn;
                return timeout(fn, 120000);
              }
              return timeout(fn, delay, ...args);
            };
            window.loadWithChangedTheme = () => {
              document.documentElement.dataset.theme = 'dark';
              document.dispatchEvent(new Event('astro:page-load'));
              delete document.documentElement.dataset.theme;
              return pending.size;
            };
            // Queue both settings before the SDK's own error handler runs.
            document.addEventListener('error', event => {
              if (event.target.dataset?.sixmmSupportWidget === 'true') window.beforeFailure = window.loadWithChangedTheme();
            }, true);
          });
          await page.addStyleTag({ content: await readAsset('styles.css') });
          for (const file of ['language-modal.js', 'support-widget.js']) {
            await page.addScriptTag({ content: await readAsset(file) });
          }
          const contact = page.locator('.sixmm-support-fallback a');
          const retry = page.locator('.sixmm-support-fallback button');
          await retry.waitFor();
          assert.deepEqual(await page.evaluate(() => [window.beforeFailure, window.syncRetryCount()]), [2, 0],
            'A failed script must cancel both language and theme retries');
          assert.equal(await contact.getAttribute('href'), '/zh-CN/resources/contact/support');
          assert.equal(await contact.innerText(), '联系支持');
          assert.equal(await retry.innerText(), '重试');
          assert.equal(await retry.getAttribute('aria-label'), '重试 · 打开在线客服');
          const writes = await page.locator('.sixmm-support-fallback').evaluate(fallback => {
            const observer = new MutationObserver(() => {});
            observer.observe(fallback, { attributes: true, childList: true, subtree: true });
            document.dispatchEvent(new Event('astro:page-load'));
            const count = observer.takeRecords().length;
            observer.disconnect();
            return count;
          });
          assert.equal(writes, 0, 'Same-locale navigation should leave existing fallback controls alone');
          await page.evaluate(() => {
            document.body.replaceChildren();
            history.pushState({}, '', '/guide');
            document.dispatchEvent(new Event('astro:page-load'));
          });
          assert.equal(await contact.getAttribute('href'), '/resources/contact/support');
          assert.equal(await contact.innerText(), 'Contact support');
          assert.equal(await retry.innerText(), 'Retry');
          assert.equal(attempts, 1);
          assert.equal(await page.evaluate(() => window.syncRetryCount()), 0, 'Page changes must not restart failed SDK retries');
          await retry.press('Enter');
          await page.waitForFunction(() => typeof window.mountSupport === 'function');
          const delayed = await page.evaluate(() => {
            window.expireSdkDeadline();
            return window.loadWithChangedTheme();
          });
          assert.equal(delayed, 2, 'A delayed SDK after manual retry can still accept both settings');
          assert.equal(await contact.isVisible(), true, 'A slow SDK keeps the direct link');
          assert.equal(await retry.isVisible(), false, 'Never start a second SDK while one can still mount');
          await page.evaluate(() => window.mountSupport());
          await contact.waitFor({ state: 'detached' });
          await page.evaluate(() => document.dispatchEvent(new Event('astro:page-load')));
          assert.equal(await page.locator('#cs-widget-bubble').count(), 1);
          assert.equal(await page.locator('script[data-sixmm-support-widget]').count(), 1);
          assert.equal(attempts, 2);
          assert.deepEqual(failures, []);
        } finally { await page.close(); }
      });

      await t.test('support controls mounted after a body replacement retain keyboard access', async () => {
        await withPage(browser, {}, async page => {
          for (let swap = 0; swap < 2; swap++) {
            await page.evaluate(() => {
              const nextBody = document.createElement('body');
              while (document.body.firstChild) nextBody.appendChild(document.body.firstChild);
              document.body.replaceWith(nextBody);
              document.dispatchEvent(new Event('astro:page-load'));
            });
            await flush(page);
            await page.evaluate(() => {
              document.getElementById('cs-widget-bubble').remove();
              document.getElementById('cs-widget-container').remove();
            });
            await flush(page);
            await page.evaluate(() => {
              const bubble = document.createElement('div');
              bubble.id = 'cs-widget-bubble';
              bubble.textContent = 'Support';
              bubble.onclick = () => { widgetCalls.push(['open']); window.CSWidget.open(); };
              const container = document.createElement('div');
              container.id = 'cs-widget-container';
              container.style.display = 'none';
              document.body.append(bubble, container);
            });
            await flush(page);
            const bubble = page.locator('#cs-widget-bubble');
            assert.equal(await bubble.getAttribute('role'), 'button');
            assert.equal(await bubble.getAttribute('tabindex'), '0');
            const opens = await page.evaluate(() => widgetCalls.filter(([kind]) => kind === 'open').length);
            await bubble.press('Enter');
            await flush(page);
            assert.equal(await page.evaluate(() => widgetCalls.filter(([kind]) => kind === 'open').length), opens + 1);
            assert.equal(await bubble.getAttribute('aria-expanded'), 'true');
          }
        });
      });

      await t.test('delayed support SDK coalesces retries and receives the current host settings', async () => {
        await withPage(browser, {}, async page => {
          await page.evaluate(() => {
            window.readySupportSDK = window.CSWidget;
            window.CSWidget = undefined;
            const nativeTimeout = window.setTimeout;
            const nativeClearTimeout = window.clearTimeout;
            const pending = window.supportSyncTimers = new Map();
            let nextId = -1;
            window.setTimeout = (callback, delay, ...args) => {
              if (delay !== 100) return nativeTimeout(callback, delay, ...args);
              const id = nextId--;
              pending.set(id, callback);
              return id;
            };
            window.clearTimeout = id => {
              if (!pending.delete(id)) nativeClearTimeout(id);
            };
            history.replaceState({}, '', '/ja/guide');
            document.documentElement.classList.replace('light', 'dark');
            widgetCalls.length = 0;
            for (let event = 0; event < 50; event++) document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.equal(await page.evaluate(() => supportSyncTimers.size), 2);
          await page.evaluate(() => {
            window.CSWidget = window.readySupportSDK;
            for (const [id, callback] of [...supportSyncTimers]) {
              if (supportSyncTimers.delete(id)) callback();
            }
          });
          await flush(page);
          assert.equal(await page.evaluate(() => supportSyncTimers.size), 0);
          assert.deepEqual(await page.evaluate(() => widgetCalls.slice().sort()), [['lang', 'ja'], ['theme', 'dark']]);
        });
      });

      await t.test('support scroll locks survive a swap and stay cleared after closing', async () => {
        await withPage(browser, {}, async page => {
          const expected = await page.evaluate(() => {
            window.scrollLockProperties = ['overflow', 'position', 'top', 'left', 'right', 'width', 'background', 'padding-right'];
            window.readScrollLocks = () => [document.body, document.documentElement].map(element =>
              scrollLockProperties.map(name => [name, element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]));
            // Model the external SDK's scroll lock; the host must carry it over
            // when Astro replaces the body, then respect the SDK's close cleanup.
            window.CSWidget.open();
            for (const element of [document.body, document.documentElement]) {
              element.style.cssText = 'overflow:hidden!important;position:fixed;top:-120px;left:0;right:0;width:100%;background:rgb(1,2,3);padding-right:12px';
            }
            const expected = readScrollLocks();
            const event = new Event('astro:before-swap');
            event.newDocument = document.implementation.createHTMLDocument();
            document.dispatchEvent(event);
            const body = event.newDocument.body;
            body.replaceChildren(...document.body.childNodes);
            document.body.replaceWith(body);
            document.documentElement.style.cssText = '';
            document.dispatchEvent(new Event('astro:page-load'));
            return expected;
          });
          await flush(page);
          assert.deepEqual(await page.evaluate(() => readScrollLocks()), expected);
          assert.equal(await page.locator('#cs-widget-container').evaluate(node => node.style.display), 'block');
          await page.evaluate(() => {
            window.CSWidget.close();
            for (const element of [document.body, document.documentElement]) {
              for (const name of scrollLockProperties) element.style.removeProperty(name);
            }
            for (let repeat = 0; repeat < 3; repeat++) document.dispatchEvent(new Event('astro:page-load'));
            const spacer = document.createElement('div');
            spacer.style.height = '3000px';
            document.body.appendChild(spacer);
          });
          await flush(page);
          assert.equal(await page.locator('#cs-widget-container').evaluate(node => node.style.display), 'none');
          assert.equal(await page.evaluate(() => readScrollLocks().flat().every(([, value, priority]) => !value && !priority)), true);
          await page.evaluate(() => window.scrollTo(0, 120));
          await flush(page);
          assert.ok(await page.evaluate(() => window.scrollY > 0), 'The page must scroll again after support closes');
        });
      });

      await t.test('closing support during a delayed page swap keeps the new page scrollable', async () => {
        await withPage(browser, { mobile: true }, async page => {
          await page.evaluate(() => {
            // The SDK unlocks the current document on close. The router can
            // finish loading the new page after that cleanup has already run.
            const close = window.CSWidget.close;
            window.CSWidget.close = () => {
              close();
              document.getElementById('cs-widget-overlay').remove();
              document.body.style.cssText = 'padding-right:3px';
              document.documentElement.style.cssText = '';
            };
            window.CSWidget.open();
            const overlay = document.createElement('div');
            overlay.id = 'cs-widget-overlay';
            document.body.appendChild(overlay);
            document.body.style.cssText = 'position:fixed;top:-120px;width:100%;padding-right:12px';
            document.documentElement.style.cssText = 'overflow:hidden!important';
            const event = new Event('astro:before-swap');
            event.newDocument = document.implementation.createHTMLDocument();
            document.dispatchEvent(event);
            const body = event.newDocument.body;
            body.replaceChildren(...document.body.childNodes);
            document.body.replaceWith(body);
            document.dispatchEvent(new Event('astro:after-swap'));
          });
          await page.locator('.sixmm-support-status button').last().click();
          await flush(page);
          assert.equal(await page.locator('#cs-widget-container').isVisible(), false);
          await page.evaluate(() => {
            document.dispatchEvent(new Event('astro:page-load'));
            document.querySelector('article').style.height = '3000px';
            window.scrollTo({ top: 120, behavior: 'instant' });
          });
          await flush(page);
          assert.deepEqual(await page.evaluate(() => [
            document.documentElement.style.overflow, document.body.style.position,
            document.body.style.top, document.body.style.paddingRight, window.scrollY > 0,
          ]), ['', '', '', '3px', true]);
          assert.equal(await page.locator('#cs-widget-overlay').count(), 0);
          assert.equal(await page.evaluate(() => document.querySelector('#cs-widget-container iframe') === window.originalSupportFrame), true);
        });
      });

      await t.test('completed swaps do not restore retired support controls', async () => {
        await withPage(browser, {}, async page => {
          await page.evaluate(() => {
            const event = new Event('astro:before-swap');
            event.newDocument = document.implementation.createHTMLDocument();
            document.dispatchEvent(event);
            document.dispatchEvent(new Event('astro:page-load'));
          });
          await flush(page);
          assert.equal(await page.evaluate(() => document.querySelector('#cs-widget-container iframe') === window.originalSupportFrame), true);
          await page.evaluate(() => {
            const oldBubble = document.getElementById('cs-widget-bubble');
            const oldContainer = document.getElementById('cs-widget-container');
            const nextContainer = oldContainer.cloneNode(true);
            const nextBubble = oldBubble.cloneNode(true);
            nextBubble.onclick = () => window.clonedBubbleClicks++;
            window.clonedBubbleClicks = 0;
            oldBubble.replaceWith(nextBubble);
            oldContainer.replaceWith(nextContainer);
          });
          await flush(page);
          await page.evaluate(() => document.dispatchEvent(new Event('astro:page-load')));
          await flush(page);
          assert.equal(await page.locator('#cs-widget-bubble').count(), 1);
          assert.equal(await page.locator('#cs-widget-container').count(), 1);
          assert.equal(await page.evaluate(() => window.originalSupportFrame.isConnected), false);
          assert.equal(await page.locator('.sixmm-support-status').count(), 1);
          assert.equal(await page.evaluate(() => {
            const event = new KeyboardEvent('keydown', { key: ' ', cancelable: true });
            document.getElementById('cs-widget-bubble').dispatchEvent(event);
            return event.defaultPrevented && window.clonedBubbleClicks === 1;
          }), true, 'A copied launcher needs its own keyboard listener');
        });
      });

      await t.test('unrelated body insertions skip mounted support controls but keep language changes', async () => {
        await withPage(browser, {}, async page => {
          const counts = await page.evaluate(async () => {
            const panel = document.getElementById('cs-widget-container');
            const query = panel.querySelector;
            let scans = 0;
            panel.querySelector = function (selector) {
              if (selector === 'iframe') scans++;
              return query.call(this, selector);
            };
            const portal = document.createElement('div');
            for (let index = 0; index < 10; index++) {
              document.body.appendChild(portal);
              await Promise.resolve();
              portal.remove();
              await Promise.resolve();
            }
            const unrelated = scans;
            history.pushState({}, '', '/zh-CN/guide');
            document.body.appendChild(portal);
            await Promise.resolve();
            return { unrelated, scans };
          });
          assert.deepEqual(counts, { unrelated: 0, scans: 1 });
          assert.equal(await page.locator('iframe').getAttribute('title'), '打开在线客服');
        });
      });

      await t.test('late support frames mount and retire without a style change', async () => {
        await withPage(browser, {}, async page => {
          const status = page.locator('.sixmm-support-status');
          await page.evaluate(() => {
            const panel = document.getElementById('cs-widget-container');
            const wrapper = document.createElement('div');
            panel.querySelector('iframe').replaceWith(wrapper);
            window.frameWrapper = wrapper;
          });
          await flush(page);
          assert.equal(await status.count(), 0, 'Remove the retired frame’s loading and retry controls');
          await page.evaluate(() => {
            const frame = document.createElement('iframe');
            frame.src = '/frame';
            window.frameWrapper.appendChild(frame);
          });
          await flush(page);
          assert.equal(await status.count(), 1);
          assert.equal(await status.getAttribute('data-state'), 'loading');
          assert.equal(await page.locator('iframe').getAttribute('title'),
            await page.locator('#cs-widget-bubble').getAttribute('aria-label'));
          await page.evaluate(() => window.originalSupportFrame.dispatchEvent(new Event('error')));
          assert.equal(await status.getAttribute('data-state'), 'loading');
          await page.locator('iframe').evaluate(frame => frame.dispatchEvent(new Event('error')));
          assert.equal(await status.getAttribute('data-state'), 'error');
        });
      });

      await t.test('a retained support iframe can acquire a new window during a swap', async () => {
        await withPage(browser, { mobile: true }, async page => {
          const result = await page.evaluate(() => {
            const frame = document.querySelector('#cs-widget-container iframe');
            const panel = document.getElementById('cs-widget-container');
            const status = document.querySelector('.sixmm-support-status');
            const ready = () => new MessageEvent('message', {
              source: frame.contentWindow, origin: location.origin, data: { type: 'cs-widget-ready' },
            });
            const loaded = () => document.dispatchEvent(new Event('astro:page-load'));
            const remount = () => {
              // Without moveBefore, moving an iframe recreates its browsing context.
              panel.remove();
              document.body.appendChild(panel);
            };
            const retired = ready();
            window.dispatchEvent(ready());
            loaded();
            const initial = status.hidden;
            remount();
            loaded();
            window.dispatchEvent(retired);
            const pending = [frame.contentWindow !== retired.source, status.hidden, status.dataset.state];
            const deadline = window.expireSupportDeadline;
            loaded();
            window.expireSupportDeadline();
            const timedOut = [deadline === window.expireSupportDeadline, status.dataset.state];
            window.dispatchEvent(ready());
            const recovered = status.hidden;
            remount();
            window.dispatchEvent(ready());
            loaded();
            return { initial, pending, timedOut, recovered, earlyReady: status.hidden,
              statuses: document.querySelectorAll('.sixmm-support-status').length };
          });
          assert.deepEqual(result, {
            initial: true, pending: [true, false, 'loading'], timedOut: [true, 'error'],
            recovered: true, earlyReady: true, statuses: 1,
          });
        });
      });

      await t.test('replaced support frames keep a single current loading status', async () => {
        await withPage(browser, {}, async page => {
          for (let replacement = 0; replacement < 2; replacement++) {
            await page.evaluate(() => {
              const container = document.getElementById('cs-widget-container');
              const oldFrame = container.querySelector('iframe');
              window.retiredSupportMessage = new MessageEvent('message', {
                source: oldFrame.contentWindow,
                origin: location.origin,
                data: { type: 'cs-widget-browser-theme' },
              });
              const nextFrame = document.createElement('iframe');
              nextFrame.src = '/frame';
              oldFrame.replaceWith(nextFrame);
            });
            await flush(page);
            const status = page.locator('.sixmm-support-status');
            assert.equal(await status.count(), 1);
            await page.evaluate(() => window.dispatchEvent(window.retiredSupportMessage));
            await flush(page);
            assert.equal(await status.evaluate(node => node.hidden), false);
            await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
              source: document.querySelector('#cs-widget-container iframe').contentWindow,
              origin: location.origin,
              data: { type: 'cs-widget-browser-theme' },
            })));
            await flush(page);
            assert.equal(await status.evaluate(node => node.hidden), true);
          }
        });
      });

      await t.test('support timeout, explicit retry and trusted readiness remain usable', async () => {
        await withPage(browser, {}, async page => {
          await page.locator('#cs-widget-bubble').press('Enter');
          await flush(page);
          const status = page.locator('.sixmm-support-status');
          assert.equal(await status.getAttribute('data-state'), 'loading');
          await page.evaluate(() => window.expireSupportDeadline());
          await flush(page);
          assert.equal(await status.getAttribute('data-state'), 'error');
          await status.locator('button').first().click();
          assert.equal(await status.getAttribute('data-state'), 'loading');
          for (const trusted of [false, true]) {
            await page.evaluate(trusted => {
              const frame = document.querySelector('#cs-widget-container iframe');
              window.dispatchEvent(new MessageEvent('message', {
                source: frame.contentWindow,
                origin: trusted ? location.origin : 'https://untrusted.test',
                data: { type: 'cs-widget-ready' },
              }));
            }, trusted);
            await flush(page);
            assert.equal(await status.evaluate(node => node.hidden), trusted);
          }
          await page.locator('iframe').evaluate(frame => frame.dispatchEvent(new Event('error')));
          await flush(page);
          assert.equal(await status.evaluate(node => node.hidden), true, 'A late iframe error must not cover an active conversation');
        });
      });
    });
  });
}
