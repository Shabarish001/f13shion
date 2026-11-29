// Fill the demo cache through the real app path: for each example chip, click it on the main page, wait for the
// design (sketch + spec), pick the factory language in the header and press "Factory pack"; then wait for the new
// /pack tab to be ready. Run once live, commit cache/, and CACHE_ONLY=1 demos open every pack instantly.
//
//   npm run dev                                   # live (not CACHE_ONLY) to fill, CACHE_ONLY=1 to prove
//   npx tsx src/pack/demo.ts pt tr                # languages (default pt tr); --only 3 for one chip (1-based)
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// The chips, read from the Brief bar's source (importing the .tsx would pull in its CSS).
const src = readFileSync(new URL("../brief/BriefBar.tsx", import.meta.url), "utf8");
const EXAMPLES: string[] = JSON.parse(`[${/EXAMPLES = \[([\s\S]*?)\];/.exec(src)![1].trim().replace(/,\s*$/, "")}]`);

type Page = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? "/opt/node-tools/node_modules/playwright");

const BASE = process.env.PACK_URL ?? "http://localhost:5173";
const args = process.argv.slice(2);
const only = args.includes("--only") ? Number(args[args.indexOf("--only") + 1]) : null;
const langs = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--only");

async function design(page: Page, chip: string) {
  await page.goto(`${BASE}/classic`);
  const t0 = Date.now();
  const spec = page.waitForResponse((r: any) => r.url().includes("/api/spec"), { timeout: 180_000 });
  await page.getByRole("group", { name: "Examples" }).getByRole("button", { name: chip, exact: true }).click();
  await spec;
  // The design is in when the header shows its one-line summary and nothing is busy any more.
  await page.waitForFunction((c: string) => {
    const line = document.querySelector(".design-line");
    return line && line.getAttribute("title") === c && !document.querySelector('[aria-busy="true"]');
  }, chip, { timeout: 180_000 });
  await page.waitForTimeout(400);
  const err = await page.$(".error-banner");
  return { ms: Date.now() - t0, error: err ? await err.textContent() : null };
}

async function pack(page: Page, lang: string) {
  await page.getByLabel("Factory language").first().selectOption(lang);
  const [tab] = await Promise.all([page.context().waitForEvent("page", { timeout: 60_000 }), page.getByRole("button", { name: "Factory pack" }).click()]);
  const errors: string[] = [];
  tab.on("console", (m: any) => { if (m.type() === "error") errors.push(m.text()); });
  await tab.waitForLoadState();
  await tab.waitForFunction(() => document.documentElement.dataset.packReady || document.querySelector(".task-error"), null, { timeout: 240_000 });
  const ready = await tab.evaluate(() => document.documentElement.dataset.packReady);
  const failed = await tab.$$eval(".task-error", (els: Element[]) => els.map((e) => e.textContent));
  const tasks = await tab.$$eval(".task", (els: Element[]) => els.map((e) => e.textContent?.replace(/\s+/g, " ").trim()));
  await tab.close();
  return { ready: ready ? Number(ready) : null, failed, errors, tasks };
}

const browser = await chromium.launch();
let ok = 0, total = 0;
for (const [i, chip] of EXAMPLES.entries()) {
  if (only && only !== i + 1) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const d = await design(page, chip);
  console.log(`${i + 1}. ${chip}: design in ${(d.ms / 1000).toFixed(1)} s${d.error ? ` (banner: ${d.error})` : ""}`);
  for (const lang of langs.length ? langs : ["pt", "tr"]) {
    total++;
    const r = await pack(page, lang).catch((e: Error) => ({ ready: null, failed: [e.message.split("\n")[0]], errors: [], tasks: [] as string[] }));
    const pass = r.ready !== null && !r.failed.length && !r.errors.length;
    if (pass) ok++;
    console.log(`   ${pass ? "PASS" : "FAIL"} ${lang}: ready ${r.ready ?? "never"} ms  ·  ${r.tasks.join(" · ")}`);
    for (const f of [...r.failed, ...r.errors]) console.log(`        ${f}`);
  }
  await page.close();
}
await browser.close();
console.log(`\n${ok}/${total} packs passed.`);
process.exit(ok === total ? 0 : 1);
