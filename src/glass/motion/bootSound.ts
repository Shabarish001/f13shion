// The boot-up sound of the entrance (Intro.tsx), synthesized with Web Audio (no files): a pad that opens as the logo
// is built, a soft pluck each time an agent starts a letter (rising pentatonic), a sparkle with the shine, and a warm
// chord as the site opens. Respects the assistant's mute (header speaker button). Browsers only start audio after a
// gesture, so if the context is still suspended the boot waits and the first click/key plays what is left of it.
import { useSpeaker } from "../../assistant/speaker";

export interface Boot { resolve(): void; stop(): void }

const NOTES = [440, 493.9, 554.4, 659.3, 740, 880, 987.8, 1108.7];   // A major pentatonic, rising

export function bootSound(letterMs: number[], shineMs: number): Boot | null {
  if (useSpeaker.getState().muted) return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  let ctx: AudioContext;
  try { ctx = new AC(); } catch { return null; }
  const born = performance.now();
  const master = ctx.createGain();
  master.gain.value = 0.22;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  // a short echo for the plucks and the sparkle
  const echo = ctx.createDelay(1); echo.delayTime.value = 0.19;
  const fb = ctx.createGain(); fb.gain.value = 0.32;
  const wet = ctx.createGain(); wet.gain.value = 0.35;
  echo.connect(fb).connect(echo); echo.connect(wet).connect(master);

  let pad: { g: GainNode; oscs: OscillatorNode[] } | null = null;
  let started = false, resolved = false;
  const at = (ms: number) => ctx.currentTime + Math.max(0, (ms - (performance.now() - born)) / 1000);
  const future = (ms: number) => ms >= performance.now() - born - 30;

  const pluck = (freq: number, t: number, gain = 0.2) => {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = freq;
    o2.type = "sine"; o2.frequency.value = freq * 2;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.42);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2).connect(g);
    g.connect(master); g.connect(echo);
    o.start(t); o2.start(t); o.stop(t + 0.5); o2.stop(t + 0.5);
  };

  const start = () => {
    if (started || resolved) return;
    started = true;
    const now = performance.now() - born;
    // the pad: a fifth and an octave, a lowpass opening while the logo is built
    if (now < 2600) {
      const g = ctx.createGain(), f = ctx.createBiquadFilter();
      f.type = "lowpass"; f.Q.value = 6;
      f.frequency.setValueAtTime(260, ctx.currentTime);
      f.frequency.exponentialRampToValueAtTime(2600, at(2700));
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 0.7);
      const oscs = [110, 164.8, 220, 220.6].map((hz, i) => {
        const o = ctx.createOscillator();
        o.type = i === 2 ? "triangle" : i === 3 ? "sawtooth" : "sine";
        o.frequency.value = hz;
        const og = ctx.createGain(); og.gain.value = i === 3 ? 0.05 : 0.35;
        o.connect(og).connect(f);
        o.start();
        return o;
      });
      f.connect(g).connect(master);
      pad = { g, oscs };
    }
    letterMs.forEach((ms, i) => { if (future(ms)) pluck(NOTES[i % NOTES.length], at(ms), 0.16); });
    // the sparkle with the shine: filtered noise sweeping up
    if (future(shineMs)) {
      const t = at(shineMs), len = 0.7;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const n = ctx.createBufferSource(); n.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 8;
      bp.frequency.setValueAtTime(3500, t); bp.frequency.exponentialRampToValueAtTime(10000, t + len);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
      n.connect(bp).connect(g); g.connect(master); g.connect(echo);
      n.start(t); n.stop(t + len);
      [1760, 2217, 2637].forEach((hz, i) => pluck(hz, t + 0.08 + i * 0.09, 0.05));
    }
  };

  const resolve = () => {
    if (resolved) return;
    resolved = true;
    const go = () => {
      started = true;   // too late for the build (no gesture yet): just the opening chord
      const t = ctx.currentTime + 0.02;
      if (pad) { pad.g.gain.cancelScheduledValues(t); pad.g.gain.setTargetAtTime(0, t, 0.25); pad.oscs.forEach((o) => o.stop(t + 1.6)); }
      // the site opens: a warm A major chord, a low swell under it
      [220, 277.2, 329.6, 440, 554.4].forEach((hz, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = i < 2 ? "triangle" : "sine"; o.frequency.value = hz;
        g.gain.setValueAtTime(0, t + i * 0.025);
        g.gain.linearRampToValueAtTime(0.09, t + i * 0.025 + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 1.9);
        o.connect(g); g.connect(master); if (i > 2) g.connect(echo);
        o.start(t + i * 0.025); o.stop(t + 2);
      });
      const sub = ctx.createOscillator(), sg = ctx.createGain();
      sub.frequency.setValueAtTime(55, t); sub.frequency.exponentialRampToValueAtTime(110, t + 0.5);
      sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.14, t + 0.08); sg.gain.exponentialRampToValueAtTime(0.0008, t + 1.2);
      sub.connect(sg).connect(master); sub.start(t); sub.stop(t + 1.3);
      setTimeout(() => void ctx.close().catch(() => {}), 2600);
    };
    if (ctx.state === "running") go(); else ctx.resume().then(go, () => {});
  };

  // Autoplay: running now (the browser allows it) → play the whole boot; suspended → play on the first gesture.
  const unlock = () => { void ctx.resume().then(() => start(), () => {}); };
  if (ctx.state === "running") start();
  else { void ctx.resume().then(() => { if (ctx.state === "running") start(); }, () => {}); }
  window.addEventListener("pointerdown", unlock, { once: true, capture: true });
  window.addEventListener("keydown", unlock, { once: true, capture: true });

  return {
    resolve,
    stop: () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      if (!resolved) void ctx.close().catch(() => {});
    },
  };
}
