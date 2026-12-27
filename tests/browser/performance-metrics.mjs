const durations = new Map([
  ['TaskDuration', 'taskMs'], ['ScriptDuration', 'scriptMs'],
  ['RecalcStyleDuration', 'styleMs'], ['LayoutDuration', 'layoutMs'],
]);

// A 200 response can be a fallback page. Permit a canonical trailing slash.
export function checkDocsDestination(expected, actual) {
  function pageKey(value) {
    const url = new URL(value);
    return url.origin + url.pathname.replace(/\/$/, '');
  }
  const from = pageKey(expected);
  const to = pageKey(actual);
  if (from !== to) throw new Error(`Unexpected docs destination: ${from} → ${to}`);
}

export async function frames(page, count) {
  await page.evaluate(async count => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  }, count);
}

export async function readDurations(cdp) {
  const result = {};
  for (const { name, value } of (await cdp.send('Performance.getMetrics')).metrics) {
    const key = durations.get(name);
    if (key) result[key] = value;
  }
  return result;
}

export function elapsedMs(before, after) {
  const result = {};
  for (const [name, key] of durations) {
    const start = before[key], end = after[key];
    // Missing metrics or a renderer reset make this pair incomparable.
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      throw new Error(`Invalid Chromium ${name} sample: ${start} → ${end}`);
    }
    result[key] = (end - start) * 1000;
  }
  return result;
}

// Both probes collect an odd number of samples, three or five per scenario.
export function medianMetrics(rows, format = value => value) {
  const middle = Math.floor(rows.length / 2);
  return Object.fromEntries(Object.keys(rows[0]).map(key => {
    const ordered = rows.map(row => row[key]).sort((a, b) => a - b);
    return [key, format(ordered[middle])];
  }));
}
