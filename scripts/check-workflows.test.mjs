import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, readFile, readdir, writeFile, rm, copyFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { fernPath, readDocsConfig } from './documentation-config.mjs';
import { locales, generatedLocaleSpecs } from './locale-config.mjs';
import {
  withFixtureRoot, runFixtureNode, copyFixtureScripts, linkDirectory, linkFixtureDependencies, readOptionalFixture,
} from './test-fixture-paths.mjs';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

// Share one parse per run. Each test can still edit its private fixture.
let docsSource;
async function docsFixture() {
  docsSource ??= readDocsConfig();
  return structuredClone(await docsSource);
}

const anchorScripts = ['stabilize-heading-anchors.mjs', 'heading-anchors.mjs', 'documentation-text.mjs', 'write-generated-file.mjs', 'documentation-config.mjs'];
const polishScripts = ['polish-core-translations.mjs', 'documentation-config.mjs', 'documentation-pages.mjs', 'locale-config.mjs', 'write-generated-file.mjs'];
const linkRepairScripts = [...anchorScripts, 'repair-translation-links.mjs', 'locale-config.mjs'];

test('ordered batches enforce their concurrency limit and preserve input order', async () => {
  const { orderedBatches } = await import('./ordered-batches.mjs');
  for (const size of [4, undefined]) {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 35 }, (_, index) => index);
    const output = [];
    for await (const [item, value] of orderedBatches(items, async item => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, (35 - item) % 4));
      active--;
      return item * 2;
    }, size)) output.push([item, value]);
    assert.equal(peak, size ?? 16);
    assert.deepEqual(output, items.map(item => [item, item * 2]));
  }
  for (const size of [0, -1, 1.5, NaN, Infinity]) {
    await assert.rejects(async () => {
      for await (const _ of orderedBatches([1], () => assert.fail('Invalid size must not start work'), size)) {}
    }, /positive integer/);
  }
});

test('syntax validation checks untracked files, skips ignored/deleted files and reports the first error', () =>
  withFixtureRoot('sixmm-syntax-', async root => {
    await mkdir(path.join(root, 'fern'));
    await copyFixtureScripts(root, ['check-javascript.mjs', 'ordered-batches.mjs', 'documentation-config.mjs']);
    await writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await writeFile(path.join(root, '.gitignore'), 'fern/ignored.mjs\n');
    await writeFile(path.join(root, 'fern/ignored.mjs'), 'const =;');
    await writeFile(path.join(root, 'fern/deleted.mjs'), 'const =;');
    for (const args of [['init', '-q'], ['add', 'fern/deleted.mjs']]) {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
    }
    await rm(path.join(root, 'fern/deleted.mjs'));
    await writeFile(path.join(root, 'fern/untracked file.mjs'), 'throw new Error("Must only parse");');
    await mkdir(path.join(root, 'tests/browser/nested'), { recursive: true });
    await writeFile(path.join(root, 'tests/browser/nested/example.js'), 'export const x = 1;');
    await writeFile(path.join(root, 'scripts/example.cjs'), 'module.exports = 1;');
    await writeFile(path.join(root, 'fern/example.js.mdx'), 'const =;');
    const run = () => runFixtureNode(root, ['scripts/check-javascript.mjs']);
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /JavaScript syntax verified: 6 files/);
    for (const name of ['a-first.mjs', 'z-second.cjs']) await writeFile(path.join(root, 'fern', name), 'const =;');
    result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /a-first\.mjs/);
    assert.doesNotMatch(result.stderr, /z-second\.cjs/);
    assert.doesNotMatch(result.stdout, /verified/);
    await rm(path.join(root, 'fern/a-first.mjs'));
    result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /z-second\.cjs/);
  }));

test('URL word corrections preserve permitted locales and protected Markdown syntax', async () => {
  const { polishMachineTranslation, findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  const file = 'docs/pages/example.mdx';
  const protectedText = '\n`URLétiquette`\n```js\nURL地址\n```\n[link](/URLالعربية) <a href="/URL𐐀">link</a> https://example.test/URLétiquette\n';
  const prose = 'URL guide; URLs; URL123; URLétiquette; URL地址; URLالعربية; URL𐐀';
  const content = prose + protectedText;
  for (const locale of ['ja', 'zh-CN', 'zh-TW']) {
    assert.equal(polishMachineTranslation(content, locale, file), content);
    assert.deepEqual(findTranslationQualityIssues(content, locale, file), []);
  }
  assert.equal(polishMachineTranslation(content, 'fr', file),
    'URL guide; URLs; URL123; URL étiquette; URL 地址; URL العربية; URL 𐐀' + protectedText);
  assert.deepEqual(findTranslationQualityIssues(content, 'fr', file),
    ['URLétiquette', 'URL地址', 'URLالعربية', 'URL𐐀'].map(token => `unexpected URL word join: ${token}`));
  for (const content of ['URL guide', 'URL123', 'URL_guide', 'urlword', 'URL\u0301']) {
    assert.equal(polishMachineTranslation(content, 'fr', file), content);
    assert.deepEqual(findTranslationQualityIssues(content, 'fr', file), []);
  }
});

test('brand and stablecoin joins flag prose without guessing how a sentence should be rewritten', async () => {
  const { findTranslationQualityIssues, polishMachineTranslation } = await import('./polish-core-translations.mjs');
  const file = 'docs/pages/example.mdx';
  const examples = '6MM-powered USDCUSDT USDT/BTC [sample](/6MMpath) `USDTvalue`\n```js\n6MMsample\n```\n';
  assert.deepEqual(findTranslationQualityIssues(examples, 'de', file), []);
  const prose = '6MMwird USDTberechnet 6MMwird USDCüzerinden 6MMторгові 6MMللمستخدمين';
  assert.deepEqual(findTranslationQualityIssues(prose, 'de', file), [
    'unexpected 6MM word join: 6MMwird', 'unexpected USDT word join: USDTberechnet',
    'unexpected USDC word join: USDCüzerinden', 'unexpected 6MM word join: 6MMторгові',
    'unexpected 6MM word join: 6MMللمستخدمين',
  ]);
  assert.equal(polishMachineTranslation(prose, 'de', file), prose);
  for (const lang of ['ko', 'ja', 'zh-TW', 'zh-CN']) {
    assert.deepEqual(findTranslationQualityIssues('6MM은 USDT를 6MMで 6MM交易', lang, file), []);
  }
});

function apiDocument(locale, page) {
  const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
  return readFile(new URL(base + 'docs/pages/developer-api/' + page + '.mdx', import.meta.url), 'utf8');
}

test('REST server time example and signed request timestamps use consistent units', async () => {
  for (const locale of locales) {
    const [signing, conventions] = await Promise.all([
      apiDocument(locale, 'request-signing'), apiDocument(locale, 'environments-and-common-conventions'),
    ]);
    const sample = signing.split('data-sixmm-canonical-anchor="server-time"')[1].split('```json')[1].split('```')[0];
    const { timestamp, timestampMs, timezone, iso } = JSON.parse(sample).data;
    assert.equal(timezone, 'UTC', locale.code);
    assert.equal(new Date(iso).getTime(), timestamp * 1000, locale.code);
    assert.equal(Math.floor(timestampMs / 1000), timestamp, locale.code);
    assert.match(conventions, /^\* .*\bUTC\b/m, locale.code);
    assert.match(signing, /^\* .*`timestamp`.*±10/m, locale.code);
    if (locale.code === 'ko') assert.doesNotMatch(signing, /허용 빈도/);
    if (locale.code === 'tr') assert.doesNotMatch(conventions, /dizide iletilir|JSONiçinde dizi olarak/);
  }
});

test('position trigger codes and margin settings agree with each locale’s enum table', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  const positionPath = 'docs/pages/developer-api/rest-api/position.mdx';
  const enumsPath = 'docs/pages/developer-api/common-enums.mdx';
  function rows(content) {
    return content.split(/\r?\n/).filter(line => line.startsWith('|'))
      .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
  }
  for (const locale of locales) {
    const root = new URL(locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/', import.meta.url);
    const [enums, position] = await Promise.all([enumsPath, positionPath].map(file => readFile(new URL(file, root), 'utf8')));
    const modes = rows(enums).map(row => row[1]).filter(value => value.includes('`4`'));
    assert.equal(modes.length, 1, locale.code);
    assert.match(modes[0], /^`1`\s*\p{L}[^`]*`2`\s*\p{L}[^`]*`3`\s*\p{L}[^`]*`4`\s*\p{L}[^`]*$/u, locale.code);
    assert.doesNotMatch(modes[0], /^`1`\s*(?:الدليل|Handbuch|εγχειρίδιο|инструкции|посібнику)/iu, locale.code);
    if (locale.code === 'id') assert.doesNotMatch(modes[0], /`2`[^`]*stop loss/i);
    const pairs = rows(enums).map(row => row[1]).filter(value => /^`1` [^`]+`2` [^`]+$/.test(value));
    assert.equal(pairs.length, 1, 'Expected a single numbered margin mode pair in ' + locale.code);
    const request = position.split(/\r?\n/).find(line => line.startsWith('`marginMode`'));
    assert.ok(request?.includes(pairs[0]), 'Margin mode request differs from enum table in ' + locale.code);
    const fields = rows(position).filter(([key]) => key.endsWith('marginMode`'));
    assert.deepEqual(fields.map(([name, type]) => [name, type]), [
      ['`marginMode`', 'int32'],
      ['`positions[].marginMode`', 'string'],
      ['`list[].marginMode`', 'string'],
    ], 'Margin mode field types differ in ' + locale.code);
    assert.equal(fields[0][2], pairs[0], 'Position settings differ from enum table in ' + locale.code);
    assert.ok(fields[1][2], 'Missing margin mode description in ' + locale.code);
    assert.equal(fields[1][2], fields[2][2], 'Current and historical positions use different terms in ' + locale.code);
  }
  for (const [lang, value] of [['zh-TW', '十字架'], ['de', 'Kreuz'], ['vi', 'thánh giá']]) {
    const text = '`1` ' + value + ', `2` isolated';
    for (const file of [enumsPath, positionPath]) {
      assert.equal(findTranslationQualityIssues(text, lang, file).length, 1);
    }
    assert.deepEqual(findTranslationQualityIssues(text, lang, 'docs/pages/other.mdx'), []);
  }
});

test('30-day drawdown fields describe losses from a peak and preserve the decimal ratio', async () => {
  // These translations refer to cash withdrawals, repayments or water drainage.
  const wrongMetric = {
    ar: /سحب/, de: /Auszahlungsbetrag/, el: /ανάληψης/, fr: /retrait/, id: /penarikan/,
    it: /ritiro/, ja: /引き出し|引き落とし/, ko: /인출/, pl: /wypłaty/,
    'pt-PT': /retirada/, tr: /çekim/, uk: /погашення/, vi: /rút (?:tiền|tối đa|nước)/,
  };
  for (const locale of locales) {
    const page = await apiDocument(locale, 'rest-api/user-and-account');
    const fields = new Map(Array.from(page.matchAll(/^\|\s*`(maxDrawdown30d(?:Rate)?)`\s*\|\s*string\s*\|([^|\n]+)\|/gm),
      match => [match[1], match[2]]));
    assert.deepEqual([...fields.keys()], ['maxDrawdown30d', 'maxDrawdown30dRate'], locale.code);
    for (const text of fields.values()) {
      assert.match(text, /30/, locale.code);
      if (wrongMetric[locale.code]) assert.doesNotMatch(text, wrongMetric[locale.code], locale.code);
    }
    assert.match(fields.get('maxDrawdown30dRate'), /`0`[^`]+`1`/, locale.code);
  }
});

test('Widget quick start keeps the production script, load order and container dimensions', async () => {
  const file = 'docs/pages/sdk/trading-widget/quick-start.mdx';
  const source = await readFile(new URL('../fern/' + file, import.meta.url), 'utf8');
  const script = source.match(/<script src="([^"]+)"><\/script>/)?.[1];
  assert.equal(script, 'https://app.6mm.com/sdk/trading-widget/v1/index.js');
  const dimensions = body => Array.from(body.matchAll(/^\|[^|\n]+\|\s*(\d+) [x×Χ] (\d+)\s*\|/gm), m => m.slice(1));
  const expected = dimensions(source);
  assert.equal(expected.length, 2);
  for (const { code, default: main } of locales) {
    const base = main ? '../fern/' : '../fern/translations/' + code + '/';
    const body = await readFile(new URL(base + file, import.meta.url), 'utf8');
    assert.ok(body.includes('<script src="' + script + '"></script>') && body.includes('| ' + script + ' |'), code);
    for (const example of ['trading-widget/overview', 'agent-sdk/java/seconds-trading']) {
      const page = await readFile(new URL(base + 'docs/pages/sdk/' + example + '.mdx', import.meta.url), 'utf8');
      const sources = Array.from(page.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g), match => match[1]);
      assert.deepEqual(sources, [script], code + ' ' + example);
    }
    assert.deepEqual(dimensions(body), expected, code);
    // A partner must load the SDK before calling create and pass baseUrl during testing.
    assert.doesNotMatch(body, /SDK 불러오기 전에 `TradingWidget\.create\(\)`|(?:lewati|пропускайте) baseUrl/, code);
    assert.doesNotMatch(body, /^\|[^|\n]+\| (?:劇本 URL|脚本 URL|대본 URL|Guion URL|Copione URL|Guião URL|Roteiro URL|URL scenariusza|Сценарий URL|Сценарій URL|Senaryo URL|建議最低價) \|/m, code);
    assert.doesNotMatch(body, /^\| (?:Medio ambiente|Meio ambiente|Umwelt|Окружающая среда|Навколишнє середовище|制作|製作|제작) \|/m, code);
  }
});

test('REST pagination examples match the defaults and keep the Kline maximum separate', async () => {
  const files = ['market-data', 'order', 'position', 'user-and-account'];
  for (const locale of locales) {
    const pages = await Promise.all(files.map(file => apiDocument(locale, 'rest-api/' + file)));
    let pairs = 0;
    let klines = false;
    let currentOrders = false;
    for (const section of pages.join('\n').split('data-sixmm-canonical-anchor="')) {
      const path = section.match(/^GET (\/v1\/\S+)/m)?.[1];
      if (!path) continue;
      const params = new URL(path, 'https://example.invalid').searchParams;
      const rows = section.split(/\r?\n/).filter(line => line.startsWith('|')).map(line =>
        line.split('|').slice(1, -1).map(cell => cell.trim()));
      function field(name) {
        const row = rows.find(cells => cells[0] === '`' + name + '`');
        assert.ok(row?.at(-1), locale.code + ' ' + path + ' missing ' + name);
        return row.at(-1);
      }
      if (params.has('page') || params.has('pageSize')) {
        pairs++;
        for (const name of ['page', 'pageSize']) {
          assert.ok(params.has(name), locale.code + path);
          assert.equal(field(name).match(/`(\d+)`/)?.[1], params.get(name), locale.code + path);
        }
      }
      if (path.startsWith('/v1/public/market/klines?')) {
        klines = true;
        assert.match(field('limit'), /`500`[^`]*\p{L}[^`]*`1000`/u, locale.code);
      }
      if (path.startsWith('/v1/private/order/current?')) {
        currentOrders = true;
        assert.doesNotMatch(field('total'), /^(?:الكونت|Graf|Conde|Comte|Conte|伯爵|백작|Hrabia|Граф|Kont)$/u, locale.code);
      }
    }
    assert.ok(klines && currentOrders, locale.code);
    assert.equal(pairs, 7, locale.code);
  }
});

test('REST order index labels, paths and methods agree with the request examples in every locale', async () => {
  for (const locale of locales) {
    const [index, detail] = await Promise.all([apiDocument(locale, 'rest-api'), apiDocument(locale, 'rest-api/order')]);
    const entries = new Map();
    for (const row of index.split(/\r?\n/)) {
      const [, label, method, endpoint] = row.split('|').map(cell => cell.trim());
      if (!endpoint?.startsWith('`/v1/private/order/') && endpoint !== '`/v1/private/order`') continue;
      const key = method + ' ' + endpoint.slice(1, -1);
      assert.ok(label && !entries.has(key), locale.code + ' ' + key);
      entries.set(key, label.toLowerCase());
    }
    assert.equal(entries.size, 17, locale.code);
    assert.equal(new Set(entries.values()).size, entries.size, locale.code);
    for (const section of detail.split('data-sixmm-canonical-anchor="')) {
      const key = section.match(/^(?:GET|POST) \/v1\/private\/order[^?\s]*/m)?.[0];
      if (!key) continue;
      const label = section.match(/^## (.+)/m)?.[1];
      assert.ok(label && entries.has(key), locale.code + ' ' + key);
      assert.equal(label.toLowerCase(), entries.get(key), locale.code + ' ' + key);
      entries.delete(key);
    }
    assert.deepEqual([...entries.keys()], [], locale.code);
  }
});

test('REST order flags and quantities preserve their meaning across locales', async () => {
  const page = 'docs/pages/developer-api/rest-api/order.mdx';
  for (const { code, default: main } of locales) {
    const base = main ? '../fern/' : '../fern/translations/' + code + '/';
    const body = await readFile(new URL(base + page, import.meta.url), 'utf8');
    const rows = body.split(/\r?\n/).filter(line => line.startsWith('|')).map(line =>
      line.split('|').slice(1, -1).map(cell => cell.trim()));
    const descriptions = name => rows.filter(row => row[0] === '`' + name + '`').map(row => row.at(-1));
    const [maker] = descriptions('makerOnly');
    assert.match(maker, /Maker|メイカー|메이커/i, code);
    assert.match(maker, /`false`/, code);
    for (const name of ['reduceOnly', 'closePosition']) {
      const [normal, conditional] = descriptions(name);
      assert.match(normal, /`false`/, code + ' ' + name);
      assert.ok(conditional && !conditional.includes('`false`'), code + ' ' + name);
    }
    assert.deepEqual(descriptions('priceType')[0].match(/\d+/g), ['0', '1', '1', '2', '5', '3', '1', '4', '5'], code);
    assert.deepEqual(descriptions('cancelType')[0].match(/\d+/g), ['0', '1', '2', '0'], code);
    const quantities = descriptions('quantity');
    assert.equal(quantities.length, 2, code);
    for (const value of quantities) assert.match(value, /`closePosition=true`/, code);
    if (code === 'tr') assert.doesNotMatch(body, /Atlandığında `closePosition=true`/);
    if (code === 'zh-TW') assert.match(descriptions('closePosition')[0], /整個倉位/);
  }
});

test('Widget method headings, state values and token provider fields retain their SDK spelling', async () => {
  const { sections } = await import('./heading-anchors.mjs');
  const firstColumn = text => Array.from(text.matchAll(/^\|\s*([^|\n]+)\|/gm), match => match[1].trim());
  const expected = ['destroy()', 'getState()', 'whenReady()', 'setSymbol(symbol)', 'setTheme(theme)',
    'setLocale(locale)', 'setSize(width, height)', 'reload()', 'refreshAuth(reason)',
    'setTokenProvider(provider)', 'on(event, handler)'];
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/sdk/', import.meta.url);
    const [methods, auth, troubleshooting] = await Promise.all([
      'trading-widget/instance-methods', 'trading-widget/authentication', 'security/troubleshooting',
    ].map(file => readFile(new URL(file + '.mdx', root), 'utf8')));
    const { headings } = sections(methods);
    const section = headings.findIndex(h => h.id === 'method-summary');
    assert.notEqual(section, -1, locale.code);
    assert.deepEqual(firstColumn(methods).slice(2, 2 + expected.length), expected, locale.code);
    assert.deepEqual(headings.slice(section + 1, section + 1 + expected.length).map(h => h.text), expected, locale.code);
    const reload = headings.findIndex(h => h.id === 'reload');
    assert.notEqual(reload, -1, locale.code);
    const refresh = headings[reload + 1];
    assert.equal(refresh.id, 'refreshauth-reason', locale.code);
    assert.match(methods.slice(headings[reload].match.index, refresh.match.index),
      /widget\.reload\(\)\s+await widget\.whenReady\(\)/, locale.code);
    assert.match(methods.slice(refresh.match.index, headings[reload + 2].match.index),
      /`partner-token`/, locale.code);
    const state = headings.findIndex(h => h.id === 'getstate');
    assert.match(methods.slice(headings[section + 1].match.index, headings[state].match.index),
      /\bdestroyed\b/, locale.code + ' destroy() event');
    const values = methods.slice(headings[state].match.index, headings[state + 1].match.index).split('```').at(-1);
    assert.deepEqual(values.match(/\b(?:loading|authenticating|ready|error|destroyed)\b/g),
      ['loading', 'authenticating', 'ready', 'error', 'destroyed'], locale.code);
    assert.deepEqual(firstColumn(auth).slice(2, 7), ['channelId', 'symbol', 'reason', 'embedToken', 'expireAt'], locale.code);
    assert.match(troubleshooting, /^\|\s*token_provider_missing\s*\|[^|\n]*\bpartner-token\b[^|\n]*\|[^|\n]*\bauth\.tokenProvider\b/m, locale.code);
    assert.match(troubleshooting, /^\|\s*auth_exchange_failed\s*\|/m, locale.code);
  }
});

test('Trading Widget option names, enum values, defaults and event names stay usable in all languages', async () => {
  function rows(content) {
    return content.split(/\r?\n/).filter(line => line.startsWith('|')).map(line =>
      line.split(/(?<!\\)\|/).slice(1, -1).map(cell => cell.trim()));
  }
  const file = 'docs/pages/sdk/trading-widget/options-events.mdx';
  const source = rows(await readFile(new URL('../fern/' + file, import.meta.url), 'utf8'));
  for (const { code, default: main } of locales) {
    if (main) continue;
    const target = rows(await readFile(new URL('../fern/translations/' + code + '/' + file, import.meta.url), 'utf8'));
    assert.match(target.find(row => row[0] === 'symbol')?.[3] ?? '', /`-`.*`_`/, code);
    assert.equal(target.length, source.length, code);
    for (const [i, row] of source.entries()) {
      if (!/^[a-z]\w*$/.test(row[0])) continue;
      // Types and enum values are literal. Some defaults are explanatory prose.
      const columns = row.length !== 4 ? 1 : /^(?:BTCUSDT|dark|default|false|\[\])$/.test(row[2]) ? 3 : 2;
      assert.deepEqual(target[i].slice(0, columns), row.slice(0, columns), code + ' ' + row[0]);
    }
  }
});

// SDK v0.3.0 AgentClient, PerpetualProtocol.readResponse and merchant-integration §6.
function checkPerpetualExamples(locale, pages) {
  const endpoints = {
    '/orders/current': 'CurrentPerpetualOrders',
    '/orders/history': 'PerpetualOrderHistory',
    '/trades': 'PerpetualTrades',
    '/positions/current': 'CurrentPerpetualPositions',
    '/positions/history': 'PerpetualPositionHistory',
    '/account/ledger': 'PerpetualLedger',
  };
  const routes = [...pages.queries.matchAll(/^\|\s*`(\/[^\s`]+)`\s*\|\s*`([^`\n]+)`\s*\|/gm)];
  assert.deepEqual(routes.map(([, path, signature]) => [path, signature.replace(/\s/g, '')]).sort(),
    Object.entries(endpoints).map(([path, name]) => [path, 'list' + name + '(' + name + 'Request)']).sort(), locale);
  const recovery = pages.queries.split('data-sixmm-canonical-anchor="errors-and-recovery"')[1]
    ?.split('data-sixmm-canonical-anchor=')[0];
  assert.ok(recovery, locale + ' errors and recovery');
  const codes = [...recovery.matchAll(/^\|\s*`(\d+)`\s*\|/gm)].map(match => Number(match[1]));
  for (const code of [102001, 102002, 102003, 6001, 6009, 6904, 6905]) {
    assert.ok(codes.includes(code), locale + ' missing recovery code ' + code);
  }

  for (const [page, text] of Object.entries(pages)) {
    const id = locale + '/perpetual-' + page;
    const expected = page === 'queries' ? [endpoints['/orders/current'], endpoints['/account/ledger']]
      : Object.entries(endpoints).filter(([path]) => path.split('/').includes(page)).map(([, name]) => name);
    // Each snippet creates one request and submits it to the matching list method.
    const calls = new Set();
    for (const [, block] of text.matchAll(/^```java\s*\n([\s\S]*?)^```/gm)) {
      const code = block.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
      if (!/\bnew\s+\w+Request\b/.test(code)) continue;
      const [, type, variable, constructor] = code.match(/\b(\w+)\s+(\w+)\s*=\s*new\s+(\w+Request)\s*\(/) ?? [];
      const [, name, argument] = code.match(/\.\s*list(\w+)\s*\(\s*(\w+)\s*\)/) ?? [];
      assert.ok((page === 'queries' ? Object.values(endpoints) : expected).includes(name), id + ' unexpected list method');
      assert.deepEqual([type, constructor, argument], [name + 'Request', name + 'Request', variable], id);
      calls.add(name);
    }
    for (const name of expected) assert.ok(calls.has(name), id + ' missing list' + name);
    const samples = [...text.matchAll(/^```json\s*\n([\s\S]*?)^```/gm)].map(([, raw]) => JSON.parse(raw));
    assert.ok(samples.some(response => response.code === 0), id + ' missing success response');
    for (const { code, message, data } of samples) {
      assert.ok(Number.isInteger(code) && typeof message === 'string', id);
      if (code !== 0) continue;
      assert.ok(Array.isArray(data?.items), id + ' items');
      assert.equal(typeof data.hasMore, 'boolean', id + ' hasMore');
      assert.equal(typeof data.nextCursor, 'string', id + ' nextCursor');
      if (data.hasMore) assert.ok(data.nextCursor.length, id + ' missing next cursor');
    }
  }
}

// SDK v0.3.0 PerpetualProtocol.validateRequest and docs/merchant-integration.md §6.1.
test('perpetual query tables distinguish optional user IDs, conditional orders and mandatory trade filters', async () => {
  function tables(content) {
    return content.split(/data-sixmm-canonical-anchor="request-fields(?:-\d+)?"/).slice(1).map(section => {
      const body = section.split('data-sixmm-canonical-anchor=')[0];
      const fields = new Map();
      for (const [, key, type, required] of body.matchAll(/^\|\s*`(\w+)`\s*\|\s*`([^`]+)`\s*\|\s*([^|\n]+)\|/gm)) {
        fields.set(key, { type, required: required.trim() });
      }
      return fields;
    });
  }
  const errors = [];
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/sdk/agent-sdk/java/', import.meta.url);
    const [queries, orderPage, tradePage, positionPage, ledgerPage] = await Promise.all(
      ['queries', 'orders', 'trades', 'positions', 'ledger'].map(name =>
        readFile(new URL('perpetual-' + name + '.mdx', root), 'utf8')));
    checkPerpetualExamples(locale.code, {
      queries, orders: orderPage, trades: tradePage, positions: positionPage, ledger: ledgerPage,
    });
    const [orders, trades, positions, ledger] = [orderPage, tradePage, positionPage, ledgerPage].map(tables);
    assert.deepEqual([orders, trades, positions, ledger].map(group => group.length), [2, 1, 2, 1], locale.code);
    // SDK v0.3.0 merchant-integration.md §6.2 lists resource filters separately
    // from player scope and pagination. Compare each row to its request table.
    const section = queries.split('data-sixmm-canonical-anchor="filter-conditions"')[1].split('data-sixmm-canonical-anchor=')[0];
    const filters = section.split(/\r?\n/).filter(line => line.startsWith('|')).slice(2);
    const names = filters.map(row => row.split('|')[1].trim());
    assert.equal(new Set(names).size, 6, locale.code + ' distinct query resources');
    if (locale.default) {
      assert.match(names[2], /trade fills/i);
      assert.match(names[5], /contract ledger/i);
    }
    const shared = new Set(['platformUserIds', 'limit', 'cursor']);
    const params = [...orders, ...trades, ...positions, ...ledger].map(table =>
      [...table.keys()].filter(field => !shared.has(field)).sort());
    assert.deepEqual(filters.map(row => [...row.matchAll(/`(\w+)`/g)].map(m => m[1]).sort()), params, locale.code);
    const fill = queries.split(/\r?\n/).find(line => line.startsWith('|') && line.includes('`TRADE_FILL`'));
    const heading = tradePage.match(/data-sixmm-canonical-anchor="transaction-details"[^>]*><\/span>\s*## ([^\r\n]+)/);
    assert.ok(fill && heading, locale.code + ' trade fill details');
    assert.equal(fill.split('|')[1].trim(), heading[1], locale.code + ' trade fill label');
    assert.match(fill.split('|')[3], /`data\.fillId`/, locale.code);
    const required = orders[0].get('orderCategory').required;
    const optional = orders[0].get('limit').required;
    const conditional = orders[0].get('platformUserIds').required;
    assert.equal(new Set([required, optional, conditional]).size, 3, locale.code);
    for (const [query, group, expected] of [['orders', orders, conditional], ['trades', trades, required],
      ['positions', positions, optional], ['ledger', ledger, optional]]) {
      for (const [index, table] of group.entries()) {
        const id = locale.code + '/perpetual-' + query + ' table ' + (index + 1);
        const users = table.get('platformUserIds');
        assert.equal(users?.type, 'java.util.List<String>', id);
        assert.deepEqual(table.get('limit'), { type: 'Integer', required: optional }, id + ' limit');
        assert.deepEqual(table.get('cursor'), { type: 'String', required: optional }, id + ' cursor');
        if (query === 'orders') assert.equal(table.get('orderCategory').required, required, id);
        if (users.required !== expected) errors.push(id + ': ' + users.required + ' → ' + expected);
      }
    }
  }
  assert.deepEqual(errors, []);
});

test('public WebSocket requests, acknowledgements and push topics agree across guides', async () => {
  function samples(text, anchor) {
    const section = text.split('data-sixmm-canonical-anchor="' + anchor + '"')[1]?.split('data-sixmm-canonical-anchor=')[0];
    assert.ok(section, anchor);
    return Array.from(section.matchAll(/^```json\r?\n([\s\S]*?)^```/gm), match => JSON.parse(match[1]));
  }
  for (const locale of locales) {
    const [connection, market] = await Promise.all([
      apiDocument(locale, 'websocket/connection-subscription-and-heartbeat'),
      apiDocument(locale, 'websocket/public-market-channels'),
    ]);
    const [subscribe, ack] = samples(connection, 'subscribe');
    const [unsubscribe] = samples(connection, 'unsubscribe');
    const [ping] = samples(connection, 'application-ping');
    const [marketRequest] = samples(market, 'subscription-example');
    const requests = [subscribe, unsubscribe, ping];
    assert.deepEqual(requests.map(item => item.op), ['subscribe', 'unsubscribe', 'ping'], locale.code);
    assert.ok(requests.every(item => item.id), locale.code);
    assert.equal(new Set(requests.map(item => item.id)).size, requests.length, locale.code);
    assert.equal(ack.success, true, locale.code);
    assert.equal(ack.id, subscribe.id, locale.code);
    assert.equal(ack.event, subscribe.op, locale.code);
    assert.deepEqual(ack.data, subscribe.args, locale.code);
    assert.deepEqual(unsubscribe.args, subscribe.args, locale.code);
    assert.deepEqual(ping.args, [], locale.code);
    assert.equal(marketRequest.op, subscribe.op, locale.code);
    assert.deepEqual(marketRequest.args, subscribe.args, locale.code);
    for (const [message] of [samples(connection, 'message-envelope'), samples(market, 'push-message-wrapper')]) {
      assert.equal(message.event, 'data', locale.code);
      assert.ok(subscribe.args.includes(message.topic), locale.code + ' ' + message.topic);
    }
  }
});

test('REST and private WebSocket examples send the same listenKey when renewing and closing', async () => {
  const request =
    /^```http\r?\n(PUT|DELETE) \/v1\/private\/user\/listen-key\r?\nContent-Type: application\/json\r?\n```\s+```json\r?\n([\s\S]*?)\r?\n```/gm;
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/developer-api/', import.meta.url);
    const [rest, ws] = await Promise.all(['rest-api/user-and-account', 'websocket/private-user-channel'].map(async name => {
      const body = await readFile(new URL(name + '.mdx', root), 'utf8');
      return Array.from(body.matchAll(request), ([, method, data]) => [method, JSON.parse(data)]);
    }));
    assert.deepEqual(rest.map(([method]) => method), ['PUT', 'DELETE'], locale.code);
    assert.deepEqual(rest, ws, locale.code);
    for (const [, body] of rest) {
      assert.deepEqual(Object.keys(body), ['listenKey'], locale.code);
      assert.match(body.listenKey, /\S/, locale.code);
    }
  }
});

// AgentApiException in SDK v0.3.0 retains the raw response. Log only its two integer diagnostics.
test('Java SDK examples keep tickets, embed tokens, raw responses and exceptions out of logs', async () => {
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/sdk/agent-sdk/java/', import.meta.url);
    const blocks = async page => {
      const mdx = await readFile(new URL(page + '.mdx', root), 'utf8');
      return [...mdx.matchAll(/^```java\r?\n([\s\S]*?)^```/gm)].map(([, code]) =>
        code.replace(/^\s*\/\/.*$/gm, '').replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\s+/g, ''));
    };
    const [entry, embed, start] = await Promise.all(['entry-url', 'embed-token', 'quick-start'].map(blocks));
    for (const [examples, field] of [[entry, 'webUrl'], [embed, 'embedToken']]) {
      const id = locale.code + ' ' + field;
      const direct = examples.filter(code => code.includes('=resp.' + field + ';'));
      assert.equal(direct.length, 1, id);
      assert.ok(direct[0].includes('=resp.expireAt;'), id);
      assert.ok(examples.every(code => !/(?:System\.(?:out|err)|log(?:ger)?)\.|\.printStackTrace\(/.test(code)), id);
    }
    const handlers = start.filter(code => code.includes('catch(AgentApiException'));
    assert.equal(handlers.length, 1, locale.code);
    const [handler] = handlers;
    assert.ok(handler.includes('catch(AgentSdkException'), locale.code);
    assert.ok(!/System\.(?:out|err)\.|\.(?:printStackTrace|getResponseBody|getMessage)\(/.test(handler), locale.code);
    const logs = [...handler.matchAll(/log(?:ger)?\.(\w+\([^;]*\));/g)].map(([, call]) => call);
    assert.equal(logs.length, 2, locale.code);
    assert.match(logs[0], /^\w+\("",e\.getHttpStatus\(\),e\.getCode\(\)\)$/, locale.code);
    assert.match(logs[1], /^\w+\(""\)$/, locale.code);
  }
});

// v0.3.0 docs/perpetual-response-fields.md, sections 3, 4, 6 and 8.
test('Java SDK margin mode wire values agree with the localized API enum meanings', async () => {
  function rows(text, name) {
    return text.split(/\r?\n/).filter(line => line.startsWith('| `' + name + '`'))
      .map(line => line.split('|').slice(2, -1).map(cell => cell.trim()));
  }
  const docsRoot = new URL('../fern/', import.meta.url);
  for (const locale of locales) {
    const folder = (locale.default ? '' : 'translations/' + locale.code + '/') + 'docs/pages/';
    const [orders, positions, queries] = await Promise.all(['orders', 'positions', 'queries'].map(page =>
      readFile(new URL(folder + 'sdk/agent-sdk/java/perpetual-' + page + '.mdx', docsRoot), 'utf8')));
    const enums = await readFile(new URL(folder + 'developer-api/common-enums.mdx', docsRoot), 'utf8');
    const [, cross, isolated] = enums.match(/^\|[^|\n]+\|\s*`1`\s+([^`|]+?)[,،，、]\s*`2`\s+([^`|]+?)\s*\|$/m);
    const [[type, ordinary], [conditionalType, conditional]] = rows(orders, 'marginMode');
    const [[positionType, current, history, meaning]] = rows(positions, 'marginMode');
    const summary = queries.split(/\r?\n/).find(line => line.includes('marginMode'));
    assert.deepEqual([type, conditionalType, positionType], ['string', 'string', 'string'], locale.code);
    for (const text of [ordinary, meaning, summary]) {
      const [, first, second] = text.match(/"1"([^"]+)"2"(.+)/) ?? [];
      assert.ok(first?.includes(cross) && second?.includes(isolated), locale.code + ' numeric margin mode strings');
    }
    for (const text of [conditional, summary]) assert.match(text, /CROSS.+ISOLATED/, locale.code);
    assert.doesNotMatch(conditional, /numeric string/i, locale.code);
    const [[, present, absent]] = rows(positions, 'quantity');
    assert.notEqual(present, absent, locale.code);
    assert.deepEqual([current, history], [present, present], locale.code);
    for (const key of ['maxQuantity', 'closeQuantity']) {
      const [[valueType, now, then, description]] = rows(positions, key);
      assert.deepEqual([valueType, now, then], ['string', absent, present], locale.code + ' ' + key);
      assert.doesNotMatch(description, /number of positions|Anzahl (der .+ )?Positionen|número (?:máximo |acumulado )?de posi(?:ciones|ções)|ポジションの(?:最大|累積)数/i, locale.code + ' ' + key);
    }
  }
});

// v0.3.0 docs/perpetual-response-fields.md §1 and §9.
test('perpetual query warnings format the shared ledger ID and unpopulated model fields', async () => {
  const docsRoot = new URL('../fern/', import.meta.url);
  for (const locale of locales) {
    const folder = locale.default ? '' : 'translations/' + locale.code + '/';
    const file = new URL(folder + 'docs/pages/sdk/agent-sdk/java/perpetual-queries.mdx', docsRoot);
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/);
    // SDK v0.3.0 docs/perpetual-response-fields.md §8 separates open
    // and liquidating positions from closed and forcibly closed history.
    const chapter = lines.findIndex(line => line.includes('data-sixmm-canonical-anchor="the-difference-between-status-and-margin-mode"'));
    assert.notEqual(chapter, -1, locale.code);
    const table = lines.slice(chapter + 1).filter(line => line.startsWith('|'));
    const current = table[6]?.split('|')[2];
    const history = table[7]?.split('|')[2];
    assert.deepEqual(current?.match(/\d+/g), ['1', '3'], locale.code + ' current positions');
    assert.deepEqual(history?.match(/\d+/g), ['2', '4'], locale.code + ' historical positions');
    if (locale.code === 'zh-TW') {
      assert.match(current, /1\D*持倉中\D*3\D*強制平倉中/);
      assert.match(history, /2\D*已平倉\D*4\D*已強制平倉/);
    }
    const ledger = lines.filter(line => line.startsWith('|') && line.includes('`ACCOUNT_LEDGER`'));
    const fields = lines.filter(line => line.includes('RecordData') && line.includes('PerpetualData'));
    assert.equal(ledger.length, 1, locale.code + ' ledger identity');
    assert.equal(fields.length, 1, locale.code + ' unavailable data');
    const warning = /\*\*(\S(?:.*?\S)?)\*\*/;
    const detail = ledger[0].split('|').at(-2);
    assert.ok(detail.match(warning)?.[1].includes('`data.ledgerId`'), locale.code + ' ledger ID warning');
    assert.match(fields[0], warning, locale.code + ' unavailable data warning');
  }
});

test('the trading workflow and order types guides share market and limit terminology and execution warnings', async () => {
  const { sections } = await import('./heading-anchors.mjs');
  async function orderCopy(root, file, nextChapter) {
    const content = await readFile(new URL(file + '.mdx', root), 'utf8');
    const headings = new Map(sections(content).headings.map(heading => [heading.id, heading]));
    const end = headings.get(nextChapter).match.index;
    const warning = content.slice(0, end).trimEnd().split(/\r?\n\r?\n/)
      .findLast(paragraph => !paragraph.startsWith('<span '));
    assert.ok(warning && !warning.startsWith('***'), 'Missing order execution warning in ' + file);
    return [headings.get('market-order').text, headings.get('limit-order').text, warning];
  }
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/', import.meta.url);
    const workflow = await orderCopy(root, 'getting-started/trading-workflow', 'leverage-and-margin');
    const types = await orderCopy(root, 'trading/order-types', 'reduce-only-orders');
    assert.deepEqual(workflow, types, 'Order execution wording differs in ' + locale.code);
  }
});

test('mark price checks cover the trading guides and preserve historic heading IDs', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  for (const [locale, wrong] of [
    ['ar', 'مارك برايس'], ['ru', 'Марка Прайса'], ['uk', 'Марка ціна'],
    ['fr', 'prix nominal'], ['es-419', 'precio margen'], ['es-ES', 'precio nominal'],
    ['pt-PT', 'preço nominal'], ['pt-BR', 'preço marcante'], ['pl', 'cenie marki'],
    ['it', 'prezzo di marca'], ['de', 'Markenpreisbasierte Liquidation'],
  ]) {
    const alias = `<span id="${wrong}" data-sixmm-anchor-target="mark-price" aria-hidden="true"></span>`;
    for (const guide of ['getting-started/trading-workflow', 'trading/risk-and-liquidations',
      'trading/margin-rules', 'trading/leverage-mechanics']) {
      const file = `docs/pages/${guide}.mdx`;
      assert.deepEqual(findTranslationQualityIssues(alias, locale, file), []);
      assert.equal(findTranslationQualityIssues(`## ${wrong}`, locale, file).length, 1);
    }
    assert.deepEqual(findTranslationQualityIssues(wrong, locale, 'docs/pages/other.mdx'), []);
  }
});

test('prediction status and ledger checks are limited to the affected table labels', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  for (const [page, locale, wrong, expected] of [
    ['orders-statuses', 'el', 'Γουόν', 'Κερδισμένο στοίχημα'],
    ['orders-statuses', 'ko', '잃어버린', '미당첨'],
    ['workflow', 'ja', '和解', '照合'],
    ['transfers-ledger', 'de', 'Siedlung', 'Abrechnung'],
  ]) {
    const file = 'docs/pages/prediction/' + page + '.mdx';
    const row = '| ' + wrong + ' | ... |';
    assert.equal(findTranslationQualityIssues(row, locale, file).length, 1);
    assert.deepEqual(findTranslationQualityIssues('| ' + expected + ' | ' + wrong + ' |', locale, file), []);
    assert.deepEqual(findTranslationQualityIssues(row, locale, 'docs/pages/other.mdx'), []);
  }
});

test('Polish trading guides distinguish collateral and open positions from unrelated meanings', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  const old = '<span id="dostępny-margines" data-sixmm-anchor-target="available-margin" aria-hidden="true"></span>';
  const file = 'docs/pages/trading/margin-rules.mdx';
  assert.deepEqual(findTranslationQualityIssues(old + '\n## Dostępny depozyt zabezpieczający', 'pl', file), []);
  for (const wrong of ['Dostępny margines', 'marża konserwacyjna', 'do otwarcia stanowiska']) {
    assert.equal(findTranslationQualityIssues(old + '\n' + wrong, 'pl', file).length, 1);
    assert.deepEqual(findTranslationQualityIssues(wrong, 'pl', 'docs/pages/other.mdx'), []);
  }
});

test('Traditional Chinese trading terms are checked in visible text while old bookmark IDs stay valid', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  for (const [page, wrong] of [
    ['getting-started/trading-workflow', '馬克·普萊斯'],
    ['getting-started/trading-workflow', '倉位空缺'],
    ['trading/fees-and-slippage', '執行死刑後'],
    ['trading/fee-structure', '取樣者費用'],
    ['developer-api/websocket/private-user-channel', '先進行重複事件'],
    ['developer-api/websocket/private-user-channel', '若事件可能未被漏接'],
    ['developer-api/websocket/connection-subscription-and-heartbeat', '若私人事件未被遺漏'],
    ['developer-api/rest-api/user-and-account', '最大提領金額'],
  ]) {
    const file = 'docs/pages/' + page + '.mdx';
    const alias = '<span id="' + wrong + '" data-sixmm-anchor-target="old" aria-hidden="true"></span>';
    assert.deepEqual(findTranslationQualityIssues(alias, 'zh-TW', file), []);
    assert.equal(findTranslationQualityIssues(alias + '\n\n' + wrong, 'zh-TW', file).length, 1);
  }
});

test('TP/SL descriptions, order-type warnings and long-position examples agree in every locale', async () => {
  const { sections } = await import('./heading-anchors.mjs');
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/trading/', import.meta.url);
    const [tp, orders] = await Promise.all(['take-profit-stop-loss', 'order-types'].map(name =>
      readFile(new URL(name + '.mdx', root), 'utf8')));
    const [, header, body] = tp.split(/^---\r?$/m);
    const warning = parse(header).description;
    assert.ok(warning && body.trimStart().startsWith(warning), 'TP/SL summary in ' + locale.code);
    assert.ok(orders.split(/\r?\n/).includes(warning), 'Order-type summary in ' + locale.code);
    const { headings } = sections(tp);
    const prices = id => {
      const index = headings.findIndex(heading => heading.id === id);
      assert.notEqual(index, -1, 'Missing ' + id + ' in ' + locale.code);
      const text = tp.slice(headings[index].match.index, headings[index + 1].match.index);
      return [...text.matchAll(/\d{2}[,. \u00a0\u202f]?\d{3}/g)].map(m => Number(m[0].replace(/\D/g, '')));
    };
    assert.deepEqual(prices('what-is-take-profit'), [20000, 20600, 20600], 'TP example in ' + locale.code);
    assert.deepEqual(prices('what-is-stop-loss'), [20000, 19600], 'SL example in ' + locale.code);
  }
});

test('trading guides agree on partial fills, Maker/Taker roles and fee rates', async () => {
  const { sections } = await import('./heading-anchors.mjs');
  function prose(content, id) {
    const { headings } = sections(content);
    const index = headings.findIndex(heading => heading.id === id);
    assert.notEqual(index, -1, 'Missing section ' + id);
    const body = content.slice(headings[index].match.index, headings[index + 1]?.match.index);
    return body.split(/\r?\n\r?\n/).filter(text => text && !/^(?:<|#|\*|>|`)/.test(text));
  }
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/', import.meta.url);
    const guides = ['trading/fee-structure', 'trading/fees-and-slippage', 'getting-started/trading-workflow'];
    const [fees, costs, workflow] = await Promise.all(guides.map(name => readFile(new URL(name + '.mdx', root), 'utf8')));
    const [roles, rates] = prose(costs, 'maker-and-taker-fees');
    const [cancel] = prose(costs, 'when-are-fees-charged');
    const overview = prose(fees, 'trading-fees-overview');
    assert.ok(roles && overview.includes(roles), 'Maker/Taker roles in ' + locale.code);
    assert.ok(cancel && overview.includes(cancel), 'Partial execution and cancellation in ' + locale.code);
    assert.ok(rates && prose(workflow, 'trading-fees').includes(rates), 'Applicable rates in ' + locale.code);
  }
});

test('fee comparison tables distinguish order fills from unrelated meanings of execution', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  const file = 'docs/pages/trading/fees-and-slippage.mdx';
  const table = '| 取引手数料 | 処刑後   | 部分的には |';
  assert.equal(findTranslationQualityIssues(table, 'ja', file).length, 1);
  assert.equal(findTranslationQualityIssues('| スリッページ | 処刑中に | はい |', 'ja', file).length, 1);
  assert.deepEqual(findTranslationQualityIssues(table.replace('処刑後', '注文の約定時'), 'ja', file), []);
  assert.deepEqual(findTranslationQualityIssues(table, 'ja', 'docs/pages/other.mdx'), []);
});

test('limit order checks reject changed price direction and execution guarantees only in trading guides', async () => {
  const { findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  for (const [lang, wrong] of [
    ['it', 'Viene eseguito solo al prezzo specificato o superiore'],
    ['ja', '指定された価格以上でのみ実行されます'],
    ['de', 'Eine Limit-Order muss ihren Limitpreis erfüllen und kann nicht ausgeführt werden.'],
    ['zh-TW', '限價單僅在指定價格或更高價格下執行。'],
    ['es-ES', 'No puede ser rellenado inmediatamente'],
  ]) {
    assert.equal(findTranslationQualityIssues(wrong, lang, 'docs/pages/trading/order-types.mdx').length, 1);
    assert.deepEqual(findTranslationQualityIssues(wrong, lang, 'docs/pages/other.mdx'), []);
  }
});

test('security reporting checks distinguish reporters, journalists and historical bookmarks', async () => {
  const { findTranslationQualityIssues, polishMachineTranslation } = await import('./polish-core-translations.mjs');
  const guide = 'docs/pages/company/security-reporting.mdx';
  for (const [lang, file, wrong] of [
    ['fr', 'docs/pages/security/bug-bounty-program.mdx', 'Retour d’information fourni au journaliste'],
    ['ru', 'docs/pages/resources/support-request-template.mdx', 'Программа вознаграждения за жучки'],
    ['ko', 'docs.yml', '벌레 현상금 프로그램'],
    ['zh-TW', guide, '## 可重裝問題'],
    ['ja', guide, '## 再移植版の問題点'],
    ['ar', guide, '## مشاكل النقل'],
    ['de', guide, '## Übertragene Probleme'],
  ]) {
    assert.equal(findTranslationQualityIssues(wrong, lang, file).length, 1);
    assert.deepEqual(findTranslationQualityIssues(wrong, lang, 'docs/pages/other.mdx'), []);
  }
  const alias = '<span id="可重裝問題" data-sixmm-anchor-target="reportable-issues" aria-hidden="true"></span>';
  assert.deepEqual(findTranslationQualityIssues(alias + '\n\n## 可回報的問題', 'zh-TW', guide), []);
  assert.equal(polishMachineTranslation('蟲子賞金計畫', 'zh-TW', guide), '漏洞懸賞計畫');
  assert.equal(polishMachineTranslation('벌레 현상금 프로그램', 'ko', 'docs.yml'), '버그 바운티 프로그램');
});

test('Traditional Chinese margin checks distinguish financial terms from old bookmarks', async () => {
  const { findTranslationQualityIssues, polishMachineTranslation } = await import('./polish-core-translations.mjs');
  const file = 'docs/pages/trading/margin-rules.mdx';
  const current = '<span id="可用邊際" data-sixmm-anchor-target="available-margin" aria-hidden="true"></span>\n\n## 可用保證金';
  assert.deepEqual(findTranslationQualityIssues(current, 'zh-TW', file), []);
  assert.equal(polishMachineTranslation(current, 'zh-TW', file), current);
  for (const wrong of ['## 利潤率', '**初始邊際差距**', '* 定期監控利差比率']) {
    assert.equal(findTranslationQualityIssues(wrong, 'zh-TW', file).length, 1);
    assert.deepEqual(findTranslationQualityIssues(wrong, 'zh-TW', 'docs/pages/solutions/overview.mdx'), []);
  }
  assert.equal(findTranslationQualityIssues('1%的價格變動約會使你的利潤率增加約5%', 'zh-TW',
    'docs/pages/trading/leverage-mechanics.mdx').length, 1);
});

test('MPC package labels preserve Go and Python and list Node.js only for webhook helpers', async () => {
  for (const { code, default: main } of locales) {
    const root = main ? '../fern/' : '../fern/translations/' + code + '/';
    const file = new URL(root + 'docs/pages/mpc-wallet/webhooks-and-sdks.mdx', import.meta.url);
    const body = await readFile(file, 'utf8');
    const packages = body.split('data-sixmm-canonical-anchor="choose-the-integration-package"')[1];
    assert.ok(packages, code);
    const labels = Array.from(packages.matchAll(/^\|([^|\n]+)\|/gm), match => match[1]).slice(2);
    assert.equal(labels.length, 2, code);
    for (const label of labels) {
      assert.match(label, /\bGo\b/, code);
      assert.match(label, /\bPython\b/, code);
    }
    assert.doesNotMatch(labels.find(label => /\bSDKs?\b/i.test(label)), /Node\.js/, code);
    assert.match(labels.find(label => /webhook/i.test(label)), /Node\.js/, code);
  }
});

test('reviewed metadata preserves diagnostic order and inserts missing fields once', async () => {
  const { polishMachineTranslation, findTranslationQualityIssues } = await import('./polish-core-translations.mjs');
  const input = '---\ntitle: Wrong\nslug: overview\n---\n[Trading Widget SDK](/demo)\n';
  const file = 'docs/pages/sdk/agent-sdk/overview.mdx';
  const issues = findTranslationQualityIssues(input, 'ja', file);
  assert.deepEqual(issues.map(issue => issue.split(': ')[1]), ['title', 'headline', 'description']);
  const result = polishMachineTranslation(input, 'ja', file);
  assert.match(result, /^---\ntitle: "6MM Agent SDK"\ndescription: .*\nheadline: .*\nslug: overview\n/);
  assert.deepEqual(findTranslationQualityIssues(result, 'ja', file), []);
  assert.equal(polishMachineTranslation(result, 'ja', file), result);
  const home = findTranslationQualityIssues(input, 'it', 'docs/pages/home.mdx');
  assert.equal(home[0], 'approved home description is missing');
  assert.match(home[1], /^approved core metadata is missing: title:/);
});

test('Russian and Ukrainian legal labels survive trading terminology cleanup', async () => {
  const { polishMachineTranslation: polish, findTranslationQualityIssues: issues } = await import('./polish-core-translations.mjs');
  for (const [lang, stale, positions] of [
    ['ru', 'Условия и позиции', 'Позиции'], ['uk', 'Умови та позиції', 'Позиції'],
  ]) {
    const root = new URL('../fern/translations/' + lang + '/', import.meta.url);
    const file = 'docs.yml';
    const terms = await readFile(new URL('docs/pages/legal/terms-and-conditions.mdx', root), 'utf8');
    const title = parse(terms.split('---')[1]).title;
    const nav = await readFile(new URL(file, root), 'utf8');
    assert.equal(polish(title, lang, file), title);
    assert.equal(polish(stale, lang, file), title);
    assert.equal(polish(lang === 'ru' ? 'Положения' : 'Положення', lang, file), positions);
    assert.ok(nav.includes('page: "' + title + '"'));
    assert.equal(issues(stale, lang, file).length, 1);
    assert.deepEqual(issues(nav, lang, file), []);
  }
});

test('Arabic website integration keeps its own label next to the trading position label', async () => {
  const { polishMachineTranslation: polish, findTranslationQualityIssues: issues } = await import('./polish-core-translations.mjs');
  const file = 'docs.yml';
  const root = new URL('../fern/translations/ar/', import.meta.url);
  const page = await readFile(new URL('docs/pages/customer-support/integration.mdx', root), 'utf8');
  const title = parse(page.split('---')[1]).title;
  assert.equal(title, 'تكامل الموقع والتطبيق');
  assert.equal(polish(title, 'ar', file), title);
  assert.equal(polish('الموقع', 'ar', file), 'المركز');
  const nav = await readFile(new URL(file, root), 'utf8');
  const stale = nav.replace(title, 'تكامل المركز والتطبيق');
  assert.notEqual(stale, nav);
  assert.equal(polish(stale, 'ar', file), nav);
  assert.equal(polish(nav, 'ar', file), nav);
  assert.ok(issues(stale, 'ar', file).length);
  assert.deepEqual(issues(nav, 'ar', file), []);
});

test('launch materials keep the same reviewed label in generated navigation and resource cards', async () => {
  const { polishMachineTranslation: polish, findTranslationQualityIssues: issues } = await import('./polish-core-translations.mjs');
  const page = 'docs/pages/resources/overview.mdx';
  for (const [locale, previous] of Object.entries({
    ja: '打ち上げ材料', 'zh-TW': '發射材料', vi: 'Vật liệu phóng', tr: 'Fırlatma Malzemeleri', ko: '발사 재료', el: 'Υλικά εκτόξευσης',
  })) {
    const root = new URL('../fern/translations/' + locale + '/', import.meta.url);
    const nav = await readFile(new URL('docs.yml', root), 'utf8');
    const cards = await readFile(new URL(page, root), 'utf8');
    const label = polish(previous, locale, 'docs.yml');
    assert.notEqual(label, previous, locale);
    for (const [file, original, prefix] of [['docs.yml', nav, '- section: '], [page, cards, '<Card title=']]) {
      const stale = original.replace(prefix + JSON.stringify(label), prefix + JSON.stringify(previous));
      assert.notEqual(stale, original, locale);
      assert.equal(polish(stale, locale, file), original, locale);
      assert.ok(issues(stale, locale, file).length, locale);
    }
    assert.equal(polish(previous, locale, page), previous, locale);
  }
});

test('reviewed Agent SDK copy replaces only a unique matching line', async () => {
  const { polishMachineTranslation } = await import('./polish-core-translations.mjs');
  const polish = text => polishMachineTranslation(text, 'fr', 'docs/pages/sdk/agent-sdk/overview.mdx');
  const link = '[Trading Widget SDK](/fr/sdk/trading-widget/overview)';
  const approved = polish(link);
  assert.notEqual(approved, link);
  assert.equal(polish(`Start\n${link} and ${link}\nEnd`), `Start\n${approved}\nEnd`);
  assert.equal(polish(`Start\n${link}`), `Start\n${approved}`);
  assert.equal(polish(`${link}\n${link}`), `${link}\n${link}`);
});

test('support guide prefetch preserves validation order when later reads fail', () =>
  withFixtureRoot('sixmm-support-order-', async root => {
    await copyFixtureScripts(root, ['check-customer-support.mjs', 'documentation-pages.mjs', 'documentation-config.mjs']);
    await linkFixtureDependencies(root);
    const { navigation, translations } = await docsFixture();
    // Keep a preceding tab and the complete support tree. Every subprocess
    // exercises this fixture without parsing unrelated routes or redirects.
    const config = {
      navigation: navigation.filter(item => item.tab === 'home' || item.tab === 'customerSupport'),
      translations: translations.filter(locale => locale.default || locale.lang === 'ja'),
    };
    const pages = config.navigation.find(item => item.tab === 'customerSupport').layout.flatMap(group => group.contents.map(page => page.path));
    for (const locale of config.translations) {
      const base = locale.default ? 'fern' : `fern/translations/${locale.lang}`;
      for (const file of [...pages, 'docs/pages/home.mdx', 'docs/pages/solutions/overview.mdx']) {
        const target = path.join(root, base, file);
        await mkdir(path.dirname(target), { recursive: true });
        const from = new URL(`../${base}/${file}`, import.meta.url);
        if (file.endsWith('/mcp-calls.mdx')) {
          await writeFile(target, (await readFile(from, 'utf8')).replace(/\r?\n/g, '\r\n'));
        } else await copyFile(from, target);
      }
    }
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify(config));
    const first = path.join(root, 'fern/translations/ja', pages[0]);
    const second = path.join(root, 'fern/translations/ja', pages[1]);
    const entry = path.join(root, 'fern/translations/ja/docs/pages/home.mdx');
    const firstBody = await readFile(first, 'utf8');
    const secondBody = await readFile(second, 'utf8');
    const run = () => runFixtureNode(root, ['scripts/check-customer-support.mjs']);
    await writeFile(first, 'short');
    await rm(second);
    await rm(entry);
    let result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ja: missing tenant guide content/);
    assert.doesNotMatch(result.stderr, /ENOENT|UnhandledPromiseRejection/);
    await writeFile(first, firstBody);
    result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /ENOENT/);
    assert.ok(result.stderr.includes(second));
    await writeFile(second, secondBody);
    result = run();
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(entry), result.stderr);
    await copyFile(new URL('../fern/translations/ja/docs/pages/home.mdx', import.meta.url), entry);
    result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Customer support docs verified/);

    const addedGuide = 'docs/pages/customer-support/new-guide.mdx';
    await writeFile(path.join(root, 'fern', addedGuide), await readFile(path.join(root, 'fern', pages[0]), 'utf8'));
    result = run();
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(addedGuide), result.stderr);
    assert.match(result.stderr, /missing from navigation/);
    const supportTab = config.navigation.find(item => item.tab === 'customerSupport');
    supportTab.layout[0].contents.push({ page: 'New guide', path: addedGuide });
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify(config));
    await writeFile(path.join(root, 'fern/translations/ja', addedGuide), firstBody);
    result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`verified: ${pages.length + 1} pages`));
  }));

const docsValidationAction = './.github/actions/validate-docs';

test('CI npm scripts run the pinned Fern and browser regression tools', async () => {
  const read = async file => JSON.parse(await readFile(new URL('../' + file, import.meta.url), 'utf8'));
  const fern = await read('fern/fern.config.json');
  const rootLock = await read('package-lock.json');
  const browser = await read('tests/browser/package.json');
  const browserLock = await read('tests/browser/package-lock.json');
  // A different configured version can cause the installed Fern CLI to delegate to npx.
  assert.equal(fern.version, rootLock.packages['node_modules/fern-api'].version);
  assert.equal(pkg.devDependencies['fern-api'], fern.version);
  assert.equal(browser.devDependencies.playwright, browserLock.packages['node_modules/playwright'].version);
  assert.ok(pkg.scripts.check.split(' && ').includes('npm run fern:check'));
  assert.equal(pkg.scripts['fern:check'], 'fern check --warnings');
  assert.equal(pkg.scripts['browser:check'], 'npm --prefix tests/browser test');
  assert.equal(browser.scripts['install:browsers'], 'playwright install chromium webkit');
  assert.equal(browser.scripts.test, 'node --test regression.test.mjs');
});

test('shared docs validation runs both gates and installs only the required browsers', async () => {
  const action = parse(await readFile(new URL(`../${docsValidationAction}/action.yml`, import.meta.url), 'utf8'));
  assert.equal(action.runs.using, 'composite');
  assert.equal(action.inputs['fern-token'].required, false);
  const [node, ...steps] = action.runs.steps;
  assert.match(node.uses, /^actions\/setup-node@/);
  const setup = node.with;
  assert.equal(setup['node-version'], 22);
  assert.equal(setup.cache, 'npm');
  assert.deepEqual(setup['cache-dependency-path'].trim().split(/\s+/), ['package-lock.json', 'tests/browser/package-lock.json']);
  assert.deepEqual(steps.map(step => step.run), [
    'npm ci --ignore-scripts',
    'npm run check',
    'npm ci --prefix tests/browser --ignore-scripts',
    'npm run install:browsers -- --with-deps --only-shell',
    'npm run browser:check',
  ]);
  assert.equal(steps[3]['working-directory'], 'tests/browser');
  assert.equal(steps[1].env.FERN_TOKEN, '${{ inputs.fern-token }}');
  for (const step of [node, ...steps]) {
    assert.equal(step.if, undefined);
    assert.ok(!step['continue-on-error']);
    if (step.run) assert.equal(step.shell, 'bash');
    if (step.run !== 'npm run check') assert.equal(step.env?.FERN_TOKEN, undefined);
  }
});

for (const [file, jobName] of [['docs-check.yml', 'validate'], ['docs-publish.yml', 'publish']]) {
  test(`${file} requires the shared validation action`, async () => {
    const workflow = parse(await readFile(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8'));
    const job = workflow.jobs[jobName];
    const [checkout, validate, ...remaining] = job.steps;
    assert.match(checkout.uses, /^actions\/checkout@/);
    assert.equal(checkout.with?.ref, undefined, 'Validate the revision that triggered this run');
    assert.equal(validate.uses, docsValidationAction);
    assert.equal(validate.with['fern-token'], '${{ secrets.FERN_TOKEN }}');
    assert.deepEqual(workflow.permissions, { contents: 'read' });
    for (const step of [checkout, validate, ...remaining]) {
      assert.equal(step.if, undefined, 'A failed prerequisite must stop the job');
      assert.ok(!step['continue-on-error']);
    }
    assert.ok(!job['continue-on-error']);
    if (jobName === 'publish') {
      assert.equal(job.if, "github.ref == 'refs/heads/main'");
      assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].run, './node_modules/.bin/fern generate --docs --no-prompt');
      assert.equal(remaining[0].env.FERN_TOKEN, '${{ secrets.FERN_TOKEN }}');
    } else {
      assert.equal(remaining.length, 0);
      assert.ok(Object.hasOwn(workflow.on, 'pull_request'));
      assert.deepEqual(workflow.on.pull_request ?? {}, {});
      assert.deepEqual(workflow.on.push, { branches: ['main'] });
      assert.equal(job.if, undefined);
    }
  });
}

function fixture(run) {
  return withFixtureRoot('sixmm-workflow-', async root => {
    await mkdir(path.join(root, 'scripts'));
    await mkdir(path.join(root, 'node_modules/.bin'), { recursive: true });
    const probe = `import fs from 'node:fs';
const name=process.argv[1].split(/[\\\\/]/).pop();
fs.appendFileSync('events.jsonl',JSON.stringify({name,args:process.argv.slice(2)})+'\\n');
if(process.env.FAIL_STEP===name)process.exit(7);
`;
    for (const name of ['generate-translations.mjs', 'polish-core-translations.mjs', 'stabilize-heading-anchors.mjs', 'check.mjs']) {
      await writeFile(path.join(root, 'scripts', name), probe);
    }
    await writeFile(path.join(root, 'node_modules/.bin/fern'), '#!/usr/bin/env node\n' + probe.replace("import fs from 'node:fs';", "const fs=require('node:fs');"), { mode: 0o755 });
    if (process.platform === 'win32') {
      await writeFile(path.join(root, 'node_modules/.bin/fern.cmd'), '@node "%~dp0fern" %*\r\n');
    }
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module', scripts: { ...pkg.scripts, check: 'node scripts/check.mjs' } }));
    await run((command, args = [], fail = '') => {
      // npm run provides its JS entry point, so no shell is needed for npm.cmd.
      const npm = process.env.npm_execpath;
      const npmCommand = npm ? process.execPath : 'npm';
      const npmArgs = npm ? [npm] : [];
      const result = spawnSync(npmCommand, [...npmArgs, 'run', command, '--', ...args], {
        cwd: root, encoding: 'utf8', env: { ...process.env, FAIL_STEP: fail, npm_config_ignore_scripts: 'false' }
      });
      return result;
    }, async () => (await readFile(path.join(root, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse));
  });
}

test('translation arguments reach the generator, then anchors run without those arguments', async () => {
  await fixture(async (run, events) => {
    const result = run('translations:generate', ['--locales=ja', '--force']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(await events(), [
      { name: 'generate-translations.mjs', args: ['--locales=ja', '--force'] },
      { name: 'stabilize-heading-anchors.mjs', args: [] }
    ]);
  });
});
test('failed translations stop before rewriting anchors', async () => {
  await fixture(async (run, events) => {
    assert.notEqual(run('translations:generate', [], 'generate-translations.mjs').status, 0);
    assert.equal((await events()).length, 1);
  });
});
test('publishing validates first and forwards Fern arguments', async () => {
  await fixture(async (run, events) => {
    const result = run('fern:publish', ['--no-prompt']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(await events(), [
      { name: 'check.mjs', args: [] }, { name: 'fern', args: ['generate', '--docs', '--no-prompt'] }
    ]);
  });
});
test('failed validation prevents any publication', async () => {
  await fixture(async (run, events) => {
    assert.notEqual(run('fern:publish', ['--no-prompt'], 'check.mjs').status, 0);
    assert.deepEqual(await events(), [{ name: 'check.mjs', args: [] }]);
  });
});

for (const [args, message] of [
  [['--locales='], /At least one locale/],
  [['--locales=,,'], /At least one locale/],
  [['--locales=ja', '--locales=fr'], /Specify --locales once/],
  [['--locales', 'ja'], /Unknown argument/],
  [['--locale=ja'], /Unknown argument/],
  [['--force'], /Unknown argument/],
  [['--locales=unknown'], /Unknown locale/],
]) {
  test(`translation checks reject invalid scope: ${args.join(' ')}`, () => {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./check-translations.mjs', import.meta.url)), ...args], {
      encoding: 'utf8', timeout: 10_000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stdout, /checks passed/);
  });
}

test('maintenance commands reject unsupported options before rewriting documents', () =>
  withFixtureRoot('sixmm-maintenance-options-', async root => {
    await copyFixtureScripts(root, [...linkRepairScripts, 'polish-core-translations.mjs', 'documentation-pages.mjs']);
    await linkFixtureDependencies(root);
    await mkdir(path.join(root, 'fern/docs/pages'), { recursive: true });
    const documentPath = path.join(root, 'fern/docs/pages/home.mdx');
    const original = '## Existing heading\n';
    await writeFile(documentPath, original);
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify({
      navigation: [{ path: 'docs/pages/home.mdx' }], translations: [{ default: true, lang: 'en' }],
    }));
    for (const [script, options] of [
      ['stabilize-heading-anchors.mjs', [['--chek'], ['--locales=ja'], ['--check', '--force']]],
      ['repair-translation-links.mjs', [['--check'], ['--locales=ja'], ['--force']]],
      ['polish-core-translations.mjs', [['--check'], ['--locales=ja'], ['--force']]],
    ]) {
      for (const args of options) {
        const result = runFixtureNode(root, [path.join('scripts', script), ...args]);
        assert.equal(result.status, 1, `${script}: ${result.stderr}`);
        assert.match(result.stderr, /Unknown argument/, `${script}: ${args.join(' ')}`);
        assert.equal(await readFile(documentPath, 'utf8'), original);
      }
    }
  }));

test('anchor validation preserves error order and avoids partial writes when a later locale is missing', () =>
  withFixtureRoot('sixmm-anchor-read-order-', async root => {
    await copyFixtureScripts(root, anchorScripts);
    await linkFixtureDependencies(root);
    const relative = 'docs/pages/example.mdx';
    const source = path.join(root, 'fern', relative);
    const japanese = path.join(root, 'fern/translations/ja', relative);
    const french = path.join(root, 'fern/translations/fr', relative);
    for (const file of [source, japanese, french]) await mkdir(path.dirname(file), { recursive: true });
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify({
      navigation: [{ path: relative }],
      translations: [{ lang: 'en', default: true }, { lang: 'ja' }, { lang: 'fr' }],
    }));
    await writeFile(source, '## Heading\n');
    await writeFile(japanese, '## 見出し\n');
    const run = args => runFixtureNode(root, ['scripts/stabilize-heading-anchors.mjs', ...args]);
    const check = run(['--check']);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /Non-native or unstable heading: en:docs\/pages\/example\.mdx/);
    const failedUpdate = run([]);
    assert.equal(failedUpdate.status, 1);
    assert.match(failedUpdate.stderr, /ENOENT/);
    assert.ok(failedUpdate.stderr.includes(french));
    assert.equal(await readFile(source, 'utf8'), '## Heading\n');
    assert.equal(await readFile(japanese, 'utf8'), '## 見出し\n');
    await writeFile(french, '## Titre\n');
    const update = run([]);
    assert.equal(update.status, 0, update.stderr);
    for (const file of [source, japanese, french]) {
      assert.match(await readFile(file, 'utf8'), /data-sixmm-canonical-anchor="heading"/);
    }
    const crlf = (await readFile(japanese, 'utf8')).replaceAll('\n', '\r\n');
    await writeFile(japanese, crlf);
    const verified = run(['--check']);
    assert.equal(verified.status, 0, verified.stderr);
    const repeat = run([]);
    assert.equal(repeat.status, 0, repeat.stderr);
    assert.match(repeat.stdout, /Updated 0 documentation files/);
    assert.equal(await readFile(japanese, 'utf8'), crlf);
  }));

for (const failure of ['missing-source', 'missing-later-translation', 'multiple-missing-translations', 'missing-before-invalid-path', 'invalid-path', 'valid']) {
  test(`link repair handles ${failure} without partial or unstable output`, () =>
    withFixtureRoot('sixmm-links-preflight-', async root => {
      await copyFixtureScripts(root, linkRepairScripts);
      await linkFixtureDependencies(root);
      await mkdir(path.join(root, 'fern/docs/pages'), { recursive: true });
      const paths = ['docs/pages/first.mdx', 'docs/pages/second.mdx'];
      await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify({
        navigation: [{ layout: [{ contents: paths.map((path, index) => ({
          path: ['missing-before-invalid-path', 'invalid-path'].includes(failure) && index === 1 ? { invalid: true } : path,
        })) }] }],
        translations: [{ lang: 'en', default: true }, ...generatedLocaleSpecs.map(locale => ({ lang: locale.code }))],
      }));
      const originals = new Map();
      for (const directory of ['fern', ...generatedLocaleSpecs.map(locale => `fern/translations/${locale.code}`)]) {
        for (const [index, relative] of paths.entries()) {
          const file = path.join(root, directory, relative);
          await mkdir(path.dirname(file), { recursive: true });
          const content = `---\ntitle: Page ${index}\nslug: ${index ? 'second' : 'first'}\n---\n` +
            (directory === 'fern' && index === 0 ? '[Next](/second)\n' : 'Content\n');
          const text = index === 1 ? content.replaceAll('\n', '\r\n') : content;
          await writeFile(file, text);
          originals.set(file, text);
        }
      }
      const run = (script, args = []) => runFixtureNode(root, ['scripts/' + script, ...args]);
      if (failure === 'valid') {
        const result = run('repair-translation-links.mjs');
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, new RegExp(`Updated files: ${generatedLocaleSpecs.length}\\.`));
        const stabilized = run('stabilize-heading-anchors.mjs');
        assert.equal(stabilized.status, 0, stabilized.stderr);
        for (const locale of generatedLocaleSpecs) {
          const file = path.join(root, 'fern/translations', locale.code, paths[0]);
          let repaired = await readFile(file, 'utf8');
          assert.match(repaired, /data-sixmm-canonical-anchor="localized-page-links"/);
          assert.match(repaired, /\n## [^\n]+\n/);
          assert.doesNotMatch(repaired, /<h2|undefined/);
          assert.ok(repaired.includes(`[Page 1](/${locale.code}/second)`));
          repaired = repaired.replace('[Page 1]', '[Reviewed label]');
          await writeFile(file, repaired);
          originals.set(file, repaired);
        }
        const anchors = run('stabilize-heading-anchors.mjs', ['--check']);
        assert.equal(anchors.status, 0, anchors.stderr);
        const repeat = run('repair-translation-links.mjs');
        assert.equal(repeat.status, 0, repeat.stderr);
        assert.match(repeat.stdout, /Updated files: 0\./);
        for (const [file, content] of originals) assert.equal(await readFile(file, 'utf8'), content, file);
        const changedFile = path.join(root, 'fern/translations/ja', paths[0]);
        const restored = originals.get(changedFile).replace('Content', 'Content [Next](/ja/second)');
        await writeFile(changedFile, restored);
        const reviewed = run('repair-translation-links.mjs');
        assert.equal(reviewed.status, 0, reviewed.stderr);
        assert.match(reviewed.stdout, /Updated files: 0\./);
        assert.equal(await readFile(changedFile, 'utf8'), restored, 'preserve the reviewed label and its section bookmark');
        // A second block from a merge must not erase both reviewed copies
        // when the page already contains the equivalent inline link.
        const duplicate = restored + restored.slice(restored.indexOf('{/* sixmm-localized-link-repair:start */}'));
        await writeFile(changedFile, duplicate);
        const conflict = run('repair-translation-links.mjs');
        assert.equal(conflict.status, 1);
        assert.match(conflict.stderr, /Invalid localized link repair markers: ja:docs\/pages\/first\.mdx/);
        assert.equal(await readFile(changedFile, 'utf8'), duplicate);
        await writeFile(changedFile, originals.get(changedFile).replace('(/ja/second)', '(/ja/obsolete)'));
        const corrected = run('repair-translation-links.mjs');
        assert.equal(corrected.status, 0, corrected.stderr);
        assert.match(corrected.stdout, /Updated files: 1\./);
        const correctedContent = await readFile(changedFile, 'utf8');
        assert.ok(correctedContent.includes('(/ja/second)'));
        assert.ok(!correctedContent.includes('(/ja/obsolete)'));

        // Keep the reviewed heading, anchor and link after its inline counterpart
        // returns, while removing a retired target and adding a new one.
        const source = path.join(root, 'fern', paths[0]);
        const end = '{/* sixmm-localized-link-repair:end */}';
        const custom = restored.replace('## 関連ページ', '## 資料 [SDK]');
        const mixed = custom.replace(end, '- [Retired](/ja/retired)\n- [Duplicate](/ja/second)\n' + end);
        await writeFile(changedFile, mixed);
        await writeFile(source, originals.get(source) + '[Overview](/first)\n');
        const expanded = run('repair-translation-links.mjs');
        assert.equal(expanded.status, 0, expanded.stderr);
        assert.equal(await readFile(changedFile, 'utf8'), custom.replace(end, '- [Page 0](/ja/first)\n' + end));
        const stable = run('repair-translation-links.mjs');
        assert.equal(stable.status, 0, stable.stderr);
        assert.match(stable.stdout, /Updated files: 0\./);
        await writeFile(changedFile, correctedContent);

        // Removing the last source link must still retire every existing repair section.
        await writeFile(source, originals.get(source).replace('[Next](/second)', 'Content'));
        const removed = run('repair-translation-links.mjs');
        assert.equal(removed.status, 0, removed.stderr);
        assert.match(removed.stdout, new RegExp(`Updated files: ${generatedLocaleSpecs.length}\\.`));
        assert.ok((await readFile(changedFile, 'utf8')).endsWith('Content\n'));
        return;
      }
      if (failure === 'invalid-path') {
        const result = run('repair-translation-links.mjs');
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /ERR_INVALID_ARG_TYPE/);
        for (const [file, content] of originals) assert.equal(await readFile(file, 'utf8'), content, file);
        return;
      }
      const missing = path.join(root, failure === 'missing-source' ? 'fern/docs/pages/second.mdx'
        : failure === 'missing-before-invalid-path' ? 'fern/translations/ja/docs/pages/first.mdx'
        : failure === 'multiple-missing-translations' ? 'fern/translations/ru/docs/pages/first.mdx'
        : 'fern/translations/ru/docs/pages/second.mdx');
      await rm(missing);
      originals.delete(missing);
      if (failure === 'multiple-missing-translations') {
        const laterMissing = path.join(root, 'fern/translations/ru/docs/pages/second.mdx');
        await rm(laterMissing);
        originals.delete(laterMissing);
      }
      const result = run('repair-translation-links.mjs');
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /ENOENT/);
      assert.ok(result.stderr.includes(missing), result.stderr);
      for (const [file, content] of originals) assert.equal(await readFile(file, 'utf8'), content, file);
    }));
}

for (const failure of ['missing-direct-file', 'missing-locale', 'unreadable-local-files', null]) {
  const label = failure ? `${failure} leaves earlier documents unchanged` : 'applies page-specific rules to nested files';
  test(`polishing ${label}`, () =>
    withFixtureRoot('sixmm-polish-preflight-', async root => {
      await copyFixtureScripts(root, polishScripts);
      for (const locale of locales.filter(item => !item.default)) {
        await mkdir(path.join(root, 'fern/translations', locale.code), { recursive: true });
      }
      const originals = new Map();
      const arabicNav = path.join(root, 'fern/translations/ar/docs.yml');
      if (failure !== 'missing-locale') {
        const stale = 'page: "تكامل المركز والتطبيق"\n';
        await writeFile(arabicNav, stale);
        originals.set(arabicNav, stale);
      }
      for (const locale of ['ja', 'zh-TW']) {
        for (const relative of ['docs.yml', 'docs/pages/home.mdx']) {
          const file = path.join(root, 'fern/translations', locale, relative);
          await mkdir(path.dirname(file), { recursive: true });
          const content = relative === 'docs.yml' ? 'label: "SDKs"\n' : '---\ntitle: Example\n---\nAgent SDKs\n';
          await writeFile(file, content);
          originals.set(file, content);
        }
      }
      if (failure === 'missing-direct-file') {
        const file = path.join(root, 'fern/translations/zh-TW/docs/pages/home.mdx');
        await rm(file);
        originals.delete(file);
      } else if (failure === 'missing-locale') {
        await rm(path.join(root, 'fern/translations/ar'), { recursive: true });
      } else if (failure === 'unreadable-local-files') {
        for (const name of ['000-first.mdx', '001-second.mdx']) {
          const destination = path.join(root, 'fern/translations/ja', name);
          if (process.platform === 'win32') {
            await linkDirectory(path.join(root, `missing-${name}`), destination);
          } else {
            await symlink(`missing-${name}`, path.join(root, 'fern/translations/ja', name), 'file');
          }
        }
      }
      const orderPage = path.join(root, 'fern/translations/de/docs/pages/trading/order-types.mdx');
      if (!failure) {
        await mkdir(path.dirname(orderPage), { recursive: true });
        await writeFile(orderPage, 'Ordnungstypen\n');
      }
      const result = runFixtureNode(root, ['scripts/polish-core-translations.mjs']);
      if (!failure) {
        assert.equal(result.status, 0, result.stderr);
        assert.equal(await readFile(orderPage, 'utf8'), 'Ordertypen\n');
        assert.equal(await readFile(arabicNav, 'utf8'), 'page: "تكامل الموقع والتطبيق"\n');
        return;
      }
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /ENOENT/);
      if (failure === 'unreadable-local-files') {
        assert.ok(result.stderr.includes(path.join(root, 'fern/translations/ja/000-first.mdx')));
        assert.doesNotMatch(result.stderr, /UnhandledPromiseRejection/);
      }
      for (const [file, content] of originals) assert.equal(await readFile(file, 'utf8'), content, file);
    }));
}

test('polishing recognizes path aliases while library imports stay read-only', () =>
  withFixtureRoot('sixmm-polish-entry-', async root => {
    await copyFixtureScripts(root, polishScripts);
    const script = 'scripts/polish-core-translations.mjs';
    const alias = process.platform === 'win32' ? 'linked-scripts/polish-core-translations.mjs' : 'scripts/linked-polish.mjs';
    if (process.platform === 'win32') {
      await linkDirectory(path.join(root, 'scripts'), path.join(root, 'linked-scripts'));
    } else {
      await symlink('polish-core-translations.mjs', path.join(root, alias), 'file');
    }
    for (const entry of [
      [script],
      [path.join(root, script)],
      [alias],
      ['--preserve-symlinks-main', alias],
    ]) {
      const result = runFixtureNode(root, [...entry, '--check']);
      assert.equal(result.status, 1, `${entry.join(' ')}: ${result.stderr}`);
      assert.match(result.stderr, /Unknown argument/);
    }
    const consumer = 'import { polishMachineTranslation } from "./scripts/polish-core-translations.mjs"; console.log(typeof polishMachineTranslation);';
    await writeFile(path.join(root, 'consumer.mjs'), consumer);
    for (const args of [
      ['consumer.mjs', '--check'],
      ['--input-type=module', '--eval', consumer, '--', '--check'],
      ['--input-type=module', '-', '--check'],
    ]) {
      const result = runFixtureNode(root, args, { input: consumer });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.trim(), 'function');
    }
    const expected = ['consumer.mjs', 'scripts'];
    if (process.platform === 'win32') expected.splice(1, 0, 'linked-scripts');
    assert.deepEqual((await readdir(root)).sort(), expected);
  }));

test('all configured languages have the shared interface labels', async () => {
  const { dictionaries } = JSON.parse(await readFile(fernPath('asset-source/interface/labels.json'), 'utf8'));
  for (const { code } of locales) {
    const labels = dictionaries[code] ?? dictionaries[code.split('-')[0]];
    assert.ok(labels, code);
    for (const key of Object.keys(dictionaries.en)) {
      assert.ok(labels[key]?.trim(), code + ': ' + key);
    }
  }
});

test('local asset readers keep literal # and percent escapes in filenames', () =>
  withFixtureRoot('sixmm # 预览-', async root => {
    await copyFixtureScripts(root, ['documentation-config.mjs', 'test-browser-host.mjs']);
    await mkdir(path.join(root, 'fern'));
    await mkdir(path.join(root, 'tests/browser'), { recursive: true });
    const assets = path.join(root, 'tests/browser/assets.mjs');
    await copyFile(new URL('../tests/browser/assets.mjs', import.meta.url), assets);
    const { readAsset } = await import(pathToFileURL(assets));
    const { readBrowserScript } = await import(pathToFileURL(path.join(root, 'scripts/test-browser-host.mjs')));
    const file = '示例 %20.js#1.js';
    await writeFile(path.join(root, 'fern', file), '42');
    assert.equal(readAsset(file), readAsset('./' + file));
    assert.equal(await readAsset(file), '42');
    assert.equal((await readBrowserScript(file)).runInNewContext(), 42);
  }));

function previewFixture(run) {
  return withFixtureRoot('sixmm preview options-', async root => {
    await copyFixtureScripts(root, ['preview-prediction.mjs', 'documentation-config.mjs']);
    await mkdir(path.join(root, 'node_modules/fern-api'), { recursive: true });
    const executable = path.join(root, 'node_modules/fern-api/cli.cjs');
    await writeFile(executable, `require('node:fs').writeFileSync('launch.json', JSON.stringify(process.argv.slice(2)));
if (process.env.SIXMM_PREVIEW_SIGNAL) process.kill(process.pid, process.env.SIXMM_PREVIEW_SIGNAL);
else process.exit(Number(process.env.SIXMM_PREVIEW_EXIT || 0));
`, { mode: 0o755 });
    await run(async (args = [], env = {}) => {
      await rm(path.join(root, 'launch.json'), { force: true });
      const result = runFixtureNode(root, ['scripts/preview-prediction.mjs', ...args], {
        env: { ...process.env, ...env },
      });
      const launch = await readOptionalFixture(root, 'launch.json');
      return { ...result, launch: launch && JSON.parse(launch) };
    }, executable);
  });
}

test('preview preserves default, custom and repeated identical port settings', async () => {
  await previewFixture(async run => {
    for (const [args, port, backend] of [
      [[], 3010, 3011],
      [['--port=3012', '--backend-port=3013'], 3012, 3013],
      [['--port=1024', '--backend-port=65535'], 1024, 65535],
      [['--port=3012', '--port=3012'], 3012, 3011],
    ]) {
      const result = await run(args);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.launch, ['docs', 'dev', '--port', String(port), '--backend-port', String(backend)]);
    }
  });
});
test('invalid preview options fail before starting Fern', async () => {
  await previewFixture(async run => {
    for (const args of [
      ['--port=3010=invalid'], ['--port=3012', '--port=3013'],
      ['--backend-port=3012', '--backend-port=3013'], ['--port', '3012'],
      ['--unknown'], ['--port=1023'], ['--backend-port=65536'],
      ['--port=3011'], ['--port=3012.5'], ['--port='],
    ]) {
      const result = await run(args);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /Unknown argument|Invalid|Specify|ports must differ/);
      assert.equal(result.launch, null, args.join(' '));
    }
  });
});
test('preview propagates child failures and reports a missing Fern installation', async () => {
  await previewFixture(async (run, executable) => {
    assert.equal((await run([], { SIXMM_PREVIEW_EXIT: '7' })).status, 7);
    await rm(executable);
    const missing = await run();
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Cannot find module/);
    assert.equal(missing.launch, null);
  });
});

test('preview reports POSIX signal termination', { skip: process.platform === 'win32' }, async () => {
  await previewFixture(async run => {
    for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGKILL', 137]]) {
      assert.equal((await run([], { SIXMM_PREVIEW_SIGNAL: signal })).status, status);
    }
  });
});

// Run the actual generator against a local provider stub. No network or
// repository documentation is touched, including when retries fail.

test('Java SDK sidebar count agrees with the documented baseline', async () => {
  const config = await docsFixture();
  const java = config.navigation.find(item => item.tab === 'sdk').layout
    .find(group => group.section === 'Agent Java SDK');
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const count = readme.match(/Java\s+sidebar contains (\d+) pages/);
  assert.equal(Number(count?.[1]), java.contents.length, 'Update the Java SDK baseline in README.md');
});

test('Java SDK install commands and Maven coordinates match the documented release', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const [, tag, revision] = readme.match(/Agent Java SDK documentation targets `(v\d+\.\d+\.\d+)`[^`]+commit `([0-9a-f]+)`/) ?? [];
  assert.ok(tag && revision, 'Missing Java SDK baseline in README.md');
  const repo = 'https://github.com/6mm-com/agent-java-sdk';
  const expected = ['com.sixmm.exchange.sdk', 'agent', tag.slice(1)];
  for (const locale of locales) {
    const base = locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/';
    const root = new URL(base + 'docs/pages/sdk/agent-sdk/java/', import.meta.url);
    const overview = await readFile(new URL('overview.mdx', root), 'utf8');
    assert.ok(overview.includes('`' + expected.join(':') + '`'), locale.code);
    for (const page of ['quick-start', 'upgrade']) {
      const context = locale.code + ' ' + page;
      const body = await readFile(new URL(page + '.mdx', root), 'utf8');
      assert.ok(body.includes('](' + repo + '/tree/' + revision + ')'), context);
      const xml = body.match(/^```xml\r?\n([\s\S]*?)^```/m)?.[1] ?? '';
      const fields = ['groupId', 'artifactId', 'version'].map(key =>
        xml.match(new RegExp('<' + key + '>([^<]+)</' + key + '>'))?.[1].trim());
      assert.deepEqual(fields, expected, context);
      const commands = body.match(/^```bash\r?\n([\s\S]*?)^```/m)?.[1].trim().split(/\r?\n/) ?? [];
      assert.equal(commands.at(-1), 'mvn install', context);
      if (page === 'quick-start') {
        assert.equal(commands[0], 'git clone ' + repo + '.git', context);
        assert.ok(commands.includes('git checkout ' + tag), context);
      } else {
        assert.ok(commands[0].startsWith('git clone --branch ' + tag + ' --single-branch ' + repo + '.git '), context);
        assert.ok(commands.includes("git rev-parse '" + tag + "^{commit}'"), context);
      }
    }
  }
});

test('brand previews, download variants and size tables agree across locales', async () => {
  const origin = 'https://raw.githubusercontent.com/6mm-com/docs/main/fern/docs/assets/brand/';
  const pages = ['design-and-assets/asset-downloads', 'solutions/overview'];
  const dimensions = content => [...content.matchAll(/^\|[^\n]*?(\d+)\s*[×xX]\s*(\d+)[^\n]*\|\s*$/gm)]
    .map(([, width, height]) => width + 'x' + height);
  const sources = (content, tag) => [...content.matchAll(/<(img|Download)\b[^>]*?\bsrc=["']([^"']+)["']/g)]
    .filter(([, name, value]) => name === tag && value.startsWith(origin)).map(([, , value]) => value);
  const archive = (language, name) => origin + language + '/downloads/6mm-' + name + '-assets.zip';
  const english = await readFile(new URL('../fern/docs/pages/' + pages[0] + '.mdx', import.meta.url), 'utf8');
  const expectedSizes = dimensions(english);
  assert.ok(expectedSizes.length > 0);
  for (const locale of locales) {
    // The Chinese edition lists Chinese packages first. Other editions use
    // English previews and offer both languages for banners and cards.
    const [first, second] = locale.code === 'zh-CN' ? ['zh', 'en'] : ['en', 'zh'];
    const root = new URL(locale.default ? '../fern/' : '../fern/translations/' + locale.code + '/', import.meta.url);
    const [downloads, overview] = await Promise.all(pages.map(page =>
      readFile(new URL('docs/pages/' + page + '.mdx', root), 'utf8')));
    const image = name => origin + first + '/images/' + name;
    const ext = first === 'en' ? '.png' : '.jpg';
    const banner = image('1920X600' + ext);
    assert.deepEqual(sources(overview, 'img'), [banner], locale.code);
    assert.deepEqual(sources(downloads, 'img'), [image('6MM-teal.png'), banner, image('1280X720' + ext)], locale.code);
    assert.deepEqual(sources(downloads, 'Download'), [
      archive(first, 'logo'), archive(first, 'entry-banner'), archive(second, 'entry-banner'),
      archive(first, 'card-entry'), archive(second, 'card-entry'),
    ], locale.code);
    assert.deepEqual(dimensions(downloads), expectedSizes, 'Different recommended sizes in ' + locale.code);
  }
});

test('legacy language prefixes redirect both the bare homepage and nested paths', async () => {
  const { redirects } = await docsFixture();
  const routes = new Map(redirects.map(rule => [rule.source, rule]));
  const english = ['en', 'en-Asia', 'en-142', 'en-SG', 'uz', 'uz-UZ', 'fil', 'fil-PH', 'az', 'az-AZ'];
  const targets = { zh: 'zh-CN', es: 'es-ES', 'es-AR': 'es-419', pt: 'pt-PT' };
  for (const code of english) targets[code] = '';
  for (const [code, locale] of Object.entries(targets)) {
    const prefix = locale ? '/' + locale : '';
    for (const suffix of ['', '/:slug*']) {
      const source = '/' + code + suffix;
      assert.equal(routes.get(source)?.destination, prefix + suffix || '/', 'Incorrect fallback for ' + source);
      assert.equal(routes.get(source)?.permanent, true, 'Expected permanent redirect for ' + source);
    }
  }
});

test('SDK roots go to their overviews before a wildcard can forward an empty slug', async () => {
  const { redirects } = await docsFixture();
  for (const sdk of ['agent-sdk', 'trading-widget']) {
    const wildcard = redirects.findIndex(rule => rule.source === '/' + sdk + '/:slug*');
    assert.equal(redirects[wildcard]?.destination, '/sdk/' + sdk + '/:slug*');
    for (const root of ['/' + sdk, '/sdk/' + sdk]) {
      const index = redirects.findIndex(rule => rule.source === root);
      assert.equal(redirects[index]?.destination, '/sdk/' + sdk + '/overview', root);
      if (root === '/' + sdk) assert.ok(index < wildcard, 'Wildcard shadows ' + root);
    }
  }
});

test('page and section redirects target published routes and leave canonical URLs reachable', async () => {
  const { activeDocumentationPages } = await import('./documentation-pages.mjs');
  const { sectionIndexPaths } = await import('./documentation-index.mjs');
  const { frontmatter } = await import('./documentation-text.mjs');
  const config = await docsFixture();
  const slugs = await Promise.all(activeDocumentationPages(config).map(async file =>
    frontmatter((await readFile(fernPath(file), 'utf8')).replaceAll('\r\n', '\n')).slug));
  const paths = [...slugs.map(slug => slug === '/' ? '' : '/' + slug), ...sectionIndexPaths(config).keys()];
  const prefixes = locales.filter(locale => !locale.default).map(locale => '/' + locale.code);
  const published = new Set(['', ...prefixes].flatMap(prefix => paths.map(path => prefix + path || '/')));
  // HTML pages and per-section indexes do not cover the Markdown URLs or
  // the language indexes advertised at the end of llms.txt.
  for (const prefix of ['', ...prefixes]) {
    for (const file of ['/llms.txt', ...slugs.map(slug =>
      slug === '/' ? (prefix ? '.md' : '/index.md') : '/' + slug + '.md')]) {
      const route = prefix + file;
      assert.ok(!published.has(route), 'Duplicate AI index route ' + route);
      published.add(route);
    }
  }
  const sources = new Set();
  for (const { source, destination } of config.redirects) {
    assert.ok(!sources.has(source), 'Duplicate redirect for ' + source);
    sources.add(source);
    for (const prefix of source.includes('/:locale') ? prefixes : ['']) {
      const from = source.replace('/:locale', prefix);
      if (from.endsWith('/:slug*')) {
        const base = from.slice(0, -':slug*'.length);
        const hidden = [...published].find(path => path.startsWith(base));
        assert.equal(hidden, undefined, 'Wildcard ' + source + ' shadows ' + hidden);
        continue;
      }
      const to = destination.replace('/:locale', prefix);
      assert.ok(!published.has(from), 'Redirect shadows ' + from);
      assert.ok(published.has(to), 'Unknown redirect destination for ' + from + ' → ' + to);
    }
  }
});

test('the crawler checks use the robots file selected by Fern', async () => {
  const { robotsPath } = await import('./documentation-config.mjs');
  const config = await docsFixture();
  for (const file of ['./robots.txt', 'robots.txt']) {
    config.agents['robots-txt'] = file;
    assert.equal(robotsPath(config), fernPath('robots.txt'));
  }
  for (const file of [undefined, '', 42, './llms.txt', './assets/robots.txt', '../robots.txt']) {
    config.agents['robots-txt'] = file;
    assert.throws(() => robotsPath(config), /agents.robots-txt/);
  }
});

test('AI section indexes cannot collide across tabs or be hidden by legacy redirects', async () => {
  const { sectionIndexPaths } = await import('./documentation-index.mjs');
  const config = {
    tabs: { solutions: { 'skip-slug': true }, sdk: { 'skip-slug': true } },
    navigation: [
      { tab: 'solutions', layout: [{ section: 'Compliance & Launch' }] },
      { tab: 'sdk', layout: [{ section: 'Compliance Launch' }, { section: 'Agent SDK' }] },
    ],
  };
  assert.throws(() => sectionIndexPaths(config), /Duplicate section index .*compliance-launch.*solutions and sdk/);
  const [overview, agent] = config.navigation[1].layout;
  overview.slug = 'sdk-launch';
  config.redirects = [{ source: '/agent-sdk/:slug*' }];
  assert.throws(() => sectionIndexPaths(config), /agent-sdk.*shadowed by redirect/);
  agent.slug = 'agent-sdk-overview';
  assert.deepEqual([...sectionIndexPaths(config)], [
    ['/compliance-launch/llms.txt', 'solutions'],
    ['/sdk-launch/llms.txt', 'sdk'],
    ['/agent-sdk-overview/llms.txt', 'sdk'],
  ]);
  config.redirects.push({ source: '/sdk-launch/llms.txt' });
  assert.throws(() => sectionIndexPaths(config), /sdk-launch.*shadowed by redirect/);
});

test('only special indexing directives or quoted SEO keys need YAML parsing', async () => {
  const { frontmatter, indexingDisabled } = await import('./documentation-text.mjs');
  const ordinary = '---\ntitle: Guide\ncanonical-url: https://docs.example.com/guide\n---\n```yaml\nnoindex: true\n```';
  const meta = frontmatter(ordinary, () => assert.fail('unexpected YAML parse'));
  assert.equal(indexingDisabled(meta), false);
  for (const field of ['noindex', 'nofollow']) {
    for (const value of ['false', 'FALSE # public', 'False']) {
      assert.equal(indexingDisabled(frontmatter('---\n' + field + ': ' + value + '\n---', parse)), false);
    }
  }
});

test('the AI index uses canonical Markdown paths in navigation order and excludes hidden pages', async () => {
  const { documentationIndex } = await import('./documentation-index.mjs');
  const config = {
    title: 'Docs', metadata: { 'canonical-host': 'docs.example.com' },
    agents: { 'llms-txt': './llms.txt' },
    translations: [{ lang: 'en', default: true }, { lang: 'ja' }],
    tabs: { start: { 'display-name': 'Start' } },
    navigation: [{ tab: 'start', layout: [{ contents: ['home', 'guide', 'hidden', 'guide'].map(name =>
      ({ path: 'docs/pages/' + name + '.mdx' })) }] }],
  };
  const pages = new Map([
    ['docs/pages/home.mdx', '---\r\ntitle: Welcome\r\nslug: /\r\ndescription: Start here\r\n---'],
    ['docs/pages/guide.mdx', '---\ntitle: Guide\nslug: topic/setup\nsubtitle: Install\n---'],
    ['docs/pages/hidden.mdx', '---\ntitle: Draft\nslug: draft\nnoindex: true\n---'],
  ]);
  const render = () => documentationIndex(config, file => pages.get(file));
  const index = await render();
  assert.deepEqual(Array.from(index.matchAll(/\]\(https:\/\/docs.example.com\/([^)]+)\)/g), m => m[1]),
    ['index.md', 'topic/setup.md', 'ja/llms.txt', 'ja.md']);
  assert.ok(index.includes('Start here') && index.includes('Install'));
  assert.ok(index.includes('`/{lang}/{path}.md`') && index.includes('`/{lang}.md`'));
  assert.doesNotMatch(index, /Draft|\/\.md/);
  const guide = 'docs/pages/guide.mdx';
  const original = pages.get(guide);
  const explicit = original.replace('slug:', 'canonical-url: https://docs.example.com/topic/setup\nslug:');
  pages.set(guide, explicit);
  assert.equal(await render(), index);
  pages.set(guide, explicit.replace('com/topic/setup', 'com/topic/other'));
  await assert.rejects(render, /Canonical URL mismatch.*guide\.mdx/);
  const notice = '> **Planned — not yet launched**';
  pages.set(guide, [original, '', notice, '> Not currently available.'].join('\n').replaceAll('\n', '\r\n'));
  assert.equal(await render(), index.replace('Install', 'Planned — not yet launched. Install'));
  const launch = 'MPC Wallet is in development ahead of its public launch.';
  const note = '<Note>\n' + launch + ' Plans may change.\n</Note>';
  pages.set(guide, [original, 'Overview.', note].join('\n\n').replaceAll('\n', '\r\n'));
  assert.equal(await render(), index.replace('Install', launch + ' Install'));
  for (const body of ['> **Note**', 'Other text\n\n' + notice, '```md\n' + notice + '\n```',
    '## Later\n\n' + note, '```mdx\n' + note + '\n```', '<Note>\nUnrelated note.\n</Note>']) {
    pages.set(guide, original + '\n\n' + body);
    assert.equal(await render(), index);
  }
  pages.set(guide, [
    original,
    '<Button icon="host" href="https://admin.example.org/">Open console</Button>',
    '<Button href="/topic/setup">Internal page</Button>',
    '<Download src="https://cdn.example.org/docs.zip">\n  Get the archive\n</Download>',
    '```mdx', '<Download src="https://cdn.example.org/fake.zip">Example</Download>', '```',
  ].join('\n'));
  pages.set('docs/pages/hidden.mdx', pages.get('docs/pages/hidden.mdx') +
    '\n<Button href="https://admin.example.org/draft">Draft console</Button>');
  const withActions = await render();
  assert.equal(withActions, index.replace('Install', [
    'Install', '  - [Open console](https://admin.example.org/)', '  - [Get the archive](https://cdn.example.org/docs.zip)',
  ].join('\n')));
  for (const field of ['noindex', 'nofollow']) {
    for (const directive of [field + ': TRUE', field + ': true # hidden', '"' + field + '": true']) {
      pages.set(guide, original.replace('slug:', directive + '\nslug:') +
        '\n<Button href="https://admin.example.org/private">Private link</Button>');
      assert.doesNotMatch(await render(), /topic\/setup|private/);
    }
  }
  pages.set(guide, explicit.replace('canonical-url:', '"canonical-url":').replace('com/topic/setup', 'com/topic/other'));
  await assert.rejects(render, /Canonical URL mismatch.*guide\.mdx/);
  pages.set(guide, original.replace('topic/setup', 'index'));
  await assert.rejects(render, /Duplicate Markdown URL/);
  pages.set(guide, '---\ntitle: Guide\n---');
  await assert.rejects(render, /Incomplete index metadata/);
  pages.set(guide, original.replace('Install', '　'));
  await assert.rejects(render, /Incomplete index metadata/);
});

test('robots.txt declares the canonical sitemap and an explicit root allow for all crawlers', async () => {
  const { hasPublicRobotsRules } = await import('./documentation-config.mjs');
  const sitemap = 'Sitemap: https://docs.6mm.com/sitemap.xml';
  const rules = 'User-agent: *\nAllow: /\n' + sitemap;
  assert.equal(hasPublicRobotsRules(rules), true);
  assert.equal(hasPublicRobotsRules(['USER-AGENT: *', sitemap, 'User-agent: Example', 'allow: / # public'].join('\r\n')), true);
  for (const invalid of [
    rules.replace('Allow:', 'Disallow:'),
    rules.replace('User-agent:', '# User-agent:'),
    rules.replace('Allow:', '# Allow:'),
    rules.replace(sitemap, '# ' + sitemap),
    rules + '.legacy',
    rules.replace('Allow:', 'Disallow: /\nUser-agent: Example\nAllow:'),
    rules.replace('Allow:', 'Allow:\n'),
    rules.replace('sitemap.xml', 'Sitemap.xml'),
  ]) assert.equal(hasPublicRobotsRules(invalid), false, invalid);
});

test('card icons retain their original destinations across translations and reordering', async () => {
  const { cardDestinations } = await import('./documentation-text.mjs');
  const a = '<Card icon="java" href="/java">Java</Card>';
  const b = '<Card href="/php" icon="php">PHP</Card>';
  const ja = a.replace('/java', '/ja/java');
  const php = b.replace('/php', '/ja/php');
  const source = cardDestinations(a + b + a);
  assert.deepEqual(cardDestinations([php, ja, ja, '`' + a + '`', '~~~md', b, '~~~'].join('\n'), 'ja'), source);
  assert.notDeepEqual(cardDestinations(ja + php, 'ja'), source);
  assert.notDeepEqual(cardDestinations(ja.replace('"/ja/java"', '"/ja/php"') +
    php.replace('"/ja/php"', '"/ja/java"') + ja, 'ja'), source);
  assert.deepEqual([...cardDestinations('<CardGroup><Card data-icon="x" href="/guide"></Card></CardGroup>')], []);
});

test('quoted whitespace is not a page title, summary, or slug', async () => {
  const { hasPageMetadata, frontmatter } = await import('./documentation-text.mjs');
  const page = '---\ntitle: Guide\nsubtitle: Start here\nslug: sdk\n---';
  assert.equal(hasPageMetadata(frontmatter(page)), true);
  for (const value of ['Guide', 'Start here', 'sdk']) {
    assert.equal(hasPageMetadata(frontmatter(page.replace(value, '" \u3000"'))), false);
  }
  assert.equal(hasPageMetadata({ ...frontmatter(page), description: '   ' }), false);
  assert.equal(hasPageMetadata({ ...frontmatter(page), headline: '\t' }), false);
});

test('article metadata, section anchors and headings cannot stand in for a missing translation', async () => {
  const { hasPageBody } = await import('./documentation-text.mjs');
  const shell = '---\ntitle: Guide\nslug: guide\n---\n\n<span id="guide" data-sixmm-canonical-anchor="guide"></span>\n\n## Guide\n\n***\n';
  assert.equal(hasPageBody(shell), false);
  assert.equal(hasPageBody(shell + '  \u3000  '), false);
  for (const body of ['Read more', '| Name |', '```md\n## Example\n```', '<Card href="/guide" />']) {
    assert.equal(hasPageBody(shell + body), true);
  }
});

test('valid related links do not hide broken inline Markdown or translated delimiters', async () => {
  const { malformedPageLinks } = await import('./documentation-text.mjs');
  assert.deepEqual(malformedPageLinks([
    '[Valid](/fr/guide) événements privés](/fr/websocket) ou [REST](/fr/rest).',
    'Example `privés](/path)`', '[`WebSocket`](/guide)', '[A [nested] title](/guide)',
    '~~~md', 'text](/example)', '~~~',
  ].join('\n')), ['](/fr/websocket)']);
  const broken = ['[Read] (/guide)', '[指南]（/guide）', '【指南】（/guide）', '[Link (/guide)'];
  assert.deepEqual(malformedPageLinks([
    ...broken, '[Guide](/ja/guide)', '[Related](/ja/guide)', 'Example `[Text] (/path)`',
    '~~~md', '[Example] (/example)', '~~~', '```', '[Example]（/example）', '```',
  ].join('\n')), broken);
});

test('example endpoints stay copyable without creating links to reserved domains', async () => {
  const { linkedExampleUrls } = await import('./documentation-text.mjs');
  const webhook = 'https://partner.example.com/6mm/webhook';
  assert.deepEqual(linkedExampleUrls([
    `| webhookUrl | ${webhook} |`, '[Example](https://example.org)', '<Card href="https://api.example.net:8000/v1" />',
    '`https://example.com/path`', '~~~', webhook, '~~~', '```java', webhook, '```',
    'https://notexample.com/path', 'https://example.com.docs.test/path', 'https://docs.6mm.com/example.org',
  ].join('\n')), [webhook, 'https://example.org', 'https://api.example.net:8000/v1']);
});

test('SDK configuration quotes and translated punctuation cannot become part of a link', async () => {
  const { linkedExampleUrls } = await import('./documentation-text.mjs');
  const host = 'https://app.6mm.com';
  const bad = [
    `Pass baseUrl: '${host}'.`, `傳入 baseUrl：'${host}'。`,
    `Przekaż baseUrl: „${host}”.`, `baseUrl: '${host}'를 전달합니다.`,
    `Passez baseUrl\u00a0: '${host}'.`, `baseUrl iletin: '${host}'.`,
  ];
  assert.deepEqual(linkedExampleUrls(bad.join('\n')), bad.map(() => host));
  assert.deepEqual(linkedExampleUrls([
    ...bad.map(value => '`' + value + '`'), '```js', ...bad, '```',
    `Pass baseUrl: '[${host}](${host}/)'.`, `Przekaż baseUrl: „[${host}](${host}/)”.`,
    `[Launch App](${host})`, `<Card href="${host}" />`, `| Production | ${host}/sdk/v1/index.js |`,
  ].join('\n')), []);
});

test('external links retain email schemes, exact fragments and repeated targets outside code examples', async () => {
  const { externalDestinations } = await import('./documentation-text.mjs');
  const url = 'https://example.com/guide?q=1#旧-sdk-升级';
  assert.deepEqual(externalDestinations([
    '[Report](mailto:security@example.com)', `[Guide](${url})`, `<Card href="${url}" />`,
    '[Broken] (https://example.com)', '[Broken]（https://example.com）', '[Broken](mailto :a@b.example)',
    '`[Code](https://example.com)`', '```html', '<a href="https://example.com">', '```',
    '~~~md', '[Code](https://example.com)', '~~~', '[Internal](/guide)',
  ].join('\n')), [url, url, 'mailto:security@example.com']);
});

test('link diagnostics share one example removal per page and keep independent results', async () => {
  const { inspectPageLinks } = await import('./documentation-text.mjs');
  let scans = 0;
  class Page extends String {
    replace(...args) { scans++; return super.replace(...args); }
  }
  const here = '/guide';
  const routes = new Map([[here, 'guide.mdx']]);
  const check = text => inspectPageLinks(new Page(text), here, routes, () => new Set(['start']));
  assert.deepEqual(check([
    '[Correct](#start) [Missing](#unknown) [Broken] (/guide)',
    'https://example.com/test [Official](https://docs.6mm.com/)',
    '<Card icon="home" href="/guide" />',
    '`[Code](/ignore)`', '~~~md', '[Code](https://example.org/no)', '~~~',
  ].join('\n')), {
    missing: ['#unknown'], malformed: ['[Broken] (/guide)'],
    examples: ['https://example.com/test'], external: ['https://docs.6mm.com/'],
    cards: new Map([['home → /guide', 1]]),
  });
  assert.equal(scans, 1);
  assert.deepEqual(check('[Next](/absent)'), { missing: ['/absent'], malformed: [], examples: [], external: [], cards: new Map() });
  assert.equal(scans, 1, 'Plain text needs no example removal');
  assert.deepEqual(check('~~~md\n[Hidden](/hidden)\n~~~\n[Visible](/next)').missing, ['/next']);
  assert.equal(scans, 2, 'A new page gets its own extraction');
});

test('authored links resolve against active pages and their localized bookmarks', async () => {
  const { unresolvedPageLinks } = await import('./documentation-text.mjs');
  const { pageBookmarks } = await import('./heading-anchors.mjs');
  const here = '/zh-CN/resources/contact';
  const guide = '/zh-CN/sdk/overview';
  const pages = new Map([[here, 'contact.mdx'], [guide, 'sdk.mdx'], ['/zh-CN', 'home.mdx']]);
  const ids = new Map([
    ['contact.mdx', pageBookmarks('## Contacts')],
    ['sdk.mdx', pageBookmarks([
      '<span id="old-title" data-sixmm-anchor-target="start"></span>',
      '<span id="start" data-sixmm-canonical-anchor="start"></span>', '', '## 入门',
      '<Accordion title="Can I retry?" id="retry">Yes</Accordion>',
      '<Accordion title="How often?">Once</Accordion>', '~~~md', '## Gone', '<Accordion title="Gone">', '~~~',
    ].join('\n'))],
  ]);
  assert.deepEqual(ids.get('sdk.mdx'), new Set(['old-title', 'start', '入门', 'retry', 'how-often']));
  const prose = [
    '[Home](/zh-CN/)', '[Local](#contacts)', '[Old](' + guide + '/?from=a#old-title)',
    '<Card href="' + guide + '#' + encodeURIComponent('入门') + '" />',
    '[Missing](/zh-CN/sdk/obsolete)', '<Card href="' + guide + '#gone" />',
    '[Typo](#contact)', '[Invalid](' + guide + '#%zz)',
    '`[Sample](/missing)`', '~~~md', '<Card href="/fake" />', '~~~',
    '[External](https://example.org/#other)', '![Logo](/docs/images/logo.png)',
    '[Here](./contact#contacts)', '<Card href="../sdk/overview?from=contact#old-title" />',
    '[Missing](../sdk/obsolete)', '<Card href="./contact#gone" />', '`[Sample](../sdk/hidden)`',
  ].join('\n');
  assert.deepEqual(unresolvedPageLinks(prose, here, pages, page => ids.get(page)), [
    '/zh-CN/sdk/obsolete', guide + '#gone', '#contact', guide + '#%zz',
    '../sdk/obsolete', './contact#gone',
  ]);
});

test('translation preserves signed amounts and recognizes localized thousands separators', async () => {
  const { predictionAmounts } = await import('./documentation-text.mjs');
  const { protectText } = await import('./translation-text.mjs');
  const sentence = '1,000 USDT | +385 USDT | −100 USDT';
  const protectedText = protectText(sentence);
  assert.doesNotMatch(protectedText.text, /1,000|385|100|USDT/);
  assert.equal(protectedText.restore(protectedText.text), sentence);
  for (const value of ['1.000 USDT', '1\u00a0000\u00a0USDT', '1,000USDT', '1000 USDT']) {
    assert.deepEqual(predictionAmounts(value + ' | +385 USDT | -100 USDT'), predictionAmounts(sentence));
  }
  assert.notDeepEqual(predictionAmounts('1. 000 USDT'), predictionAmounts('1,000 USDT'));
  assert.notDeepEqual(predictionAmounts('−100 USDT'), predictionAmounts('100 USDT'));
  assert.notDeepEqual(predictionAmounts('490 USDT'), predictionAmounts('485 USDT'));
});

test('nonbreaking spaces produce the same native anchors as Fern and reserve those IDs', async () => {
  const { checkLegacyAliases, sections } = await import('./heading-anchors.mjs');
  const labels = sections('## Étape\u00a01\u00a0: Accès\n## Шаг\u00a02. Счёт\n## Шаг 2. Счёт');
  assert.deepEqual(labels.headings.map(h => h.nativeId), ['étape-1--accès', 'шаг-2-счёт', 'шаг-2-счёт-1']);
  const duplicate = sections([
    '<span id="étape-1--accès" data-sixmm-anchor-target="access" aria-hidden="true"></span>',
    '<span id="access" data-sixmm-canonical-anchor="access" aria-hidden="true"></span>',
    '## Étape\u00a01\u00a0: Accès',
  ].join('\n\n'));
  assert.throws(() => checkLegacyAliases(duplicate, 'guide'), /Duplicate legacy alias/);
});

test('legacy bookmarks follow reordered chapters without duplicating native IDs or reading code samples', async () => {
  const { retainLegacyAliases } = await import('./heading-anchors.mjs');
  const bookmark = (id, target) => `<span id="${id}" data-sixmm-anchor-target="${target}" aria-hidden="true"></span>\n\n`;
  const chapter = (id, title) => `<span data-sixmm-canonical-anchor="${id}" aria-hidden="true"></span>\n\n## ${title}\n\n`;
  const start = bookmark('old-start', 'start');
  const usage = bookmark('old-usage', 'usage');
  const sample = '```mdx\n' + bookmark('sample', 'other') + '```\n';
  const previous = start + chapter('start', 'Intro') + usage + chapter('usage', 'Steps') + sample;
  const translated = chapter('usage', 'Instructions') + chapter('start', 'Setup');
  const expected = usage + chapter('usage', 'Instructions') + start + chapter('start', 'Setup');
  assert.equal(retainLegacyAliases(previous, translated, 'guide'), expected);
  assert.equal(retainLegacyAliases(previous, expected, 'guide'), expected);
  const renamed = chapter('usage', 'Old-usage') + chapter('start', 'Old-start');
  assert.equal(retainLegacyAliases(previous, renamed, 'guide'), renamed);
  const conflicting = chapter('usage', 'Old-start') + chapter('start', 'Intro');
  assert.throws(() => retainLegacyAliases(previous, conflicting, 'guide'), /Duplicate legacy alias.*old-start/);
});

test('related page markers list only available translations and require one matching shared chapter', () =>
  withFixtureRoot('sixmm-related-chapters-', async root => {
    await copyFixtureScripts(root, anchorScripts);
    await linkFixtureDependencies(root);
    const relative = 'docs/pages/guide.mdx';
    const translations = [{ lang: 'en', default: true }, { lang: 'fr' }, { lang: 'ar' }, { lang: 'ja' }, { lang: 'pt-PT' }];
    for (const locale of translations) {
      const directory = locale.default ? 'fern' : 'fern/translations/' + locale.lang;
      const file = path.join(root, directory, relative);
      await mkdir(path.dirname(file), { recursive: true });
      const prefix = locale.default ? '' : '/' + locale.lang;
      const related = '<span id="localized-page-links" data-sixmm-canonical-anchor="localized-page-links" aria-hidden="true"></span>\n\n## Related\n';
      let text = '## Start\n[A](' + prefix + '/a)\n\n## End\n[B](' + prefix + '/b)\n\n';
      if (locale.lang === 'fr') text += related + '[A](/fr/a)\n';
      if (locale.lang === 'ar') text += related + '[A](/ar/a) [B](/ar/b)\n';
      if (locale.lang === 'pt-PT') text += related + '[B](/pt-PT/b)\n';
      await writeFile(file, text);
    }
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify({ navigation: [{ path: relative }], translations }));
    const run = (...args) => runFixtureNode(root, ['scripts/stabilize-heading-anchors.mjs', ...args]);
    const build = run();
    assert.equal(build.status, 0, build.stderr);
    const french = path.join(root, 'fern/translations/fr', relative);
    const generated = await readFile(french, 'utf8');
    const arabic = await readFile(path.join(root, 'fern/translations/ar', relative), 'utf8');
    assert.match(generated, /data-sixmm-related-locales="fr ar" data-sixmm-related-fallback="start"/);
    const portuguese = await readFile(path.join(root, 'fern/translations/pt-PT', relative), 'utf8');
    // French and Portuguese have disjoint lists. Their shared chapters still contain the requested pages.
    assert.match(portuguese, /data-sixmm-related-locales="ar pt-PT" data-sixmm-related-fallback="end"/);
    assert.match(arabic, /data-sixmm-related-locales="fr ar pt-PT"/);
    assert.doesNotMatch(arabic, /data-sixmm-related-fallback/);
    assert.match(run().stdout, /Updated 0/);
    await writeFile(french, generated.replace('fr ar', 'fr ja'));
    assert.match(run('--check').stderr, /Stale related page anchors/);
    assert.match(run().stdout, /Updated 1/);
    assert.equal(await readFile(french, 'utf8'), generated);
    assert.equal(run('--check').status, 0);
  }));

test('shared anchors reject drift and preserve local subsections and legacy aliases on rebuild', () =>
  withFixtureRoot('sixmm-shared-anchor-', async root => {
    await copyFixtureScripts(root, anchorScripts);
    await linkFixtureDependencies(root);
    const relative = 'docs/pages/guide.mdx';
    const source = path.join(root, 'fern', relative);
    const translated = path.join(root, 'fern/translations/zh-CN', relative);
    for (const file of [source, translated]) await mkdir(path.dirname(file), { recursive: true });
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify({
      navigation: [{ path: relative }],
      translations: [{ lang: 'en', default: true }, { lang: 'zh-CN' }],
    }));
    await writeFile(source, '## Setup\n\n## Usage\n');
    const extra = '<span data-sixmm-canonical-anchor="准备" data-sixmm-anchor-target="setup" aria-hidden="true"></span>';
    const alias = '<span id="section-3" data-sixmm-anchor-target="usage" aria-hidden="true"></span>';
    await writeFile(translated, `## 配置\n\n${extra}\n\n### 准备\n\n${alias}\n\n## 用法\n`);
    const run = (...args) => runFixtureNode(root, ['scripts/stabilize-heading-anchors.mjs', ...args]);
    const built = run();
    assert.equal(built.status, 0, built.stderr);
    const valid = await readFile(translated, 'utf8');
    assert.ok(valid.includes(extra) && valid.includes(alias));
    assert.match(valid, /id="usage" data-sixmm-canonical-anchor="usage"/);
    assert.equal(run('--check').status, 0);
    assert.match(run().stdout, /Updated 0/);
    await writeFile(translated, valid.replaceAll('"usage"', '"other"'));
    const failed = run('--check');
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Section mismatch: zh-CN:docs\/pages\/guide\.mdx/);

    // Exercise the remaining marker and alias cases through the same parser
    // and validator without starting a new CLI and YAML loader per mutation.
    const { createHeadingValidator, sections } = await import('./heading-anchors.mjs');
    const validate = createHeadingValidator(sections(await readFile(source, 'utf8')), relative, { check: true });
    const locale = { lang: 'zh-CN' };
    for (const [bad, error] of [
      [valid.split(alias)[0], /Missing shared section/],
      [valid.replace('target="setup"', 'target="missing"'), /Invalid section target/],
      [valid.replace('id="usage" ', ''), /Missing canonical alias/],
      [valid.replace('id="usage" ', 'data-id="usage" '), /Missing canonical alias/],
      [valid.replace('id="usage" ', `title=' id="usage"' `), /Missing canonical alias/],
      [valid.replace('id="usage" ', '').replace('## 用法', '## 用法 id="usage"'), /Missing canonical alias/],
      [valid.replace('target="usage"', 'target="no-such-heading"'), /Invalid legacy alias target/],
      [valid.replace('target="usage"', 'target="setup"'), /Invalid legacy alias target/],
      [valid.replace('id="section-3"', 'id="配置"'), /Duplicate legacy alias/],
      [valid.replace('id="section-3"', 'id="usage"'), /Duplicate legacy alias/],
      [valid.replace(alias, alias + '\n' + alias), /Duplicate legacy alias/],
      [valid.replace('## 用法', '## Setup'), /Duplicate section ID/],
      // The aliased first heading still affects the native ID of its duplicate.
      [valid.replace('## 配置', '## 准备'), /Missing canonical alias/],
    ]) {
      assert.throws(() => validate(sections(bad), locale), error);
    }
  }));
