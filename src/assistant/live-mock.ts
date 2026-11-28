// A local stand-in for Gemini Live, for testing the Live path end to end where Google's Live endpoint can't be
// reached (the cloud session). Speaks the subset of the protocol f13shion uses: setup -> setupComplete (sent as a
// binary frame, like Google), realtimeInput audio with a simple energy turn detector, input/output transcriptions,
// toolCall -> toolResponse, audio replies paced faster than real time, interrupted on barge-in, turnComplete.
//   npx tsx src/assistant/live-mock.ts [port] [mode]     mode: ok (default) | refuse (404 on upgrade) | drop (closes
//   with 1011 after the first turn). Then start the server with LIVE_URL=ws://127.0.0.1:<port>/ws.
import http from "node:http";
import { acceptWs, type WsConn } from "../../server/routes/live-ws.ts";
import { speech, SAY_VOICE } from "../../server/routes/say.ts";

const port = Number(process.argv[2] ?? 8799);
const mode = process.argv[3] ?? "ok";

interface Turn { heard: string; tool?: { name: string; args: object }; say: string }
const TURNS: Turn[] = [
  { heard: "Make the sleeves red.", tool: { name: "recolor", args: { part: "sleeve", color: "#c8102e", colorName: "red" } }, say: "Sleeves red." },
  { heard: "What fabric is it?", say: "It's made of oxford fabric." },
  { heard: "Make it navy and size L.", tool: { name: "recolor", args: { part: "all", color: "#1f2a44", colorName: "navy" } }, say: "All navy. Size L." },
  { heard: "Stop listening.", say: "" },
];

function session(ws: WsConn, log: (s: string) => void) {
  let turn = 0, speaking = false, stopSpeaking = () => {};
  let voicedMs = 0, silentMs = 0, inSpeech = false;
  let carry = Buffer.alloc(0);

  async function reply(t: Turn) {
    if (!t.say) { ws.sendJson({ serverContent: { turnComplete: true } }); return; }
    const { pcm } = await speech(t.say, SAY_VOICE);
    speaking = true;
    let stopped = false;
    stopSpeaking = () => { stopped = true; };
    ws.sendJson({ serverContent: { outputTranscription: { text: t.say } } });
    for (let i = 0; i < pcm.length && !stopped; i += 4800) {     // 100 ms chunks every 40 ms
      ws.sendJson({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: pcm.subarray(i, i + 4800).toString("base64") } }] } } });
      await new Promise((r) => setTimeout(r, 40));
    }
    speaking = false;
    if (!stopped) ws.sendJson({ serverContent: { turnComplete: true } });
  }

  async function endOfTurn() {
    const t = TURNS[Math.min(turn, TURNS.length - 1)];
    turn++;
    log(`turn ${turn}: heard "${t.heard}"`);
    const half = Math.ceil(t.heard.length / 2);
    ws.sendJson({ serverContent: { inputTranscription: { text: t.heard.slice(0, half) } } });
    ws.sendJson({ serverContent: { inputTranscription: { text: t.heard.slice(half) } } });
    if (t.tool) ws.sendJson({ toolCall: { functionCalls: [{ id: `call-${turn}`, name: t.tool.name, args: t.tool.args }] } });
    else await reply(t);
    if (mode === "drop" && turn === 1) setTimeout(() => { log("dropping the call (1011)"); ws.close(1011, "mock drop"); }, 1500);
  }

  ws.on("message", async (data: Buffer) => {
    let m: any;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (m.setup) {
      const tools = m.setup.tools?.[0]?.functionDeclarations?.length ?? 0;
      log(`setup model=${m.setup.model} tools=${tools} voice=${m.setup.generationConfig?.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName}`);
      setTimeout(() => ws.send(Buffer.from(JSON.stringify({ setupComplete: {} }))), 80);
      return;
    }
    if (m.toolResponse) {
      log(`toolResponse ${JSON.stringify(m.toolResponse.functionResponses)}`);
      await reply(TURNS[turn - 1]);
      return;
    }
    if (m.clientContent) {
      const text: string = m.clientContent.turns?.[0]?.parts?.[0]?.text ?? "";
      log(`${text.startsWith("[app]") ? "note" : "text turn"} ${JSON.stringify(text)}`);
      if (!text.startsWith("[app]")) await reply({ heard: text, say: "It's made of oxford fabric." });
      return;
    }
    const b64 = m.realtimeInput?.audio?.data;
    if (!b64) return;
    // 20 ms energy frames on 16 kHz s16le
    const pcm = Buffer.concat([carry, Buffer.from(b64, "base64")]);
    let off = 0;
    for (; off + 640 <= pcm.length; off += 640) {
      let sum = 0;
      for (let i = 0; i < 320; i++) { const v = pcm.readInt16LE(off + i * 2) / 32768; sum += v * v; }
      const voiced = Math.sqrt(sum / 320) > 0.01;
      if (voiced) { voicedMs += 20; silentMs = 0; } else { silentMs += 20; if (!inSpeech) voicedMs = 0; }
      if (!inSpeech && voicedMs >= 100) {
        inSpeech = true;
        if (speaking) { log("barge-in: interrupted"); stopSpeaking(); speaking = false; ws.sendJson({ serverContent: { interrupted: true } }); }
      }
      if (inSpeech && silentMs >= 500) { inSpeech = false; voicedMs = 0; void endOfTurn(); }
    }
    carry = pcm.subarray(off);
  });
  ws.on("close", (code: number) => log(`closed ${code}`));
}

const server = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
server.on("upgrade", (req, socket, head) => {
  if (mode === "refuse") { socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n"); return; }
  const ws = acceptWs(req, socket, head);
  if (!ws) return;
  const id = Math.random().toString(36).slice(2, 6);
  const key = req.headers["x-goog-api-key"] ? "key header present" : "NO key header";
  console.log(`[mock ${id}] connected (${key})`);
  session(ws, (s) => console.log(`[mock ${id}] ${s}`));
});
server.listen(port, () => console.log(`[mock] Gemini Live stand-in on ws://127.0.0.1:${port}/ws (mode ${mode})`));
