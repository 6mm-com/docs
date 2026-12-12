import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// Exercise the real Fern preview rather than the offline routing fixture.
const base = new URL(process.argv[2] || 'http://127.0.0.1:3010');
assert.ok(base.origin === 'https://docs.6mm.com' ||
  (base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname)),
  'Use the public docs or a local Fern preview');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  if (base.hostname !== 'docs.6mm.com') {
    // A local renderer check should not contact the live support tenant.
    await page.route('https://widget.chatvow.com/**', route => route.abort());
  }
  const route = '/developer-api/rest-api/order';
  const response = await page.goto(new URL(`/zh-CN${route}?source=preview-smoke`, base).href);
  assert.equal(response?.status(), 200);
  await page.waitForFunction(() => typeof window.__sixmmNavigateDocsLocale === 'function');
  const article = page.locator('main article').first();
  await article.waitFor();
  const title = page.locator('main h1').first();
  const chinese = await title.textContent();

  await page.mouse.move(700, 420);
  await page.mouse.wheel(0, 800);
  await page.waitForFunction(() => scrollY > 500);

  const section = page.locator('#fern-toc a[href^="#"]').nth(1);
  const anchor = decodeURIComponent((await section.getAttribute('href')).slice(1));
  await section.click();
  await page.waitForFunction(anchor => decodeURIComponent(location.hash.slice(1)) === anchor, anchor);
  await page.waitForFunction(anchor => {
    const heading = document.getElementById(anchor);
    return heading && Math.abs(heading.getBoundingClientRect().top) < innerHeight / 2;
  }, anchor);
  assert.ok(await page.evaluate(() => scrollY) > 0);
  const canonical = await page.evaluate(anchor => {
    const target = document.getElementById(anchor);
    return target.dataset.sixmmAnchorTarget || target.dataset.sixmmCanonicalAnchor ||
      target.previousElementSibling?.dataset.sixmmAnchorTarget ||
      target.previousElementSibling?.dataset.sixmmCanonicalAnchor || anchor;
  }, anchor);

  const previousTheme = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  await page.locator('.sixmm-theme-trigger:visible').first().click();
  await page.waitForFunction(previous => document.documentElement.classList.contains('dark') !== previous, previousTheme);

  // Local Fern preview can use a full navigation instead of a client swap.
  async function switchSection(locale, path, id) {
    const navigated = page.waitForURL(url => url.pathname.replace(/\/$/, '') === path, { waitUntil: 'commit' });
    await Promise.all([
      navigated,
      page.evaluate(locale => { void window.__sixmmNavigateDocsLocale(locale); }, locale).catch(error => {
        if (!error.message.includes('Execution context was destroyed')) throw error;
      }),
    ]);
    await page.waitForFunction(lang => document.documentElement.lang === lang, locale || 'en');
    const localized = new URL(page.url());
    assert.equal(localized.search, '?source=preview-smoke');
    assert.equal(decodeURIComponent(localized.hash.slice(1)), id);
    await page.waitForFunction(id => {
      const target = document.getElementById(id);
      if (!target || scrollY === 0) return false;
      const top = target.getBoundingClientRect().top;
      return top >= 0 && top < innerHeight;
    }, id);
  }

  await switchSection('ja', `/ja${route}`, canonical);
  assert.notEqual(await title.textContent(), chinese);

  const java = '/sdk/agent-sdk/java/overview';
  await page.goto(new URL(`${java}?source=preview-smoke#configuration`, base).href);
  await page.waitForFunction(() => typeof window.__sixmmNavigateDocsLocale === 'function');
  await switchSection('zh-CN', '/zh-CN' + java, 'configuration');
  assert.equal(await page.locator('#configuration + h2').textContent(), '接入前准备');
  await page.evaluate(() => { location.hash = '接入前准备'; });
  await switchSection('', java, 'configuration');
  console.log(`Fern renderer smoke passed: ${base.origin}, long-page wheel, TOC jump, theme, locale, query and chapter preserved.`);
} finally {
  await browser.close();
}
