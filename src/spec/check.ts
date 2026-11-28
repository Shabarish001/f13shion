// Done-when check for the Spec stage. Calls OpenAI directly (server code, no Express needed).
//   npx tsx --env-file=.env src/spec/check.ts [model ...]
// Prints pass/fail per case and the time per answer.
import { generateSpecServer, parseModelAnswer } from "../../server/routes/spec.ts";
import type { Sketch, Spec } from "../contract";

const ALL: Sketch["parts"] = { body: ["c1"], collar: ["c2"], sleeve: ["c3"], cuff: ["c4"], placket: ["c5"] };
const withPocket = { ...ALL, pocket: ["c6"] };
const shortSleeve: Sketch["parts"] = { body: ["c1"], collar: ["c2"], sleeve: ["c3"], placket: ["c5"] };

const CASES: { name: string; brief: string; parts: Sketch["parts"]; expect: (s: Spec) => string[] }[] = [
  {
    name: "oxford chip", brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: withPocket,
    expect: (s) => [
      s.collar === "button-down" || "collar " + s.collar, s.pocket === "chest" || "pocket " + s.pocket,
      s.fabric.includes("oxford") || "fabric " + s.fabric, isBlue(s.colors.body) || "body colour " + s.colors.body,
    ].filter((x): x is string => x !== true),
  },
  {
    name: "linen chip", brief: "White linen shirt, mandarin collar, short sleeves", parts: shortSleeve,
    expect: (s) => [
      s.collar === "mandarin" || "collar " + s.collar, s.sleeve === "short" || "sleeve " + s.sleeve,
      s.cuff === "none" || "cuff " + s.cuff, s.fabric.includes("linen") || "fabric " + s.fabric,
    ].filter((x): x is string => x !== true),
  },
  {
    name: "striped chip", brief: "Striped poplin shirt, spread collar, French cuffs", parts: ALL,
    expect: (s) => [
      s.collar === "spread" || "collar " + s.collar, s.cuff === "french" || "cuff " + s.cuff,
      s.prints.body?.type === "stripes" || "body print " + JSON.stringify(s.prints.body),
    ].filter((x): x is string => x !== true),
  },
  {
    name: "pocket asked, not in parts", brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: ALL,
    expect: (s) => [s.pocket === "none" || "pocket " + s.pocket].filter((x): x is string => x !== true),
  },
  {
    name: "defaults", brief: "A shirt", parts: ALL,
    expect: (s) => [
      s.fit === "regular" || "fit " + s.fit, s.cuff === "barrel-2" || "cuff " + s.cuff, s.sleeve === "long" || "sleeve " + s.sleeve,
      s.fabric === "oxford" || "fabric " + s.fabric, s.colors.body === "#f5f5f2" || "colour " + s.colors.body,
    ].filter((x): x is string => x !== true),
  },
];

function isBlue(hex?: string) {
  if (!hex) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return b > r && b >= g;
}

// Invalid model output must throw (so the route retries, then falls back) and never become a Spec.
const good = { collar: "spread", pocket: "none", cuff: "french", sleeve: "long", fit: "regular", fabric: "poplin",
  colors: { body: "#ffffff", collar: null, sleeve: null, cuff: null, pocket: null, placket: null },
  prints: { body: null, collar: null, sleeve: null, cuff: null, pocket: null, placket: null } };
const BAD: [string, string][] = [
  ["not JSON", "Sure! Here is your spec: {collar: spread"],
  ["collar outside the enum", JSON.stringify({ ...good, collar: "wing" })],
  ["missing field", JSON.stringify({ ...good, fit: undefined })],
  ["bad print colour", JSON.stringify({ ...good, prints: { ...good.prints, body: { type: "stripes", colors: ["blue"], widthCm: 1 } } })],
  ["negative print width", JSON.stringify({ ...good, prints: { ...good.prints, body: { type: "dots", colors: ["#000000"], widthCm: -2 } } })],
];
let badOk = 0;
for (const [name, content] of BAD) {
  try { parseModelAnswer("x", content, ALL); console.log(`FAIL  invalid output accepted: ${name}`); }
  catch { badOk++; console.log(`pass  invalid output rejected: ${name}`); }
}
try { parseModelAnswer("x", JSON.stringify(good), ALL); badOk++; console.log("pass  valid output accepted"); }
catch (e) { console.log("FAIL  valid output rejected", e); }
console.log(`offline validation: ${badOk}/${BAD.length + 1} pass\n`);
if (process.env.OFFLINE) process.exit(0);

const models = process.argv.slice(2);
for (const model of models.length ? models : [undefined]) {
  let fails = 0;
  const times: number[] = [];
  for (const c of CASES) {
    const r = await generateSpecServer(c.brief, c.parts, model);
    const problems = r.warning ? ["WARNING " + r.warning] : c.expect(r.spec);
    if (problems.length) fails++;
    times.push(r.ms);
    console.log(`${r.model.padEnd(14)} ${String(r.ms).padStart(5)} ms  ${problems.length ? "FAIL" : "pass"}  ${c.name}${problems.length ? "  -> " + problems.join("; ") : ""}`);
    if (process.env.VERBOSE) console.log(JSON.stringify(r.spec));
  }
  const sorted = [...times].sort((a, b) => a - b);
  console.log(`${model ?? "default"}: ${CASES.length - fails}/${CASES.length} pass, median ${sorted[Math.floor(sorted.length / 2)]} ms, max ${sorted.at(-1)} ms\n`);
}
