import { readFile } from 'node:fs/promises';
import { fernPath } from '../../scripts/documentation-config.mjs';

const sources = new Map();

// Share immutable file contents within a test run, including concurrent reads
// of the same script requested as both "file.js" and "./file.js".
export function readAsset(file) {
  const filename = fernPath(file);
  if (!sources.has(filename)) sources.set(filename, readFile(filename, 'utf8'));
  return sources.get(filename);
}
