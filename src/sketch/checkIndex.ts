// Check indexParts on the mock sketches against mocks/sketch_parts.json. Run: npx tsx src/sketch/checkIndex.ts
import { readFileSync } from "node:fs";
import { ALIASES, indexParts } from "./indexParts.ts";

const expected = JSON.parse(readFileSync("mocks/sketch_parts.json", "utf8")) as Record<string, Record<string, string[]>>;
let ok = true;
for (const [file, byName] of Object.entries(expected)) {
  const want: Record<string, string[]> = {};
  for (const [name, ids] of Object.entries(byName)) {
    const p = ALIASES[name];
    if (p) (want[p] ??= []).push(...ids);
  }
  const got = indexParts(readFileSync(`mocks/${file}`, "utf8"));
  for (const p of new Set([...Object.keys(want), ...Object.keys(got)])) {
    const a = [...(want[p] ?? [])].sort().join(","), b = [...((got as Record<string, string[]>)[p] ?? [])].sort().join(",");
    const same = a === b;
    ok &&= same;
    console.log(`${same ? "ok  " : "FAIL"} ${file} ${p}: ${b}${same ? "" : `  (want ${a})`}`);
  }
  for (const need of ["collar", "sleeve", "cuff", "body", "placket"]) {
    if (!(got as Record<string, string[]>)[need]?.length) { ok = false; console.log(`FAIL ${file} missing ${need}`); }
  }
}
console.log(ok ? "indexParts: all match" : "indexParts: MISMATCH");
process.exit(ok ? 0 : 1);
