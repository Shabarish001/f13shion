// Transcription check: posts spoken clips to /api/transcribe and reports time and word accuracy per clip.
//
//   npm run dev
//   npx tsx src/brief/check.ts <audio-dir> [runs=3] [api=http://localhost:8787]
//
// <audio-dir> holds WAV or MP3 clips plus expected.json { "en.wav": "expected words", ... }.
// A value can also be { "text": "...", "must": ["bee"], "mustNot": ["b"] }: whole words that must (not) appear,
// for the words that matter most (motifs, homophones like bee/B). A clip whose text is "" must come back empty.
// Targets: under 1.5 s per clip of about 5 s, at least 80% of words right. Exits 1 if any clip misses.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, runsArg, apiArg] = process.argv.slice(2);
if (!dir) { console.error("usage: npx tsx src/brief/check.ts <audio-dir> [runs] [api]"); process.exit(2); }
const RUNS = Number(runsArg ?? 3);
const API = apiArg ?? `http://localhost:${process.env.PORT ?? 8787}`;
type Expect = string | { text: string; must?: string[]; mustNot?: string[] };
const expected: Record<string, Expect> = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8"));

const words = (s: string) => s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
function accuracy(got: string, want: string): number {
  const g = words(got), w = words(want);
  if (w.length === 0) return g.length === 0 ? 1 : 0;
  const d = Array.from({ length: w.length + 1 }, (_, i) => [i, ...Array(g.length).fill(0)]);
  for (let j = 1; j <= g.length; j++) d[0][j] = j;
  for (let i = 1; i <= w.length; i++) for (let j = 1; j <= g.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (w[i - 1] === g[j - 1] ? 0 : 1));
  return Math.max(0, 1 - d[w.length][g.length] / w.length);
}

let failed = 0;
const all: number[] = [];
for (const [file, exp] of Object.entries(expected)) {
  const want = typeof exp === "string" ? exp : exp.text;
  const must = typeof exp === "string" ? [] : exp.must ?? [];
  const mustNot = typeof exp === "string" ? [] : exp.mustNot ?? [];
  const audio = readFileSync(join(dir, file));
  const type = file.endsWith(".mp3") ? "audio/mpeg" : "audio/wav";
  for (let run = 1; run <= RUNS; run++) {
    const form = new FormData();
    form.append("audio", new Blob([audio], { type }), file);
    const t = Date.now();
    const res = await fetch(`${API}/api/transcribe`, { method: "POST", body: form });
    const ms = Date.now() - t;
    const body = (await res.json()) as { text?: string; model?: string; error?: string };
    const got = body.text ?? "";
    const acc = res.ok ? accuracy(got, want) : 0;
    const got_ = words(got);
    const missing = must.filter((w) => !got_.includes(w.toLowerCase()));
    const unwanted = mustNot.filter((w) => got_.includes(w.toLowerCase()));
    const ok = res.ok && ms < 1500 && acc >= 0.8 && !missing.length && !unwanted.length;
    if (!ok) failed++;
    all.push(ms);
    console.log(`${ok ? "PASS" : "FAIL"}  ${file} #${run}  ${ms} ms  ${(acc * 100).toFixed(0)}%  ${body.model ?? ""}  ${JSON.stringify(res.ok ? got : body.error)}${missing.length ? `  missing: ${missing}` : ""}${unwanted.length ? `  unwanted: ${unwanted}` : ""}`);
  }
}
all.sort((a, b) => a - b);
console.log(`\n${all.length} requests: median ${all[Math.floor(all.length / 2)]} ms, max ${all.at(-1)} ms. ${failed ? `${failed} FAILED` : "all passed"}`);
process.exit(failed ? 1 : 0);
