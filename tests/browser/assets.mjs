import { readFile } from 'node:fs/promises';

const fern = new URL('../../fern/', import.meta.url);
const sources = new Map();

// Share immutable file contents within a test run, including concurrent reads
// of the same script requested as both "file.js" and "./file.js".
export function readAsset(file) {
  const url = new URL(file, fern);
  if (!sources.has(url.href)) sources.set(url.href, readFile(url, 'utf8'));
  return sources.get(url.href);
}
