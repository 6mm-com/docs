import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

// Compile once per check. Each run still receives its own browser fixture.
export async function readBrowserScript(file) {
  const source = await readFile(new URL(`../fern/${file}`, import.meta.url), "utf8");
  return new Script(source, { filename: `fern/${file}` });
}

export function inspectLanguageHost(source, location) {
  const script = new Script(source, { filename: "fern/language-modal.js" });
  const window = { location, addEventListener() {}, requestAnimationFrame() {} };
  script.runInNewContext({
    window,
    document: {
      readyState: "loading",
      addEventListener() {},
      documentElement: { dataset: {} },
    },
    MutationObserver: class { observe() {} },
    URL,
  });
  return { script, window };
}
