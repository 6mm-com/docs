import { execFileSync } from 'node:child_process';
import { readAsset } from './assets.mjs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { elapsedMs, medianMetrics, readDurations } from './performance-metrics.mjs';

// Local comparison, not a timing assertion for CI. Use --against-head to
// compare two script revisions in one Chromium process with the same CSS.
const root = new URL('../../', import.meta.url);
const sourcePath = 'card-effects.js';
const [current, css] = await Promise.all([readAsset(sourcePath), readAsset('styles.css')]);
const revisions = [['working', current]];
if (process.argv.includes('--against-head')) {
  revisions.unshift(['HEAD', execFileSync('git', ['show', `HEAD:fern/${sourcePath}`], {
    cwd: fileURLToPath(root), encoding: 'utf8',
  })]);
}

const cardCount = 6;
const steps = 60;
const stride = 390;
const lastTarget = 3;
const cards = Array.from({ length: cardCount }, (_, i) =>
  `<a class="fern-card" href="#section-${i}"><h2>Integration ${i}</h2><p>Documentation and examples</p></a>`).join('');
const sections = Array.from({ length: 160 }, (_, i) =>
  `<section id="section-${i}"><h2>Reference ${i}</h2><p>Configuration <code>example</code> and limits.</p>
    <table><tbody>${'<tr><th>Field</th><td><code>value</code></td><td>Details</td></tr>'.repeat(5)}</tbody></table>
    <pre><code>${'const example = "configuration";\n'.repeat(8)}</code></pre></section>`).join('');

const browser = await chromium.launch();
try {
  console.log(`Chromium ${browser.version()}, 1400 × 950; median of 5 samples per scenario`);
  const samples = new Map();
  const work = new Map();
  for (let i = 0; i < 6; i++) {
    for (const [revision, source] of i % 2 ? [...revisions].reverse() : revisions) {
      for (const scenario of ['scroll', 'hover']) {
        const key = `${revision} ${scenario}`;
        const { counts, ...row } = await sample(source, scenario, i === 0);
        if (i === 0) {
          work.set(key, counts);
          continue; // Keep instrumented counts out of the timing samples.
        }
        if (!samples.has(key)) samples.set(key, []);
        samples.get(key).push(row);
      }
    }
  }
  for (const [scenario, rows] of samples) {
    const medians = medianMetrics(rows, value => Number(value.toFixed(2)));
    console.log(scenario, JSON.stringify({ ...medians, ...work.get(scenario) }),
      'task samples (ms):', rows.map(row => row.taskMs.toFixed(2)).join(', '));
  }
} finally {
  await browser.close();
}

async function sample(source, scenario, instrument) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error));
  try {
    await page.setContent(`<main style="width:900px;margin:24px auto"><article>
      <div class="fern-card-group" style="display:grid;grid-template-columns:repeat(3,1fr);gap:20px">${cards}</div>
      ${sections}</article></main>`);
    await page.addStyleTag({ content: css + '\n.fern-card {display:block;padding:22px;min-height:120px}' });
    await page.addScriptTag({ content: source });
    await page.evaluate(async instrument => {
      if (!matchMedia('(hover: hover) and (pointer: fine)').matches) throw new Error('Desktop pointer unavailable');
      if (instrument) {
        const counts = window.cardWork = { rectReads: 0, styleWrites: 0 };
        const rect = Element.prototype.getBoundingClientRect;
        const setProperty = CSSStyleDeclaration.prototype.setProperty;
        Element.prototype.getBoundingClientRect = function () {
          if (this.classList.contains('sixmm-content-card')) counts.rectReads++;
          return rect.call(this);
        };
        CSSStyleDeclaration.prototype.setProperty = function (name, value) {
          if (name.startsWith('--sixmm-card-')) counts.styleWrites++;
          return setProperty.call(this, name, value);
        };
      }
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    }, instrument);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const before = await readDurations(cdp);
    const counts = await page.evaluate(async ({ scenario, steps, stride, lastTarget }) => {
      const cards = Array.from(document.querySelectorAll('.fern-card'));
      // Fixed physical coordinates; these initial reads are not part of the effect.
      const rects = cards.map(card => card.getBoundingClientRect());
      if (window.cardWork) window.cardWork.rectReads = 0;
      for (let i = 0; i < steps; i++) {
        // Deliver input after the frame, as opposed to dispatching 60 moves in
        // one task that collapses into a single render.
        await new Promise(requestAnimationFrame);
        if (scenario === 'scroll') {
          scrollTo(0, i * stride);
        } else {
          const index = i < 30 ? 0 : lastTarget;
          const rect = rects[index];
          const x = rect.left + 30 + (i % 30) * 6;
          const y = rect.top + 40 + (i % 13) * 3;
          cards[index].dispatchEvent(new PointerEvent('pointermove', {
            pointerType: 'mouse', bubbles: true, clientX: x, clientY: y,
          }));
        }
      }
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
      return window.cardWork;
    }, { scenario, steps, stride, lastTarget });
    const after = await readDurations(cdp);
    if (errors.length) throw errors[0];
    // A broken effect or a locked page would otherwise look faster.
    // Check each sample after recording the counters, including both revisions.
    await page.evaluate(({ cardCount, lastTarget, expectedScroll }) => {
      const cards = document.querySelectorAll('.fern-card.sixmm-content-card');
      if (cards.length !== cardCount) throw new Error('Card effects did not initialize');
      if (expectedScroll !== null) {
        if (scrollY !== expectedScroll) throw new Error(`Card scroll reached ${scrollY}px instead of ${expectedScroll}px`);
      } else {
        const target = cards[lastTarget];
        if (target.dataset.sixmmCardHovered !== 'true' || !(Number(target.style.getPropertyValue('--sixmm-card-intensity')) > 0)) {
          throw new Error('Card hover did not activate the final target');
        }
      }
    }, { cardCount, lastTarget, expectedScroll: scenario === 'scroll' ? (steps - 1) * stride : null });
    return { ...elapsedMs(before, after), counts };
  } finally {
    await page.close();
  }
}
