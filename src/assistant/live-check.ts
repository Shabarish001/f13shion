// Does Gemini Live work from this machine? Run on a laptop with the real key in .env:
//   npx tsx --env-file=.env src/assistant/live-check.ts
// It opens Live exactly as the app does (server/routes/live.ts), then:
//   1. a spoken command: "Make the sleeves red and size L." synthesised with Gemini TTS, streamed in as 16 kHz mic
//      audio in real time, then silence -> expects tool calls -> answers them -> measures first answer audio
//   2. a question as text -> measures first answer audio
// Prints "Live works: ..." with timings, or the exact failure (status code / close reason). Never prints the key.
import { liveSetup, openLive, LIVE_MODELS, fromLive, audioIn } from "../../server/routes/live.ts";
import { synthesize } from "../../server/routes/say.ts";

const line = (s: string) => console.log(s);
const state = { garment: "shirt", brief: "Light blue oxford shirt, button-down collar, chest pocket", size: "M", parts: ["body", "sleeve", "collar", "cuff", "pocket"], spec: { fabric: "oxford" } };

line(`Gemini Live check · models ${LIVE_MODELS.join(" -> ")} · ${process.env.LIVE_URL ? `LIVE_URL=${process.env.LIVE_URL}` : "generativelanguage.googleapis.com"}${process.env.HTTPS_PROXY ? " · via HTTPS_PROXY" : ""}`);
if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === "proxy-injected") {
  line(process.env.HTTPS_PROXY ? "Note: no real GEMINI_API_KEY; relying on the proxy to inject it." : "Live check FAILED: no GEMINI_API_KEY in .env.");
  if (!process.env.HTTPS_PROXY) process.exit(1);
}

const t0 = Date.now();
let up;
try {
  up = await openLive((m) => liveSetup(m, state, "en"), 8000);
} catch (e) {
  line(`Live check FAILED to connect after ${Date.now() - t0} ms: ${e instanceof Error ? e.message : String(e)}`);
  line("The app will use the standard voice chain (it falls back by itself).");
  process.exit(1);
}
line(`Connected: ${up.model}, setup ${up.ms} ms`);

type Turn = { firstAudioMs?: number; audioBytes: number; tools: string[]; said: string; heard: string; done: boolean };
const conn = up.conn;
let cur: Turn = { audioBytes: 0, tools: [], said: "", heard: "", done: false };
let mark = 0;
let onDone: (() => void) | null = null;
conn.on("message", (d: Buffer) => {
  let j: any; try { j = JSON.parse(d.toString()); } catch { return; }
  for (const ev of fromLive(j)) {
    if (ev.type === "audio") { cur.audioBytes += ev.pcm.length; cur.firstAudioMs ??= Date.now() - mark; }
    else if (ev.type === "heard") cur.heard += ev.text;
    else if (ev.type === "said") cur.said += ev.text;
    else if (ev.type === "toolCall") {
      cur.tools.push(...ev.calls.map((c) => `${c.name}(${JSON.stringify(c.args)})`));
      conn.sendJson({ toolResponse: { functionResponses: ev.calls.map((c) => ({ id: c.id, name: c.name, response: { ok: true, design: "Light blue oxford shirt · red sleeves · size L" } })) } });
      mark = Date.now();                                  // answer audio is measured from the tool response
    } else if (ev.type === "toolError") {
      cur.tools.push(...ev.responses.map((r) => `REFUSED ${r.name}: ${r.response.error}`));
      conn.sendJson({ toolResponse: { functionResponses: ev.responses } });
    } else if (ev.type === "turnComplete") { cur.done = true; onDone?.(); }
  }
});
let closed = "";
conn.on("close", (code: number, reason: string) => { closed = `${code} ${reason}`; onDone?.(); });
const waitTurn = (ms: number) => new Promise<void>((r) => { onDone = r; setTimeout(r, ms); });

// 1. spoken command
let speech: Buffer | null = null;
try { speech = await synthesize("Make the sleeves red and size L."); } catch (e) { line(`(couldn't synthesise test speech: ${e instanceof Error ? e.message : e}; skipping the audio test)`); }
if (speech) {
  // 24 kHz -> 16 kHz (average 3 -> 2), 100 ms blocks in real time, then 1.5 s of silence
  const n24 = speech.length / 2, out = Buffer.alloc(Math.floor((n24 * 2) / 3) * 2);
  for (let i = 0; i < out.length / 2; i++) out.writeInt16LE(speech.readInt16LE(Math.min(n24 - 1, Math.floor(i * 1.5)) * 2), i * 2);
  const block = 3200;
  for (let i = 0; i < out.length; i += block) { conn.sendJson(audioIn(out.subarray(i, i + block))); await new Promise((r) => setTimeout(r, 100)); }
  mark = Date.now();                                     // end of speech
  const silence = Buffer.alloc(block);
  const sil = setInterval(() => conn.sendJson(audioIn(silence)), 100);
  await waitTurn(15_000);
  clearInterval(sil);
  line(`Spoken command: heard "${cur.heard.trim()}" · tools ${cur.tools.join(", ") || "none"} · said "${cur.said.trim()}"`);
  line(`  first answer audio ${cur.firstAudioMs ?? "never"} ms after ${cur.tools.length ? "the tool response" : "the end of speech"}${closed ? ` · closed ${closed}` : ""}`);
}
const spoken = cur;

// 2. a question as text
cur = { audioBytes: 0, tools: [], said: "", heard: "", done: false };
if (!closed) {
  mark = Date.now();
  conn.sendJson({ clientContent: { turns: [{ role: "user", parts: [{ text: "What fabric is it? One short sentence." }] }], turnComplete: true } });
  await waitTurn(15_000);
  line(`Question: said "${cur.said.trim()}" · first audio ${cur.firstAudioMs ?? "never"} ms${closed ? ` · closed ${closed}` : ""}`);
}
conn.close(1000, "check done");

const works = (spoken.firstAudioMs != null || !speech) && cur.firstAudioMs != null;
if (works) line(`\nLive works: ${up.model}, setup ${up.ms} ms, first audio in ${cur.firstAudioMs} ms (question)${spoken.firstAudioMs != null ? `, ${spoken.firstAudioMs} ms (spoken command${spoken.tools.length ? `, after ${spoken.tools.length} tool call(s)` : ""})` : ""}.`);
else line(`\nLive check FAILED: ${closed ? `the connection closed (${closed})` : "no answer audio within 15 s"}.`);
process.exit(works ? 0 : 1);
