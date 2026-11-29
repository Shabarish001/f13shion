// npx tsx src/pattern/length.check.ts — "10 cm shorter" is an exact length change on the pattern (src/pattern/length.ts):
// the sentences that are (and aren't) length changes, and the drafted leg / skirt / top hem moves by exactly that much.
import { readFileSync } from "node:fs";
import type { Garment, Measurements, Spec } from "../contract";
import { generatePattern } from "./engine";
import { WOMEN_GRADING } from "./engine/garments";
import { lengthChange } from "./lengthText";

let fails = 0;
const ok = (c: boolean, m: string) => { if (!c) fails++; console.log(`  ${c ? "ok  " : "FAIL"} ${m}`); };
const root = new URL("../../", import.meta.url);
const spec: Spec = JSON.parse(readFileSync(new URL("mocks/spec.json", root), "utf8"));
const men: Omit<Measurements, "size"> = JSON.parse(readFileSync(new URL("mocks/grading.json", root), "utf8")).sizes.M;

console.log("sentences");
const cases: [string, number | null][] = [
  ["make the trousers 10 cm shorter", -10], ["cropped by 10 cm", -10], ["reduce the length by 10 cm", -10],
  ["make the shorts 5 cm longer", 5], ["lengthen the skirt by 8 cm", 8], ["die Hose 10 cm kürzer", -10],
  ["los pantalones 10 cm más cortos", -10], ["el vestido 6 cm más largo", 6],
  ["add 2 cm ease", null], ["sleeves 2 cm longer", null], ["make it wider by 4 cm", null], ["make it shorter", null],
  ["10 cm shorter and longer", null],
];
for (const [t, want] of cases) ok(lengthChange(t) === want, `"${t}" -> ${lengthChange(t)} (want ${want})`);

console.log("pattern");
const height = (p: { outline: number[][] }) => Math.max(...p.outline.map((q) => q[1])) - Math.min(...p.outline.map((q) => q[1]));
const tallest = (g: Garment, adj: string | null, re: RegExp) => {
  const features = { ...(g === "trousers" ? {} : {}), ...(adj ? { lengthadjust: adj } : {}) };
  const m = (["skirt", "dress", "blouse"] as Garment[]).includes(g) ? WOMEN_GRADING.M : men;
  const out = generatePattern({ ...spec, garment: g, features, collar: g === "dress" ? "none" : spec.collar }, m);
  const ps = out.pieces.filter((p) => re.test(p.id));
  return ps.length ? Math.max(...ps.map(height)) : NaN;
};
for (const [g, re] of [["trousers", /leg/], ["shorts", /leg/], ["skirt", /skirt|front|back/], ["dress", /skirt/], ["t-shirt", /front|back/]] as [Garment, RegExp][]) {
  const cut = g === "shorts" ? 5 : 10, base = tallest(g, null, re), shorter = tallest(g, `-${cut} cm`, re), longer = tallest(g, "+5 cm", re);
  ok(Math.abs(base - shorter - cut) < 0.6 && Math.abs(longer - base - 5) < 0.6,
    `${g}: ${base.toFixed(1)} cm -> -${cut} cm gives ${shorter.toFixed(1)}, +5 cm gives ${longer.toFixed(1)}`);
}
console.log(fails ? `${fails} length check(s) failed` : "all length checks passed");
process.exit(fails ? 1 : 0);
