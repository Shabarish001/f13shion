// Live checks that need no Google: `npx tsx src/assistant/live.check.ts`
// WebSocket framing and a real loopback connection, the Live <-> app message mapping, tool-call validation, and
// openLive's model fallback / failure reporting against in-process stand-ins (setupComplete, 404, silence).
import http from "node:http";
import type { AddressInfo } from "node:net";
import { acceptWs, connectWs, decodeFrames, encodeFrame, type WsConn } from "../../server/routes/live-ws.ts";
import { TOOL_DEFS } from "../voice/tools.ts";
import { audioIn, checkToolCall, fromLive, LIVE_MODELS, liveSetup, liveTools, openLive, toLive } from "../../server/routes/live.ts";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond || !detail ? "" : `\n     ${detail}`}`);
};

// ---- framing ----
for (const len of [0, 1, 125, 126, 65535, 65536, 200_000]) {
  for (const mask of [false, true]) {
    const p = Buffer.alloc(len, 7);
    const f = encodeFrame(2, p, mask);
    const { frames, rest } = decodeFrames(f);
    ok(`frame ${len} B ${mask ? "masked" : "plain"}`, frames.length === 1 && frames[0].payload.equals(p) && frames[0].opcode === 2 && rest.length === 0);
  }
}
{
  const f = Buffer.concat([encodeFrame(1, Buffer.from("hel"), true, false), encodeFrame(0, Buffer.from("lo"), true, true)]);
  // feed it in two awkward pieces: the parser must wait for whole frames
  const a = decodeFrames(f.subarray(0, 5));
  const b = decodeFrames(Buffer.concat([a.rest, f.subarray(5)]));
  ok("partial buffer waits", a.frames.length === 0 && b.frames.length === 2 && !b.frames[0].fin && b.frames[1].fin && b.frames[1].opcode === 0);
}

// ---- loopback: a real server + client over TCP ----
async function loopback() {
  const server = http.createServer();
  const got: { data: Buffer; text: boolean }[] = [];
  let serverConn: WsConn | null = null;
  server.on("upgrade", (req, socket, head) => {
    serverConn = acceptWs(req, socket, head);
    serverConn?.on("message", (d: Buffer, t: boolean) => { got.push({ data: d, text: t }); serverConn!.send(t ? `echo:${d}` : d); });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  const c = await connectWs(`ws://127.0.0.1:${port}/x`);
  const echoes: { data: Buffer; text: boolean }[] = [];
  c.on("message", (d: Buffer, t: boolean) => echoes.push({ data: d, text: t }));
  c.send("hello");
  const big = Buffer.alloc(70_000, 3);
  c.send(big);
  await new Promise((r) => setTimeout(r, 150));
  ok("loopback text", got[0]?.text === true && got[0].data.toString() === "hello" && echoes[0]?.data.toString() === "echo:hello");
  ok("loopback 70 kB binary (masked from client, 64-bit length)", got[1]?.text === false && got[1].data.equals(big) && echoes[1]?.data.equals(big));
  const closed = new Promise<[number, string]>((r) => serverConn!.on("close", (code: number, reason: string) => r([code, reason])));
  c.close(4001, "bye");
  const [code, reason] = await closed;
  ok("close code and reason reach the other side", code === 4001 && reason === "bye", `${code} ${reason}`);
  server.close();
}

// ---- Live stand-ins for openLive ----
async function standIn(kind: "ok" | "404" | "silent" | "ok-second") {
  const server = http.createServer();
  let n = 0;
  server.on("upgrade", (req, socket, head) => {
    n++;
    if (kind === "404") { socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\nnot here"); return; }
    const ws = acceptWs(req, socket, head)!;
    ws.on("message", (d: Buffer) => {
      const m = JSON.parse(d.toString());
      if (!m.setup) return;
      if (kind === "ok" || (kind === "ok-second" && m.setup.model.endsWith(LIVE_MODELS[1]))) ws.send(Buffer.from(JSON.stringify({ setupComplete: {} })));
      else if (kind === "ok-second") ws.close(1008, "model not found");
      // silent: never answers
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.LIVE_URL = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
  return { server, count: () => n };
}

async function liveOpen() {
  let s = await standIn("ok");
  const up = await openLive((m) => liveSetup(m, { garment: "shirt" }, "en"));
  ok("openLive: setupComplete (binary frame) -> connected on the first model", up.model === LIVE_MODELS[0]);
  up.conn.close();
  s.server.close();

  s = await standIn("ok-second");
  const up2 = await openLive((m) => liveSetup(m, {}, "en"));
  ok("openLive: first model refused -> falls back to the second", up2.model === LIVE_MODELS[1] && s.count() === 2, up2.model);
  up2.conn.close();
  s.server.close();

  s = await standIn("404");
  try { await openLive((m) => liveSetup(m, {}, "en")); ok("openLive: 404 rejects", false); }
  catch (e) { const msg = String((e as Error).message); ok("openLive: 404 -> rejects naming every model and the status", LIVE_MODELS.every((m) => msg.includes(m)) && msg.includes("404"), msg); }
  s.server.close();

  s = await standIn("silent");
  const t0 = Date.now();
  try { await openLive((m) => liveSetup(m, {}, "en"), 1200); ok("openLive: silence rejects", false); }
  catch (e) { const ms = Date.now() - t0; ok(`openLive: no setupComplete -> gives up within the budget (${ms} ms)`, ms < 1700, String(e)); }
  s.server.close();
}

// ---- mapping ----
const tools = liveTools()[0].functionDeclarations;
ok("tools: every co-pilot tool except say (edit + UI tools)", tools.length === TOOL_DEFS.length - 1 && !tools.some((t) => t.name === "say" || t.name === "reply") &&
  ["recolor", "navigate", "simulate", "select_part", "comment", "describe_screen", "open_pack"].every((n) => tools.some((t) => t.name === n)));
const setup = liveSetup("gemini-3.8-live", { garment: "dress" }, "de", "Puck") as any;
ok("setup: model path, audio out, voice, transcriptions, state in the system text",
  setup.setup.model === "models/gemini-3.8-live" && setup.setup.generationConfig.responseModalities[0] === "AUDIO" &&
  setup.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName === "Puck" &&
  !!setup.setup.inputAudioTranscription && !!setup.setup.outputAudioTranscription &&
  setup.setup.systemInstruction.parts[0].text.includes('"garment":"dress"') && setup.setup.systemInstruction.parts[0].text.includes("de"));

const good = checkToolCall({ id: "a", name: "recolor", args: { part: "sleeve", color: "#c8102e", colorName: "red" } });
ok("tool call: valid recolor passes with its id", good.ok && good.call.id === "a" && good.call.name === "recolor");
const bad = checkToolCall({ id: "b", name: "recolor", args: { part: "sleeve", color: "red" } });
ok("tool call: bad hex is refused with a reason", !bad.ok && bad.error.includes("recolor"));
ok("tool call: unknown and reply are refused", !checkToolCall({ id: "c", name: "launch", args: {} }).ok && !checkToolCall({ id: "d", name: "reply", args: { message: "x" } }).ok);
ok("tool call: undo default steps", (() => { const r = checkToolCall({ id: "e", name: "undo", args: {} }); return r.ok && (r.call.args as { steps: number }).steps === 1; })());

const pcm = Buffer.from([1, 2, 3, 4]);
const evs = fromLive({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: pcm.toString("base64") } }] }, inputTranscription: { text: "make it " }, outputTranscription: { text: "Done" }, turnComplete: true } });
ok("fromLive: audio, heard, said, turnComplete in order", evs.map((e) => e.type).join(",") === "audio,heard,said,turnComplete" && (evs[0] as { pcm: Buffer }).pcm.equals(pcm));
ok("fromLive: interrupted", fromLive({ serverContent: { interrupted: true } })[0]?.type === "interrupted");
const tc = fromLive({ toolCall: { functionCalls: [
  { id: "1", name: "set_size", args: { size: "L" } },
  { id: "2", name: "set_size", args: { size: "XXXL" } },
] } });
ok("fromLive: good calls to the browser, bad ones answered with an error", tc[0]?.type === "toolCall" && (tc[0] as any).calls.length === 1 && tc[1]?.type === "toolError" && (tc[1] as any).responses[0].id === "2");
ok("fromLive: cancellation and goAway", fromLive({ toolCallCancellation: { ids: ["1"] } })[0]?.type === "toolCancel" && fromLive({ goAway: { timeLeft: "5s" } })[0]?.type === "goAway");
ok("fromLive: nothing from setupComplete / usage", fromLive({ setupComplete: {} }).length === 0 && fromLive({ usageMetadata: {} }).length === 0);
const tr = toLive({ type: "toolResponse", responses: [{ id: "1", name: "set_size", response: { ok: true } }] }) as any;
ok("toLive: tool response", tr.toolResponse.functionResponses[0].id === "1" && tr.toolResponse.functionResponses[0].response.ok === true);
const note = toLive({ type: "note", text: "Here it is: red dress." }) as any;
ok("toLive: app note is a user turn tagged [app]", note.clientContent.turns[0].parts[0].text === "[app] Here it is: red dress." && note.clientContent.turnComplete === true);
ok("toLive: junk is ignored", toLive({ type: "nope" }) === null && toLive(null) === null);
ok("audioIn: 16 kHz PCM, base64", (audioIn(pcm) as any).realtimeInput.audio.mimeType === "audio/pcm;rate=16000");

await loopback();
await liveOpen();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
