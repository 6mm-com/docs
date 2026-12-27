import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { generatorVersion } from './locale-config.mjs';
import {
  withFixtureRoot, copyFixtureScripts, linkFixtureDependencies, readOptionalFixture, settleFixtureFiles,
} from './test-fixture-paths.mjs';

const fixturePageCount = 3;

function translationRequestFixture(scenario, label, manifestState, extraArgs = [], cachedPageState, sourceBody = 'Example content.\n', exercise) {
  return withFixtureRoot('sixmm-translation-request-', async root => {
    const manifest = path.join(root, 'fern/translations/.translation-manifest.json');
    const manifestContent = manifestState?.content ?? '{';
    await copyFixtureScripts(root, [
      'generate-translations.mjs', 'heading-anchors.mjs', 'locale-config.mjs', 'polish-core-translations.mjs', 'translation-text.mjs',
      'write-generated-file.mjs', 'read-optional-text.mjs', 'documentation-pages.mjs', 'documentation-config.mjs',
    ]);
    await linkFixtureDependencies(root);
    await mkdir(path.join(root, 'fern'));
    await writeFile(path.join(root, 'fern/docs.yml'), JSON.stringify({
      tabs: { home: { 'display-name': label } },
      navigation: [{ tab: 'home', layout: [{ section: label, contents:
        Array.from({ length: fixturePageCount }, (_, i) => ({ page: label, path: `docs/pages/page-${i}.mdx` }))
      }] }]
    }));
    if (manifestState) {
      await mkdir(path.dirname(manifest), { recursive: true });
      if (manifestState === 'directory') await mkdir(manifest);
      else await writeFile(manifest, manifestContent);
    }
    const cachedPages = new Map();
    if (cachedPageState) {
      const pages = {};
      await mkdir(path.join(root, 'fern/docs/pages'), { recursive: true });
      await mkdir(path.join(root, 'fern/translations/ja/docs/pages'), { recursive: true });
      for (let i = 0; i < fixturePageCount; i++) {
        const relative = `docs/pages/page-${i}.mdx`;
        const source = `---\ntitle: Example\nslug: page-${i}\n---\n\n${sourceBody}`;
        const sourcePath = path.join(root, 'fern', relative);
        const lastPage = i === fixturePageCount - 1;
        if (lastPage && cachedPageState === 'source-directory') await mkdir(sourcePath);
        else if (lastPage && cachedPageState === 'source-empty') await writeFile(sourcePath, ' \r\n');
        else if (!(lastPage && cachedPageState === 'source-missing')) await writeFile(sourcePath, source);
        pages[relative] = createHash('sha256').update(`${generatorVersion}\0ja\0ja\0${source}`).digest('hex');
        const destination = path.join(root, 'fern/translations/ja', relative);
        if (i === 0 && cachedPageState === 'missing') continue;
        if (i === 0 && cachedPageState === 'directory') { await mkdir(destination); continue; }
        const edited = `Preserved manually reviewed translation ${i}\n`;
        await writeFile(destination, edited);
        cachedPages.set(destination, edited);
      }
      await writeFile(manifest,
        JSON.stringify({ version: generatorVersion, locales: { ja: { pages } } }));
      if (cachedPageState === 'source-unlisted') {
        const extraPage = path.join(root, 'fern/docs/pages/nested/unlisted.mdx');
        await mkdir(path.dirname(extraPage));
        await writeFile(extraPage, 'Unlisted source page\n');
      }
    }
    const originalManifest = cachedPageState ? await readFile(manifest, 'utf8') : null;
    if (scenario.startsWith('navigation-')) {
      await writeFile(path.join(root, 'fern/translations/ja/docs.yml'), 'Preserved navigation\n');
    }
    const preload = path.join(root, 'mock-provider.cjs');
    await writeFile(preload, `const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const nativeWrite = fsPromises.writeFile;
const nativeRename = fsPromises.rename;
const mode = process.env.SIXMM_TRANSLATION_CASE;
function outputFailure(file, operation) {
  return (mode === 'page-' + operation + '-failure' && String(file).endsWith('page-0.mdx')) ||
    (mode === 'navigation-' + operation + '-failure' && String(file).endsWith('docs.yml'));
}
fsPromises.writeFile = async (file, content, ...args) => {
  if (outputFailure(file, 'write')) {
    await nativeWrite(file, content.slice(0, 10), ...args);
    throw Object.assign(new Error('Simulated partial output write'), { code: 'EIO' });
  }
  if (process.env.SIXMM_TRANSLATION_CASE === 'manifest-write-failure' && String(file).includes('.translation-manifest')) {
    await nativeWrite(file, content.slice(0, 10), ...args);
    throw Object.assign(new Error('Simulated partial manifest write'), { code: 'EIO' });
  }
  return nativeWrite(file, content, ...args);
};
fsPromises.rename = async (source, destination) => {
  if (outputFailure(destination, 'rename')) {
    throw Object.assign(new Error('Simulated output rename failure'), { code: 'EACCES' });
  }
  if (process.env.SIXMM_TRANSLATION_CASE === 'manifest-rename-failure' && String(destination).endsWith('.translation-manifest.json')) {
    throw Object.assign(new Error('Simulated manifest rename failure'), { code: 'EACCES' });
  }
  return nativeRename(source, destination);
};
require('node:module').syncBuiltinESMExports();
let calls = 0, authCalls = 0;
Date.now = () => 1000000 + calls * 1000;
globalThis.setTimeout = fn => { queueMicrotask(fn); return 0; };
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.hostname === 'edge.microsoft.com') {
    fs.appendFileSync('auth-requests.jsonl', 'auth\\n');
    authCalls++;
    if (mode === 'edge-auth-forbidden') return { ok: false, status: 403 };
    if (mode === 'edge-refresh-transient' && authCalls === 2) return { ok: false, status: 503 };
    return { ok: true, text: async () => 'fixture-token' };
  }
  const edge = url.hostname === 'api-edge.cognitive.microsofttranslator.com';
  if (!edge && url.hostname !== 'clients5.google.com') throw new Error('Unexpected network request');
  const texts = edge ? JSON.parse(options.body).map(item => item.Text) : url.searchParams.getAll('q');
  fs.appendFileSync('requests.jsonl', JSON.stringify(texts) + '\\n');
  if (++calls > 20) {
    const error = new Error('Fixture request budget exhausted');
    error.status = 400;
    throw error;
  }
  const http = mode.match(/^edge-http-(\\d+)(-once)?$/);
  if (http && (!http[2] || calls === 1)) return { ok: false, status: Number(http[1]) };
  if (mode === 'edge-refresh-transient' && calls === 1) return { ok: false, status: 401 };
  if (mode === 'multi-missing') {
    const requestNumber = calls;
    fs.appendFileSync('request-events.jsonl', JSON.stringify(['start', requestNumber]) + '\\n');
    return { ok: true, json: async () => {
      await new Promise(resolve => setImmediate(resolve));
      fs.appendFileSync('request-events.jsonl', JSON.stringify(['finish', requestNumber]) + '\\n');
      return texts.map(text => requestNumber === 2 ? text.replace(/\\[\\[\\[ph\\d+\\]\\]\\]/g, '') : text);
    } };
  }
  return { ok: true, json: async () => texts.map(text => {
    const mode = process.env.SIXMM_TRANSLATION_CASE;
    if (edge) {
      if (mode === 'edge-missing-text' || (mode === 'edge-transient' && calls === 1)) return { translations: [{}] };
      if (mode === 'edge-null-item') return null;
      if (mode === 'edge-number-text') return { translations: [{ text: 123 }] };
      if (mode === 'edge-only-placeholders') text = text.replace('Review the ', '');
      if (mode === 'edge-empty-text') return { translations: [{ text: '   ' }] };
      if (mode === 'edge-missing-placeholder') text = text.replace(/<span[^>]*>ph\\d+<\\/span>/g, '');
      if (mode === 'edge-extra-placeholder') text += ' <span class="notranslate">ph999999</span>';
      return { translations: [{ text }] };
    }
    if (mode === 'only-placeholders') text = text.replace('Review the ', '').replace(' or ', '/');
    if (mode === 'empty-text') return '   ';
    if (mode === 'poison' || (mode === 'transient' && calls === 1)) return text + ' [[[ph999999]]]';
    if (mode === 'missing' && calls === 1) return text.replace(/\\[\\[\\[ph\\d+\\]\\]\\]/g, '');
    return text;
  }) };
};
`);
    const runGenerator = args => new Promise((resolve, reject) => {
      execFile(process.execPath, ['--require', preload, 'scripts/generate-translations.mjs', ...args], {
        cwd: root, encoding: 'utf8', timeout: 10000,
        env: { ...process.env, DOCS_TRANSLATION_PROVIDER: scenario.startsWith('edge-') ? 'edge' : 'google', SIXMM_TRANSLATION_CASE: scenario }
      }, (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') {
          reject(error);
          return;
        }
        resolve({ status: error?.code ?? 0, stdout, stderr });
      });
    });
    const localeArgs = extraArgs.some(argument => argument.startsWith('--locales=')) ? [] : ['--locales=ja'];
    const result = await runGenerator([...(cachedPageState ? [] : ['--labels-only']), ...localeArgs, ...extraArgs]);
    const [log, events, auth, output] = await settleFixtureFiles([
      'requests.jsonl', 'request-events.jsonl', 'auth-requests.jsonl', 'fern/translations/ja/docs.yml',
    ].map(file => readOptionalFixture(root, file)));
    const trimmedLog = log?.trim();
    const requests = trimmedLog ? trimmedLog.split('\n') : [];
    const requestEvents = events?.split('\n').filter(Boolean).map(JSON.parse) ?? [];
    const authRequests = auth?.split('\n').filter(Boolean).length ?? 0;
    if (manifestState && manifestState !== 'directory') {
      assert.equal(await readFile(manifest, 'utf8'), manifestContent);
    }
    for (const [file, content] of cachedPages) {
      assert.equal(await readFile(file, 'utf8'), content, 'Existing translations must remain untouched');
    }
    const recoveredPage = cachedPageState === 'missing'
      ? await readOptionalFixture(root, 'fern/translations/ja/docs/pages/page-0.mdx') : null;
    const preservedManifest = cachedPageState
      ? (await readFile(manifest, 'utf8')) === originalManifest : null;
    const temporaryWrites = cachedPageState
      ? (await Promise.all(['', 'ja', 'ja/docs/pages'].map(directory => readdir(path.join(root, 'fern/translations', directory)))))
        .flat().filter(name => name.startsWith('.translation-manifest-') || name.startsWith('.translation-write-')) : [];
    if (exercise) await exercise({ root, runGenerator, result, requests });
    return { ...result, requests, requestEvents, authRequests, output, recoveredPage, preservedManifest, temporaryWrites };
  });
}

// Each case owns a temporary workspace and a simulated provider.
describe("translation generation", { concurrency: Math.min(4, availableParallelism()) }, () => {
  for (const state of ['source-missing', 'source-directory', 'missing', 'directory']) {
    test(`manifest refresh preserves the cache when input is ${state}`, async () => {
      const result = await translationRequestFixture('normal', 'Example', undefined, ['--refresh-manifest'], state);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, state.includes('directory') ? /EISDIR/ : /ENOENT/);
      assert.equal(result.requests.length, 0);
      assert.equal(result.output, null);
      assert.equal(result.preservedManifest, true);
      assert.deepEqual(result.temporaryWrites, []);
    });
  }

  test('manual article refresh records all selected locales together', async () => {
    const args = ['--refresh-manifest', '--locales=ja,fr'];
    const failed = await translationRequestFixture('normal', 'Example', undefined, args, 'present', undefined,
      async ({ root, runGenerator }) => {
        const base = path.join(root, 'fern/translations');
        const french = path.join(base, 'fr');
        await assert.rejects(readdir(french), { code: 'ENOENT' });
        const pages = path.join(french, 'docs/pages');
        await mkdir(pages, { recursive: true });
        for (let i = 0; i < fixturePageCount; i++) {
          await writeFile(path.join(pages, `page-${i}.mdx`), 'Reviewed translation');
        }
        const retry = await runGenerator(args);
        assert.equal(retry.status, 0, retry.stderr);
        const saved = JSON.parse(await readFile(path.join(base, '.translation-manifest.json'), 'utf8'));
        for (const locale of ['ja', 'fr']) {
          assert.ok(saved.locales[locale].manifestRefreshedAt);
          assert.equal(Object.keys(saved.locales[locale].pages).length, fixturePageCount);
        }
      });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /ENOENT/);
    assert.doesNotMatch(failed.stdout, /manifest refreshed/);
    assert.equal(failed.preservedManifest, true);
    assert.equal(failed.requests.length, 0);
  });

  test('placeholder-only output cannot replace a sentence around a protected term', async () => {
    const google = await translationRequestFixture('only-placeholders', 'Review the FAQ');
    assert.equal(google.status, 0, google.stderr);
    assert.ok(google.output.includes('display-name: "Review the FAQ"'));
    assert.deepEqual(JSON.parse(google.requests.at(-1)), ['Review the']);
    const connector = await translationRequestFixture('only-placeholders', 'API or SDK');
    assert.equal(connector.status, 0, connector.stderr);
    assert.ok(connector.output.includes('display-name: "API/SDK"'));
    const edge = await translationRequestFixture('edge-only-placeholders', 'Review the FAQ');
    assert.equal(edge.status, 1);
    assert.match(edge.stderr, /dropped prose/);
    assert.equal(edge.output, null);
  });

  test('multiple placeholder repairs finish in order without overlapping provider requests', async () => {
    const body = 'First SDK  and API  again\nSecond API\n';
    const result = await translationRequestFixture('multi-missing', 'Example', undefined, [], 'missing', body);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.requests.length, 4);
    assert.deepEqual(result.requests.slice(2).map(JSON.parse), [['First', 'and', 'again'], ['Second']]);
    assert.ok(result.recoveredPage?.endsWith(body));
    assert.deepEqual(result.requestEvents, [1, 2, 3, 4].flatMap(id => [['start', id], ['finish', id]]));
  });

  for (const [scenario, requests, authRequests] of [
    ['edge-http-400', 1, 1], ['edge-http-403', 1, 1], ['edge-http-404', 1, 1],
    ['edge-http-408', 8, 1], ['edge-http-429', 20, 1], ['edge-http-503', 8, 1], ['edge-http-401', 8, 8],
    ['edge-auth-forbidden', 0, 1],
  ]) {
    test(`${scenario} stops at the appropriate retry limit without writing`, async () => {
      const result = await translationRequestFixture(scenario, 'Example');
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.requests.length, requests);
      assert.equal(result.authRequests, authRequests);
      assert.equal(result.output, null);
      assert.match(result.stderr, /returned HTTP/);
    });
  }
  for (const [scenario, authRequests] of [['edge-http-401-once', 2], ['edge-refresh-transient', 3]]) {
    test(`${scenario} recovers through the bounded token refresh flow`, async () => {
      const result = await translationRequestFixture(scenario, 'SDK Example');
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.requests.length, 2);
      assert.equal(result.authRequests, authRequests);
      assert.ok(result.output?.includes('display-name: "SDK Example"'));
    });
  }

  for (const scenario of ['edge-missing-text', 'edge-null-item', 'edge-number-text', 'edge-empty-text', 'edge-missing-placeholder', 'edge-extra-placeholder', 'empty-text']) {
    test(`${scenario} exhausts retries without writing incomplete translations`, async () => {
      const result = await translationRequestFixture(scenario, 'SDK Example');
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.requests.length, scenario.startsWith('edge-') ? 8 : 4);
      assert.equal(result.output, null);
      assert.match(result.stderr, /Translation response|Translation service.*placeholder/);
    });
  }
  for (const scenario of ['edge-valid', 'edge-transient']) {
    test(`${scenario} restores protected terms and preserves navigation labels`, async () => {
      const result = await translationRequestFixture(scenario, 'SDK Example');
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.requests.length, scenario === 'edge-transient' ? 2 : 1);
      assert.ok(result.output?.includes('display-name: "SDK Example"'));
      assert.doesNotMatch(result.output, /notranslate|\[\[\[ph/);
    });
  }

  test('generation preserves literal dollar sequences in protected code and translated attributes', async () => {
    const body = [
      "Literal `$$` and `$&` and `$'`.",
      '<Card title="Cost $$ and $&" href="/sdk/overview">Use $$ literally.</Card>',
      '[Guide $$ and $&](/sdk/overview)',
      '<b data-value="$`">API</b>',
      'Visit https://example.com/$$',
    ].join('\n') + '\n';
    const result = await translationRequestFixture('normal', 'Example', undefined, [], 'missing', body);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.recoveredPage?.endsWith(body.replaceAll('/sdk/overview', '/ja/sdk/overview')), result.recoveredPage);
    assert.doesNotMatch(result.recoveredPage, /\[\[\[(?:ph|attr)\d+\]\]\]/);
  });

  test('regeneration carries old localized bookmarks to the matching shared heading', async () => {
    const marker = '<span data-sixmm-canonical-anchor="setup" aria-hidden="true"></span>';
    const alias = '<span id="古い見出し" data-sixmm-anchor-target="setup" aria-hidden="true"></span>';
    const body = marker + '\n\n## Setup\n';
    await translationRequestFixture('normal', 'Example', undefined, [], 'present', body,
      async ({ root, runGenerator }) => {
        const source = path.join(root, 'fern/docs/pages/page-0.mdx');
        const file = path.join(root, 'fern/translations/ja/docs/pages/page-0.mdx');
        const seed = await readFile(source, 'utf8');
        await writeFile(file, alias + '\n\n' + marker + '\n\n## 設定\n');
        for (const text of ['First update', 'Second update']) {
          await writeFile(source, seed + '\n' + text + '\n');
          const result = await runGenerator(['--locales=ja']);
          assert.equal(result.status, 0, result.stderr);
          const updated = await readFile(file, 'utf8');
          assert.equal(updated.split(alias).length, 2);
          assert.ok(updated.includes(alias + '\n\n' + marker));
        }
        const previous = await readFile(file, 'utf8');
        await writeFile(source, seed.replace('anchor="setup"', 'anchor="removed"'));
        const result = await runGenerator(['--locales=ja']);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /Invalid legacy alias target.*setup/);
        assert.equal(await readFile(file, 'utf8'), previous);
      });
  });

  test('localizes only unprefixed page links and keeps fragments, queries and static paths', async () => {
    const body = [
      '<Card href="/sdk?a=1#use" src="/assets/test.png">Example</Card>',
      "[Read](/guide#intro) [Other](/zh-CN/guide) [Same](/ja) [Root](/)",
      '<img src="/docs/image.png" /> <a href="/_next/data">Example</a>',
      "[External](//example.org/api) [French](/fr/guide) [Similar](/france)",
      'Visit https://docs.6mm.com/guide?name=1#part',
    ].join('\n') + '\n';
    const result = await translationRequestFixture('normal', 'Example', undefined, [], 'missing', body);
    assert.equal(result.status, 0, result.stderr);
    const expected = body.replace('/sdk?', '/ja/sdk?').replace('(/guide#', '(/ja/guide#')
      .replace('(/)', '(/ja/)').replace('(/france)', '(/ja/france)').replace('.com/guide?', '.com/ja/guide?');
    assert.ok(result.recoveredPage?.endsWith(expected), result.recoveredPage);
  });

  for (const [state, error] of [
    ['source-missing', /ENOENT/],
    ['source-directory', /EISDIR/],
    ['source-empty', /Empty translation source: docs\/pages\/page-2\.mdx/],
  ]) {
    test(`${state} stops full generation before translation requests or writes`, async () => {
      const result = await translationRequestFixture('normal', 'Example', undefined, [], state);
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.requests.length, 0);
      assert.equal(result.output, null);
      assert.equal(result.preservedManifest, true);
      assert.match(result.stderr, error);
    });
  }
  test('labels-only generation does not require article sources', async () => {
    const result = await translationRequestFixture('normal', 'Example', undefined, ['--labels-only'], 'source-missing');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.requests.length, 1);
    assert.ok(result.output?.includes('display-name: "Example"'));
    assert.equal(result.preservedManifest, true);
  });

  test('unlisted English pages stop generation and manifest refresh before requests or writes', async () => {
    for (const args of [[], ['--refresh-manifest']]) {
      const result = await translationRequestFixture('normal', 'Example', undefined, args, 'source-unlisted');
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /English documentation pages missing from navigation/);
      assert.match(result.stderr, /docs\/pages\/nested\/unlisted\.mdx/);
      assert.equal(result.requests.length, 0);
      assert.equal(result.output, null);
      assert.equal(result.preservedManifest, true);
    }
  });

  for (const target of ['page', 'navigation']) {
    for (const operation of ['write', 'rename']) {
      test(`${target}-${operation}-failure preserves existing output and cache`, async () => {
        const result = await translationRequestFixture(`${target}-${operation}-failure`, 'Example', undefined, ['--force'], 'present');
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Simulated (partial output write|output rename failure)/);
        assert.equal(result.requests.length, target === 'page' ? 2 : 1);
        assert.equal(result.preservedManifest, true);
        assert.deepEqual(result.temporaryWrites, []);
        if (target === 'navigation') assert.equal(result.output, 'Preserved navigation\n');
      });
    }
  }

  for (const scenario of ['manifest-write-failure', 'manifest-rename-failure']) {
    for (const args of [[], ['--refresh-manifest']]) {
      test(`${scenario} preserves the previous manifest during ${args.length ? 'refresh' : 'generation'}`, async () => {
        const result = await translationRequestFixture(scenario, 'Example', undefined, args, 'present');
        assert.equal(result.status, 1, result.stderr);
        assert.match(result.stderr, /Simulated (partial manifest write|manifest rename failure)/);
        assert.equal(result.preservedManifest, true, 'A failed save must not damage the previous manifest');
        assert.deepEqual(result.temporaryWrites, [], 'Temporary files must be cleaned up after failure');
      });
    }
  }

  for (const state of ['present', 'missing', 'directory']) {
    test(`cached translation output ${state}: preserve existing files and recover only missing pages`, async () => {
      const result = await translationRequestFixture('normal', 'Example', undefined, [], state);
      assert.equal(result.status, state === 'directory' ? 1 : 0, result.stderr);
      assert.equal(result.requests.length, state === 'missing' ? 2 : 1);
      if (state === 'missing') {
        assert.ok(result.recoveredPage?.includes('canonical-url: https://docs.6mm.com/ja/page-0'));
        assert.ok(result.stdout.includes(`1 generated, ${fixturePageCount - 1} unchanged`));
      } else if (state === 'present') {
        assert.ok(result.stdout.includes(`0 generated, ${fixturePageCount} unchanged`));
      } else {
        assert.match(result.stderr, /Translation output is not a file/);
      }
    });
  }

  test('empty translations cannot advance the manifest or count as a cache hit', async () => {
    await translationRequestFixture('normal', 'Example', undefined, [], 'present', undefined,
      async ({ root, runGenerator, result }) => {
        assert.equal(result.status, 0, result.stderr);
        const base = path.join(root, 'fern/translations');
        const manifest = path.join(base, '.translation-manifest.json');
        const overlay = path.join(base, 'ja/docs.yml');
        const page = path.join(base, 'ja/docs/pages/page-0.mdx');
        const before = await readFile(manifest, 'utf8');
        await writeFile(page, '');
        const refresh = await runGenerator(['--locales=ja', '--refresh-manifest']);
        assert.equal(refresh.status, 1);
        assert.match(refresh.stderr, /empty translation.*page-0\.mdx/i);
        assert.equal(await readFile(manifest, 'utf8'), before);

        await writeFile(overlay, '');
        const repair = await runGenerator(['--locales=ja']);
        assert.equal(repair.status, 0, repair.stderr);
        assert.ok(repair.stdout.includes(`1 generated, ${fixturePageCount - 1} unchanged`));
        assert.match(await readFile(page, 'utf8'), /canonical-url: .*page-0/);
        assert.match(await readFile(overlay, 'utf8'), /display-name: "Example"/);
      });
  });

  test('a later cache error preserves earlier repairs and stops subsequent ones', async () => {
    await translationRequestFixture('normal', 'Example', undefined, [], 'present', undefined,
      async ({ root, runGenerator, result }) => {
        assert.equal(result.status, 0, result.stderr);
        const page = i => path.join(root, 'fern/translations/ja/docs/pages', `page-${i}.mdx`);
        for (const i of [0, 1, 2]) await rm(page(i));
        await mkdir(page(1));
        const next = await runGenerator(['--locales=ja']);
        assert.equal(next.status, 1);
        assert.match(next.stderr, /Translation output is not a file: .*page-1\.mdx/);
        assert.match(await readFile(page(0), 'utf8'), /canonical-url: .*page-0/);
        await assert.rejects(readFile(page(2)), { code: 'ENOENT' });
      });
  });

  test('incremental generation preserves reviewed navigation and only requests changed or missing output', async () => {
    await translationRequestFixture('normal', 'Example', undefined, [], 'present', undefined,
      async ({ root, runGenerator, result, requests }) => {
        assert.equal(result.status, 0, result.stderr);
        assert.equal(requests.length, 1, 'Legacy manifests generate navigation once to populate the cache');
        const manifestPath = path.join(root, 'fern/translations/.translation-manifest.json');
        const sourceConfig = path.join(root, 'fern/docs.yml');
        const overlayPath = path.join(root, 'fern/translations/ja/docs.yml');
        const requestLog = path.join(root, 'requests.jsonl');
        const originalManifest = await readFile(manifestPath, 'utf8');
        const originalOverlay = await readFile(overlayPath, 'utf8');
        const reviewedOverlay = originalOverlay.replace('display-name: "Example"', 'display-name: "Reviewed navigation"');
        assert.notEqual(reviewedOverlay, originalOverlay);
        await writeFile(overlayPath, reviewedOverlay);
        const config = JSON.parse(await readFile(sourceConfig, 'utf8'));
        config.title = 'Unrelated site title';
        await writeFile(sourceConfig, JSON.stringify(config));

        async function run(expectedRequests, args = []) {
          const next = await runGenerator(['--locales=ja', ...args]);
          assert.equal(next.status, 0, next.stderr);
          const calls = (await readFile(requestLog, 'utf8')).trim().split('\n').map(JSON.parse);
          assert.equal(calls.length, expectedRequests);
          return calls.at(-1);
        }

        const page = path.join(root, 'fern/docs/pages/page-0.mdx');
        const article = (await readFile(page, 'utf8')).replaceAll('\n', '\r\n');
        await writeFile(page, article);
        await run(1);
        assert.equal(await readFile(overlayPath, 'utf8'), reviewedOverlay);
        assert.equal(await readFile(manifestPath, 'utf8'), originalManifest);

        // Only the actual edit below should invalidate the reviewed page.
        await writeFile(page, article.replace('Example content.', 'Updated page content.'));
        assert.ok((await run(2)).includes('Updated page content.'));
        assert.equal(await readFile(overlayPath, 'utf8'), reviewedOverlay);

        config.tabs.home['display-name'] = 'Updated navigation';
        await writeFile(sourceConfig, JSON.stringify(config));
        assert.ok((await run(3)).includes('Updated navigation'));
        const updatedOverlay = await readFile(overlayPath, 'utf8');
        assert.match(updatedOverlay, /display-name: "Updated navigation"/);

        await rm(overlayPath);
        await run(4);
        assert.equal(await readFile(overlayPath, 'utf8'), updatedOverlay);
        const updatedManifest = await readFile(manifestPath, 'utf8');
        await run(5, ['--labels-only']);
        assert.equal(await readFile(manifestPath, 'utf8'), updatedManifest);

        const entries = config.navigation[0].layout[0].contents;
        const retired = entries.pop().path;
        await rm(path.join(root, 'fern', retired));
        await writeFile(sourceConfig, JSON.stringify(config));
        await run(6);
        let manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        assert.equal(manifest.locales.ja.pages[retired], undefined);
        assert.ok((await readFile(path.join(root, 'fern/translations/ja', retired), 'utf8')).includes('Preserved manually reviewed translation'));

        const added = 'docs/pages/new.mdx';
        entries.push({ page: 'New document', path: added });
        await writeFile(sourceConfig, JSON.stringify(config));
        await writeFile(path.join(root, 'fern', added), article.replace('slug: page-0', 'slug: new'));
        await run(8);
        manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        assert.equal(Object.keys(manifest.locales.ja.pages).length, fixturePageCount);
        assert.equal(typeof manifest.locales.ja.pages[added], 'string');
        assert.match(await readFile(path.join(root, 'fern/translations/ja', added), 'utf8'), /canonical-url: https:\/\/docs\.6mm\.com\/ja\/new/);
      });
  });

  for (const args of [['--locales='], ['--locales=,,'], ['--locales=ja', '--locales=fr']]) {
    test(`invalid locale selection ${args.join(' ')} stops without requests or writes`, async () => {
      const result = await translationRequestFixture('normal', 'Example', undefined, args);
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.requests.length, 0);
      assert.equal(result.output, null);
      assert.match(result.stderr, /At least one locale|Specify --locales once/);
    });
  }
  for (const args of [['--locales=ja', '--locales=ja'], ['--locales=ja,ja,']]) {
    test(`equivalent locale selection ${args.join(' ')} still generates only once`, async () => {
      const result = await translationRequestFixture('normal', 'Example', undefined, args);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.requests.length, 1);
      assert.ok(result.output?.includes('display-name: "Example"'));
    });
  }

  for (const argument of ['--locale=fr', '--froce', '--labels_only', '--refresh-manifset', 'fr']) {
    test(`unrecognized translation argument ${argument} stops before requests or writes`, async () => {
      const result = await translationRequestFixture('normal', 'Example', undefined, [argument]);
      assert.equal(result.requests.length, 0, 'Invalid arguments must not invoke the provider');
      assert.equal(result.output, null, 'Invalid arguments must not overwrite navigation');
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /Unknown argument/);
      assert.ok(result.stderr.includes(argument));
    });
  }

  for (const manifestState of ['malformed', 'directory']) {
    test(`unreadable translation manifest (${manifestState}) stops before requesting or writing labels`, async () => {
      const result = await translationRequestFixture('normal', 'Example', manifestState);
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.requests.length, 0);
      assert.equal(result.output, null);
      assert.match(result.stderr, manifestState === 'directory' ? /EISDIR/ : /SyntaxError/);
    });
  }

  for (const [name, manifest] of [
    ['root array', []],
    ['null root', null],
    ['locale map array', { locales: [] }],
    ['locale record array', { locales: { ja: [] } }],
    ['page map array', { locales: { ja: { pages: [] } } }],
    ['missing page map', { locales: { ja: {} } }],
    ['non-string page hash', { locales: { ja: { pages: { 'docs/pages/page-0.mdx': null } } } }],
  ]) {
    test(`invalid manifest shape (${name}) stops before any translation request`, async () => {
      const result = await translationRequestFixture('normal', 'Example', { content: JSON.stringify(manifest) });
      assert.equal(result.status, 1, result.stderr);
      assert.equal(result.requests.length, 0);
      assert.equal(result.output, null);
      assert.match(result.stderr, /Invalid translation manifest/);
    });
  }

  for (const manifest of [{}, { version: 3, locales: { ja: { pages: { 'docs/pages/page-0.mdx': 'older-source-hash' } } } }]) {
    test(`valid empty or earlier-version manifest remains usable: ${JSON.stringify(manifest)}`, async () => {
      const result = await translationRequestFixture('normal', 'Example', { content: JSON.stringify(manifest) });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.requests.length, 1);
      assert.ok(result.output?.includes('display-name: "Example"'));
    });
  }

  for (const [scenario, label, requests] of [
    ['poison', 'Example', 4],
    ['poison', 'Example SDK', 20],
    ['transient', 'Example', 2],
    ['missing', 'Example SDK', 2],
    ['normal', 'Example SDK', 1],
  ]) {
    test(`translation provider ${scenario} (${label}): bounded requests and preserved labels`, async () => {
      const result = await translationRequestFixture(scenario, label);
      assert.equal(result.requests.length, requests);
      assert.equal(result.status, scenario === 'poison' ? 1 : 0, result.stderr);
      if (scenario === 'poison') {
        assert.equal(result.output, null, 'Rejected responses must not write navigation labels');
        assert.match(result.stderr, /Translation service introduced an unexpected placeholder/);
      } else {
        assert.ok(result.output?.includes(`display-name: ${JSON.stringify(label)}`));
      }
    });
  }
});

test('navigation overlay labels must match the source structure at every level', async () => {
  const { navigationOverlayError } = await import('./documentation-pages.mjs');
  const base = {
    tabs: { home: { 'display-name': 'Home' } },
    navigation: [{ tab: 'home', layout: [{ section: 'Start', contents: [{ page: 'Guide', path: 'guide.mdx' }] }] }],
  };
  const overlay = structuredClone(base);
  const section = overlay.navigation[0].layout[0];
  section.contents[0] = { page: '手引き' };
  assert.equal(navigationOverlayError(base, overlay), undefined);
  for (const entry of [null, {}, { page: 1 }, { page: '  ' }]) {
    section.contents[0] = entry;
    assert.match(navigationOverlayError(base, overlay), /guide\.mdx/);
  }
  section.contents = [];
  assert.match(navigationOverlayError(base, overlay), /Start/);
  overlay.navigation[0].tab = 'unknown';
  assert.match(navigationOverlayError(base, overlay), /tab/);
});

test('manual navigation refresh validates labels without translating or accepting stale articles', async () => {
  await translationRequestFixture('normal', 'Example', undefined, ['--labels-only'], 'valid', undefined,
    async ({ root, runGenerator }) => {
      const file = path.join(root, 'fern/translations/.translation-manifest.json');
      const yml = path.join(root, 'fern/translations/ja/docs.yml');
      const before = await readFile(file, 'utf8');
      const reviewed = (await readFile(yml, 'utf8')).replaceAll('Example', '案内');
      const run = () => runGenerator(['--locales=ja', '--refresh-navigation']);
      await writeFile(yml, reviewed.replace('page: "案内"', 'page: ""'));
      const invalid = await run();
      assert.equal(invalid.status, 1);
      assert.match(invalid.stderr, /Incomplete navigation/);
      assert.equal(await readFile(file, 'utf8'), before);
      await writeFile(yml, reviewed);
      const result = await run();
      assert.equal(result.status, 0, result.stderr);
      const after = JSON.parse(await readFile(file, 'utf8'));
      assert.deepEqual(after.locales.ja.pages, JSON.parse(before).locales.ja.pages);
      const { tabs, navigation } = JSON.parse(await readFile(path.join(root, 'fern/docs.yml'), 'utf8'));
      const input = [generatorVersion, 'ja', 'en', 'ja', JSON.stringify([tabs, navigation])].join('\0');
      assert.equal(after.locales.ja.navigationHash, createHash('sha256').update(input).digest('hex'));
      const next = await runGenerator(['--locales=ja']);
      assert.equal(next.status, 0, next.stderr);
      assert.equal(await readFile(yml, 'utf8'), reviewed);
      const requests = await readFile(path.join(root, 'requests.jsonl'), 'utf8');
      assert.equal(requests.trim().split('\n').length, 1, 'Only the initial fixture setup needs translation');
    });
});
