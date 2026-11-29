// Where the checks get Playwright from. It is not a project dependency: use the one on this machine, either a Node
// package (`npm install --no-save playwright`, or a global one on NODE_PATH) or the driver inside Python's playwright.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const HOW_TO_INSTALL = "npm install --no-save playwright && npx playwright install chromium";

/** Returns what to add to a child's environment so require("playwright") works, or null when there is none. */
export function playwrightEnv(root, scratch) {
  try { createRequire(path.join(root, "package.json")).resolve("playwright"); return {}; } catch { /* not installed here */ }
  for (const python of ["python3", "python"]) {
    try {
      const dir = execFileSync(python, ["-c", "import playwright,os;print(os.path.dirname(playwright.__file__))"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      const entry = path.join(dir, "driver", "package", "index.js");
      if (!existsSync(entry)) continue;
      const shim = path.join(scratch, "node_modules", "playwright");
      mkdirSync(shim, { recursive: true });
      writeFileSync(path.join(shim, "index.js"), `module.exports = require(${JSON.stringify(entry)});\n`);
      return { NODE_PATH: [path.join(scratch, "node_modules"), process.env.NODE_PATH].filter(Boolean).join(path.delimiter) };
    } catch { /* try the next one */ }
  }
  return null;
}

/** The very file require("playwright") ends up in (so a preload can adjust it), with the environment that finds it. */
export function playwrightEntry(root) {
  const env = playwrightEnv(root, path.join(root, "qa-report", ".playwright"));
  if (!env) return null;
  if (!env.NODE_PATH) return { env, file: createRequire(path.join(root, "package.json")).resolve("playwright") };
  const shim = path.join(root, "qa-report", ".playwright", "node_modules", "playwright", "index.js");
  return { env, file: JSON.parse(/require\((".*")\)/.exec(readFileSync(shim, "utf8"))[1]) };
}
