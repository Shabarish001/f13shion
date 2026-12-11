// POST /api/talk: one hands-free turn in one round trip (Voice assistant subchat). Registered on say.ts's router,
// so it is mounted wherever /api/say is.
//   multipart: audio (16 kHz WAV), state (JSON CommandState), hasDesign ("1"/"0"), lang (last language), voice?
//   -> application/x-ndjson, one event per line:
//      {t:"heard", text, ms}                        transcript (empty = no speech)
//      {t:"route", calls, reply?, say?, ms, model} the edit router's answer and the sentence it will speak (skipped
//                                                  before a design exists, for stop phrases and empty transcripts)
//      {t:"say", text, cached}                     the answer it is speaking: the router's reply, or the
//                                                  confirmation of instant commands (built before the browser
//                                                  applies them, so speech starts without another round trip)
//      {t:"audio", pcm}                            base64 24 kHz s16le mono chunks
//      {t:"error", error} / {t:"end", ms}
// The browser still applies the calls (runCalls) and corrects the speech if the outcome differs (an error, a command
// whose owner hasn't landed). Slow commands (change_design, place_graphic, ...) and new designs get no early
// speech: the narrator speaks them when they finish.
import type { Router } from "express";
import multer from "multer";
import { routeCommand } from "./command.ts";
import { InferenceControlError, inferenceErrorTag } from "../usage.ts";
import { skinFix } from "../../src/spec/skins.ts";
import { speech, voiceOf } from "./say.ts";
import { transcribeBuffer } from "./transcribe.ts";
import { confirmation, STOP_TALK, UNDO_ONLY, type Act } from "../../src/assistant/confirm.ts";
import { planSentence } from "../../src/agent/words.ts";
import { detectLang, type Lang } from "../../src/assistant/lang.ts";
import type { PartName } from "../../src/contract.ts";
import { fabricOnlyPlan, motifPrintPlan, type Call } from "../../src/voice/tools.ts";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

/** Transcribe in-process via transcribeBuffer(), so the two-prompt logic stays in one place without loopback HTTP. */
async function transcribeLocal(wav: Buffer): Promise<{ text: string; error?: string }> {
  try {
    const { text } = await transcribeBuffer(wav, "speech.wav", "audio/wav");
    return { text: text.trim() };
  } catch (e) {
    if (e instanceof InferenceControlError) throw e;
    return { text: "", error: e instanceof Error ? e.message : "Transcription failed." };
  }
}

/** What to say right away: the answer, or the plan sentence (src/agent/words.ts), the same one the browser's runner
 *  would say, so it skips it. Instant-only plans keep their confirmation ("Sleeves red. Size L."). */
export function earlySentence(calls: Act[], reply: string | undefined, lang: Lang, canUndo: boolean): string | null {
  if (reply) return reply;
  if (!calls.length || calls.some((c) => c.name === "new_design")) return null;
  if (calls.every((c) => c.name === "undo") && !canUndo) return confirmation({ acts: calls, nothingToUndo: true }, lang);
  return planSentence(calls, lang) || null;
}

export function registerTalk(router: Router) {
  router.post("/talk", upload.single("audio"), async (req, res) => {
    const started = Date.now();
    const file = req.file;
    if (!file || file.size < 1000) { res.status(400).json({ error: "No audio received." }); return; }
    let state: { canUndo?: boolean; parts?: PartName[] } | null = null;
    try { state = JSON.parse(String(req.body?.state ?? "null")); } catch { /* none */ }
    const hasDesign = req.body?.hasDesign === "1";
    const hint = (["en", "de", "es", "pt"].includes(req.body?.lang) ? req.body.lang : "en") as Lang;
    const voice = voiceOf(req.body?.voice);

    let gone = false;
    res.on("close", () => { gone = true; });
    res.status(200).set({ "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    const send = (o: object) => { if (!gone) res.write(JSON.stringify(o) + "\n"); };
    const ms = () => Date.now() - started;

    try {
      const heard = await transcribeLocal(file.buffer);
      if (heard.error) { send({ t: "error", error: heard.error }); return; }
      const text = heard.text;
      send({ t: "heard", text, ms: ms() });
      if (!text || gone || STOP_TALK.test(text) || !hasDesign) return;

      const lang = detectLang(text, hint);
      let calls: Call[], reply: string | undefined, model: string, routeMs: number;
      const local = UNDO_ONLY.test(text)
        ? ([{ name: "undo", args: { steps: 1 } }] as Call[])
        : (((p) => (p ? skinFix(text, p) : null))(motifPrintPlan(text, state?.parts ? { parts: state.parts } : undefined)) ?? fabricOnlyPlan(text));
      if (local) {
        calls = local; model = "local"; routeMs = 0;
      } else {
        const out = await routeCommand(text, state);
        calls = out.calls; reply = out.reply; model = out.model; routeMs = out.ms;
        if (calls.length === 1 && (calls[0].name === "say" || calls[0].name === "reply")) { reply = calls[0].args.message; }
      }
      const sentence = earlySentence(calls as Act[], reply, lang, state?.canUndo !== false);
      send({ t: "route", calls, reply, say: sentence ?? undefined, ms: ms(), routeMs, model });
      if (gone || !sentence) return;
      let announced = false;
      const announce = (cached: boolean) => { if (!announced) { announced = true; send({ t: "say", text: sentence, cached, ms: ms() }); } };
      const out = await speech(sentence, voice, {
        onFirst: () => announce(false),
        onChunk: (pcm) => send({ t: "audio", pcm: pcm.toString("base64") }),
      });
      if (out.cached) {
        announce(true);
        for (let i = 0; i < out.pcm.length; i += 96_000) send({ t: "audio", pcm: out.pcm.subarray(i, i + 96_000).toString("base64") });
      }
      console.log(`[talk] ${ms()} ms -> ${calls.map((c) => c.name).join(", ") || "(reply)"} · said ${out.cached ? "from cache" : "streamed"}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[talk] failed after ${ms()} ms: ${inferenceErrorTag(e)}`);
      send(e instanceof InferenceControlError ? { t: "error", error: e.message, code: e.code }
        : { t: "error", error: /command|route/i.test(msg) ? "The command router is not answering right now." : "Something went wrong with that turn. Try again." });
    } finally {
      send({ t: "end", ms: ms() });
      res.end();
    }
  });
}
