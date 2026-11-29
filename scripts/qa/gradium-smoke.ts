// npm run check:gradium  ->  TTS a command with Gradium, then STT it back. Proves the key, both endpoints and the
// round trip work before the demo. Writes cache/gradium-smoke.wav so you can listen to it.
import { writeFileSync } from "node:fs";
import { gradiumEnabled, gradiumSynthesize, gradiumTranscribe } from "../../server/gradium.ts";
import { wavHeader } from "../../server/routes/say.ts";

if (!gradiumEnabled()) {
  console.error("GRADIUM_API_KEY is not set in .env (or VOICE_PROVIDER isn't gradium).");
  process.exit(1);
}
const phrase = "Make the sleeves navy and add a bee on the pocket.";
let t = Date.now();
const pcm = await gradiumSynthesize(phrase, { onFirst: (ms) => console.log(`TTS first audio after ${ms} ms`) });
console.log(`TTS ok: ${pcm.length} bytes (${(pcm.length / 48000).toFixed(1)} s of audio) in ${Date.now() - t} ms`);

// Gradium speaks at 24 kHz; resample to 16 kHz like the browser recorder sends.
const src = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
const out = new Int16Array(Math.floor(src.length * 2 / 3));
for (let i = 0; i < out.length; i++) out[i] = src[Math.floor(i * 1.5)];
const body = Buffer.from(out.buffer);
const hdr = wavHeader(body.length, 16_000);
const wav = Buffer.concat([hdr, body]);
writeFileSync("cache/gradium-smoke.wav", Buffer.concat([wavHeader(pcm.length), pcm]));

t = Date.now();
const text = await gradiumTranscribe(wav);
console.log(`STT ok in ${Date.now() - t} ms: ${JSON.stringify(text)}`);
console.log(/sleeve/i.test(text) ? "PASS: round trip works" : "CHECK: transcript differs from the phrase, listen to cache/gradium-smoke.wav");
