import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { copyFile, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readOptionalText } from "./read-optional-text.mjs";

export async function withFixtureRoot(prefix, run) {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  try {
    return await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export function runFixtureNode(root, args, options) {
  return spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", timeout: 10_000, ...options });
}

// Finish all file operations before a failing test can remove the temporary root.
export async function settleFixtureFiles(operations) {
  const results = await Promise.allSettled(operations);
  return results.map(result => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

export function readOptionalFixture(root, file) {
  return readOptionalText(path.join(root, file));
}

// Copy just the scripts under test so import.meta.url resolves inside the fixture.
export async function copyFixtureScripts(root, files) {
  const directory = path.join(root, "scripts");
  await mkdir(directory);
  await settleFixtureFiles(files.map(file =>
    copyFile(new URL(file, import.meta.url), path.join(directory, file))));
}

export function linkDirectory(target, destination) {
  // Windows directory junctions do not require symbolic-link privileges.
  return symlink(target, destination, process.platform === "win32" ? "junction" : "dir");
}

export function linkFixtureDependencies(root) {
  return linkDirectory(
    fileURLToPath(new URL("../node_modules", import.meta.url)),
    path.join(root, "node_modules"),
  );
}
