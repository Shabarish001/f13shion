// Voice assistant check: `npx tsx src/assistant/check.ts` (offline parts), add `--server` with `npm run dev` running
// for /api/say timings (miss vs cache hit) and `--warm` to fill cache/say with the demo phrases.
import { confirmation, designReady, errorPhrase, notWiredPhrase, parseLabel, pick, BUSY, STOP_TALK, UNDO_ONLY, WORKING } from "./confirm";
import { detectLang } from "./lang";
import type { Spec } from "../contract";
import mockSpec from "../../mocks/spec.json";

let pass = 0, fail = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

// ---- language ----
const LANGS: [string, string][] = [
  ["make the sleeves red and size L", "en"], ["what fabric is it?", "en"], ["undo that", "en"], ["size L", "en"],
  ["Mach die Ärmel grün und Größe M", "de"], ["Rückgängig", "de"], ["Kragen dunkelblau", "de"], ["Hör auf zuzuhören", "de"],
  ["Welcher Stoff ist das?", "de"], ["Haz las mangas rojas", "es"], ["deshacer", "es"], ["¿Qué tela es?", "es"],
  ["talla M", "es"], ["ponle una abeja en el pecho", "es"],
];
for (const [t, want] of LANGS) eq(`lang ${t}`, detectLang(t), want);

// ---- confirmations from calls ----
const red = { name: "recolor", args: { part: "sleeve", color: "#c8102e", colorName: "red" } };
const sizeL = { name: "set_size", args: { size: "L" } };
eq("en recolor+size", confirmation({ acts: [red, sizeL] }, "en"), "Sleeves red. Size L.");
eq("de recolor+size", confirmation({ acts: [red, sizeL] }, "de"), "Ärmel rot. Größe L.");
eq("es recolor+size", confirmation({ acts: [red, sizeL] }, "es"), "Mangas rojas. Talla L.");
eq("es collar navy", confirmation({ acts: [{ name: "recolor", args: { part: "collar", color: "#1f2a44", colorName: "navy" } }] }, "es"), "Cuello azul marino.");
eq("en all navy", confirmation({ acts: [{ name: "recolor", args: { part: "all", color: "#1f2a44", colorName: "navy" } }] }, "en"), "All navy.");
eq("en measurement", confirmation({ acts: [{ name: "set_measurement", args: { name: "sleeve", cm: 66 } }] }, "en"), "Sleeve length 66 centimetres.");
eq("en stripes", confirmation({ acts: [{ name: "set_print", args: { part: "body", type: "stripes" } }] }, "en"), "Stripes on the body.");
eq("en stripes all", confirmation({ acts: [{ name: "set_print", args: { part: "all", type: "stripes" } }, { name: "recolor", args: { part: "all", color: "#1f2a44", colorName: "navy" } }] }, "en"), "Stripes all over. All navy.");
eq("en bee on a dress bodice", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a bee", pieceId: "bodice_front_left" } }] }, "en"), "Bee on the chest: sketch, pattern and 3D.");
eq("de heart on the back", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a small embroidered heart", pieceId: "back" } }] }, "de"), "Herz auf dem Rücken: Skizze, Schnitt und 3D.");
eq("es star on the sleeve", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a star", pieceId: "sleeve_left" } }] }, "es"), "Estrella en la manga: boceto, patrón y 3D.");
eq("en free motif on the pocket", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a small embroidered fox", pieceId: "pocket" } }] }, "en"), "Fox on the pocket: sketch, pattern and 3D.");
eq("de unknown motif", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a fox", pieceId: "front_left" } }] }, "de"), "Motiv auf der Brust: Skizze, Schnitt und 3D.");
eq("lang: English brief after German", detectLang("High-waisted wide-leg trousers in camel wool", "de"), "en");
eq("lang: English coat after German", detectLang("Black double-breasted wool coat with peak lapels", "de"), "en");
eq("lang: German hoodie stays German", detectLang("Grauer Hoodie mit Kängurutasche und Kordelzug", "en"), "de");
eq("lang: Spanish skirt", detectLang("Falda plisada azul marino hasta la rodilla", "en"), "es");
eq("lang: summer wedding", detectLang("somethin for a summer weding, flowy, pastel pink, no sleeves", "de"), "en");
eq("en bee", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a small embroidered bee", pieceId: "front_left" } }] }, "en"), "Bee on the chest: sketch, pattern and 3D.");
eq("en comment redraw, lowercased mid-sentence", confirmation({ acts: [{ name: "change_design", args: { change: "On the collar: points a little longer." } }] }, "en"), "Redrawn with on the collar: points a little longer.");
eq("en change keeps V-neck", confirmation({ acts: [{ name: "change_design", args: { change: "V-neck" } }] }, "en"), "Redrawn with V-neck.");
eq("en change", confirmation({ acts: [{ name: "change_design", args: { change: "mandarin collar" } }] }, "en"), "Redrawn with mandarin collar.");
eq("de undo", confirmation({ acts: [{ name: "undo", args: { steps: 1 } }] }, "de"), "Rückgängig gemacht.");
eq("en nothing to undo", confirmation({ acts: [{ name: "undo", args: { steps: 1 } }], nothingToUndo: true }, "en"), "Nothing to undo yet.");
eq("en not wired", confirmation({ acts: [red, sizeL], notWired: ["set_size (B)"] }, "en"), "Sleeves red. The size change needs Person B's pattern, it's not ready yet.");
eq("de not wired", notWiredPhrase("render (C)", "de"), "Das 3D-Rendering braucht die 3D-Ansicht von Person C, das ist noch nicht fertig.");
eq("en error", confirmation({ acts: [{ name: "change_design", args: { change: "hood" } }], error: "F13 is busy right now. Try again in a minute." }, "en"), "That didn't work. F13 is busy right now.");
eq("es error", errorPhrase("Can't reach the server.", "es"), "Eso no funcionó. Can't reach the server.");

// ---- labels parsed back (fallback when the router doesn't give raw calls) ----
eq("label recolor", parseLabel("recolor · sleeve red"), { name: "recolor", args: { part: "sleeve", colorName: "red" } });
eq("label size", parseLabel("set_size · L"), sizeL);
eq("label graphic", parseLabel("place_graphic · a bee → front_left"), { name: "place_graphic", args: { prompt: "a bee", pieceId: "front_left" } });
eq("label measurement", parseLabel("set_measurement · chest 108 cm"), { name: "set_measurement", args: { name: "chest", cm: 108 } });
eq("label→en", confirmation({ acts: ["recolor · sleeve red", "set_size · L"].map(parseLabel) }, "en"), "Sleeves red. Size L.");
eq("label→de", confirmation({ acts: ["recolor · sleeve red"].map(parseLabel) }, "de"), "Ärmel rot.");

// ---- Portuguese ----
for (const [t, want] of [
  ["Faça as mangas vermelhas", "pt"], ["Desfazer", "pt"], ["Coloca uma abelha no peito", "pt"], ["Tamanho G, por favor", "pt"],
  ["Qual é o tecido?", "pt"], ["Pare de ouvir", "pt"], ["Haz las mangas rojas", "es"], ["¿Qué tela es?", "es"], ["Deja de escuchar", "es"],
] as [string, string][]) eq(`lang ${t}`, detectLang(t), want);
eq("pt recolor+size", confirmation({ acts: [red, sizeL] }, "pt"), "Mangas vermelhas. Tamanho L.");
eq("pt collar navy", confirmation({ acts: [{ name: "recolor", args: { part: "collar", color: "#1f2a44", colorName: "navy" } }] }, "pt"), "Gola azul-marinho.");
eq("pt sleeves blue (plural azuis)", confirmation({ acts: [{ name: "recolor", args: { part: "sleeve", color: "#2a5db0", colorName: "blue" } }] }, "pt"), "Mangas azuis.");
eq("pt all black", confirmation({ acts: [{ name: "recolor", args: { part: "all", color: "#1c1c1c", colorName: "black" } }] }, "pt"), "Tudo preto.");
eq("pt stripes all", confirmation({ acts: [{ name: "set_print", args: { part: "all", type: "stripes" } }] }, "pt"), "Tudo com listras.");
eq("pt bee", confirmation({ acts: [{ name: "place_graphic", args: { prompt: "a small embroidered bee", pieceId: "front_left" } }] }, "pt"), "Abelha no peito: esboço, molde e 3D.");
eq("pt measurement", confirmation({ acts: [{ name: "set_measurement", args: { name: "chest", cm: 108.5 } }] }, "pt"), "Peito: 108,5 centímetros.");
eq("pt undo", confirmation({ acts: [{ name: "undo", args: { steps: 1 } }] }, "pt"), "Desfeito.");
eq("pt nothing to undo", confirmation({ acts: [{ name: "undo", args: { steps: 1 } }], nothingToUndo: true }, "pt"), "Ainda não há nada para desfazer.");
eq("pt not wired", notWiredPhrase("render (C)", "pt"), "A renderização 3D precisa da vista 3D da pessoa C, ainda não está disponível.");
eq("pt error", errorPhrase("F13 is busy.", "pt"), "Isso não funcionou. F13 is busy.");
eq("pt pack", confirmation({ acts: [{ name: "factory_pack", args: { language: "pt" } }] }, "pt"), "O pacote de fábrica está pronto.");
eq("pt stop phrase", STOP_TALK.test("Pare de ouvir."), true);
eq("pt undo-only", UNDO_ONLY.test("desfazer"), true);

eq("design ready", designReady(mockSpec as Spec, "en").startsWith("Here it is: "), true);
console.log(`\n${pass} passed, ${fail} failed`);

// ---- server: /api/say timings ----
const BASE = process.env.API ?? "http://localhost:8787";
async function sayOnce(text: string) {
  const t0 = performance.now();
  const r = await fetch(`${BASE}/api/say`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  const reader = r.body!.getReader();
  let first = 0, bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (!first && bytes > 44) first = performance.now() - t0;
  }
  return { status: r.status, cached: r.headers.get("X-Say-Cached") === "1", first: Math.round(first), total: Math.round(performance.now() - t0), seconds: (bytes - 44) / 48000 };
}

/** The phrases a demo says: confirmations for the demo commands, design lines for the demo chips, fixed lines. */
export function demoPhrases(): string[] {
  const out = new Set<string>();
  for (const l of ["en", "de", "es", "pt"] as const) { out.add(pick(l, WORKING)); out.add(pick(l, BUSY)); }
  const acts = {
    red: red, sizeL, navy: { name: "recolor", args: { part: "all", color: "#1f2a44", colorName: "navy" } },
    green: { name: "recolor", args: { part: "sleeve", color: "#2e7d32", colorName: "green" } }, sizeM: { name: "set_size", args: { size: "M" } },
    stripes: { name: "set_print", args: { part: "body", type: "stripes" } }, undo: { name: "undo", args: { steps: 1 } },
    collarNavy: { name: "recolor", args: { part: "collar", color: "#1f2a44", colorName: "navy" } },
    chest108: { name: "set_measurement", args: { name: "chest", cm: 108 } },
    bee: { name: "place_graphic", args: { prompt: "a small embroidered bee", pieceId: "front_left" } },
    mandarin: { name: "change_design", args: { change: "mandarin collar" } },
  };
  out.add(confirmation({ acts: [acts.red, acts.sizeL] }, "en"));
  out.add(confirmation({ acts: [acts.navy, acts.sizeL] }, "en"));
  out.add(confirmation({ acts: [acts.red] }, "en"));
  out.add(confirmation({ acts: [acts.stripes] }, "en"));
  out.add(confirmation({ acts: [acts.undo] }, "en"));
  out.add(confirmation({ acts: [acts.undo], nothingToUndo: true }, "en"));
  out.add(confirmation({ acts: [acts.bee] }, "en"));
  out.add(confirmation({ acts: [acts.mandarin] }, "en"));
  out.add(confirmation({ acts: [acts.green, acts.sizeM] }, "de"));
  out.add(confirmation({ acts: [acts.collarNavy, acts.chest108] }, "de"));
  out.add(confirmation({ acts: [acts.undo] }, "de"));
  out.add(confirmation({ acts: [acts.red] }, "es"));
  out.add(confirmation({ acts: [acts.undo] }, "es"));
  out.add(confirmation({ acts: [acts.sizeL] }, "es"));
  out.add(confirmation({ acts: [acts.red, acts.sizeL] }, "pt"));
  out.add(confirmation({ acts: [acts.red] }, "pt"));
  out.add(confirmation({ acts: [acts.undo] }, "pt"));
  out.add(confirmation({ acts: [acts.undo], nothingToUndo: true }, "pt"));
  out.add(confirmation({ acts: [acts.bee] }, "pt"));
  out.add(confirmation({ acts: [acts.stripes] }, "pt"));
  out.add(confirmation({ acts: [{ name: "factory_pack", args: { language: "pt" } }] }, "pt"));
  return [...out];
}

if (process.argv.includes("--server") || process.argv.includes("--warm")) {
  const phrases = process.argv.includes("--warm") ? demoPhrases() : ["Sleeves red. Size L.", `Check ${Date.now()}: the collar is navy now.`];
  console.log(`\n/api/say on ${BASE}`);
  for (const text of phrases) {
    const a = await sayOnce(text);
    const b = await sayOnce(text);
    console.log(`${a.cached ? "hit " : "miss"} first ${String(a.first).padStart(4)} ms total ${String(a.total).padStart(5)} ms · repeat ${b.cached ? "hit" : "MISS"} first ${b.first} ms · ${a.seconds.toFixed(1)} s audio · ${JSON.stringify(text)}`);
  }
}
if (fail) process.exitCode = 1;
