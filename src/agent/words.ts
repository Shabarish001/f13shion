// What the co-pilot says, built from the plan (no AI call: the same plan always gives the same words, so the speech
// cache hits and the first word comes fast). Shared by the browser (runner) and the server (/api/talk speaks the plan
// sentence while the browser starts the steps).
//   planSentence: ONE sentence said before the steps run, as an intention ("Size L, then the 3D studio and the
//     simulation."). Plans made only of instant edits keep the old confirmation ("Sleeves red. Size L."): they apply
//     within milliseconds, before the sentence is half spoken.
//   stepLabel: the line on the plan card ("Size L", "Open 3D studio", "Simulate").
// Server-safe: no DOM, no store.
import { confirmation, phrase, type Act } from "../assistant/confirm";
import type { Lang } from "../assistant/lang";
import { canonicalMotif } from "../voice/tools";

// [en, de, es, pt?]
type Tri = readonly [string, string, string, string?];
const IDX: Record<string, number> = { en: 0, de: 1, es: 2, pt: 3 };
const L = (lang: Lang, t: Tri): string => t[IDX[lang] ?? 0] ?? t[0];
/** Pick a line by language (exported for the runner). */
export const pickLine = L;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const SCREEN: Record<string, Tri> = {
  start: ["the start page", "die Startseite", "la página de inicio", "a página inicial"],
  sketch: ["the sketch", "die Skizze", "el boceto", "o esboço"],
  pattern: ["the pattern", "das Schnittmuster", "el patrón", "o molde"],
  studio: ["the 3D studio", "das 3D-Studio", "el estudio 3D", "o estúdio 3D"],
};
const SCREEN_LABEL: Record<string, string> = { start: "Start", sketch: "Sketch", pattern: "Pattern", studio: "3D studio" };
const LANG_NAME: Record<string, Tri> = {
  tr: ["Turkish", "Türkisch", "turco", "turco"], pt: ["Portuguese", "Portugiesisch", "portugués", "português"], zh: ["Chinese", "Chinesisch", "chino", "chinês"],
  es: ["Spanish", "Spanisch", "español", "espanhol"], it: ["Italian", "Italienisch", "italiano", "italiano"], vi: ["Vietnamese", "Vietnamesisch", "vietnamita", "vietnamita"],
  bn: ["Bengali", "Bengalisch", "bengalí", "bengali"], hi: ["Hindi", "Hindi", "hindi", "hindi"], en: ["English", "Englisch", "inglés", "inglês"],
  de: ["German", "Deutsch", "alemán", "alemão"], fr: ["French", "Französisch", "francés", "francês"], pl: ["Polish", "Polnisch", "polaco", "polonês"],
};
const PART: Record<string, Tri> = {
  sleeve: ["sleeves", "Ärmel", "mangas", "mangas"], collar: ["collar", "Kragen", "cuello", "gola"], cuff: ["cuffs", "Manschetten", "puños", "punhos"],
  pocket: ["pocket", "Tasche", "bolsillo", "bolso"], body: ["body", "Körper", "cuerpo", "corpo"], skirt: ["skirt", "Rock", "falda", "saia"],
  bodice: ["bodice", "Oberteil", "cuerpo", "corpete"], leg: ["legs", "Beine", "perneras", "pernas"], hood: ["hood", "Kapuze", "capucha", "capuz"],
  waistband: ["waistband", "Bund", "cinturilla", "cós"], placket: ["placket", "Knopfleiste", "tapeta", "carcela"], lapel: ["lapels", "Revers", "solapas", "lapelas"],
  strap: ["straps", "Träger", "tirantes", "alças"], belt: ["belt", "Gürtel", "cinturón", "cinto"], yoke: ["yoke", "Passe", "canesú", "pala"],
  hem: ["hem", "Saum", "bajo", "barra"], lining: ["lining", "Futter", "forro", "forro"],
};
const part = (p: unknown, lang: Lang) => { const s = String(p); return L(lang, PART[s] ?? [s, s, s, s]); };
const langName = (code: unknown, lang: Lang) => { const s = String(code); return L(lang, LANG_NAME[s] ?? [s, s, s, s]); };

function humanPiece(id: string): string {
  if (/^(bodice_)?front_left$/.test(id)) return "left chest";
  if (/^(bodice_)?front_right$/.test(id)) return "right chest";
  if (/^(bodice_)?front$/.test(id)) return "chest";
  if (/^(bodice_)?back$/.test(id)) return "back";
  if (id === "sleeve_left") return "left sleeve";
  if (id === "sleeve_right") return "right sleeve";
  if (id === "pocket_left") return "left pocket";
  if (id === "pocket_right") return "right pocket";
  return id.replace(/_/g, " ");
}

/** A noun-ish phrase for one step, to join into the plan sentence. */
function segment(a: Act, lang: Lang): string {
  const g = a.args ?? {};
  switch (a.name) {
    case "navigate": return L(lang, SCREEN[String(g.screen)] ?? ["that screen", "diesen Bildschirm", "esa pantalla", "essa tela"]);
    case "simulate": return g.on === false
      ? L(lang, ["simulation off", "Simulation aus", "simulación apagada", "simulação desligada"])
      : L(lang, ["the simulation", "die Simulation", "la simulación", "a simulação"]);
    case "open_pack": case "factory_pack":
      return L(lang, [
        `the factory pack in ${langName(g.language, "en")}`, `das Fabrikpaket auf ${langName(g.language, "de")}`,
        `el paquete de fábrica en ${langName(g.language, "es")}`, `o pacote de fábrica em ${langName(g.language, "pt")}`,
      ]);
    case "render": return L(lang, ["a photoreal render", "ein Foto-Rendering", "un render fotorrealista", "uma renderização fotorrealista"]);
    case "select_part": return L(lang, [
      `the ${part(g.part, "en")} selected`, `${part(g.part, "de")} ausgewählt`,
      `${part(g.part, "es")} seleccionado`, `${part(g.part, "pt")} selecionado`,
    ]);
    case "select_piece": {
      const p = String(g.id).replace(/_/g, " ");
      return L(lang, [`the ${p} selected`, `${p} ausgewählt`, `${p} seleccionado`, `${p} selecionado`]);
    }
    case "sketch_view": return g.view === "back"
      ? L(lang, ["the back", "die Rückseite", "la espalda", "as costas"])
      : L(lang, ["the front", "die Vorderseite", "el delantero", "a frente"]);
    case "shading": return g.mode === "strain"
      ? L(lang, ["the strain map", "die Spannungskarte", "el mapa de tensión", "o mapa de tensão"])
      : L(lang, ["the fabric look", "die Stoffansicht", "la vista de tela", "a vista do tecido"]);
    case "compare_size": return g.size === "none"
      ? L(lang, ["no size overlay", "kein Größenvergleich", "sin comparar tallas", "sem comparação de tamanho"])
      : L(lang, [`size ${g.size} on top`, `Größe ${g.size} darüber`, `la talla ${g.size} encima`, `o tamanho ${g.size} por cima`]);
    case "avatar": return g.body === "woman"
      ? L(lang, ["the woman's form", "die Frauenfigur", "el maniquí de mujer", "o manequim feminino"])
      : g.body === "man"
      ? L(lang, ["the man's form", "die Männerfigur", "el maniquí de hombre", "o manequim masculino"])
      : L(lang, ["the automatic form", "die automatische Figur", "el maniquí automático", "o manequim automático"]);
    case "pose": return L(lang, ["a new pose", "eine neue Pose", "una pose nueva", "uma nova pose"]);
    case "comment": return L(lang, [
      `your comment on the ${part(g.part, "en")}`, `dein Kommentar zum ${part(g.part, "de")}`,
      `tu comentario en ${part(g.part, "es")}`, `seu comentário em ${part(g.part, "pt")}`,
    ]);
    case "compare_versions": return L(lang, [
      `version ${g.a} next to version ${g.b}`, `Version ${g.a} neben Version ${g.b}`,
      `la versión ${g.a} junto a la ${g.b}`, `a versão ${g.a} ao lado da ${g.b}`,
    ]);
    case "use_version": return L(lang, [`version ${g.n}`, `Version ${g.n}`, `la versión ${g.n}`, `a versão ${g.n}`]);
    case "describe_screen": return "";
    case "change_design": {
      const c = typeof g.change === "string" ? g.change.trim().replace(/[.!]+$/, "") : "";
      return L(lang, [c ? `a redraw with ${c}` : "a redraw", "eine neue Zeichnung", "un nuevo dibujo", "um novo desenho"]);
    }
    case "place_graphic": {
      if (g.artwork) return L(lang, ["a placement artwork", "ein Platzierungsmotiv", "un estampado colocado", "uma estampa localizada"]);
      const n = Number(g.count ?? 1), m = canonicalMotif(String(g.prompt ?? ""));
      const many = n > 1 ? `${["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n] ?? n} ${/s$/.test(m) ? m : /y$/.test(m) ? m.replace(/y$/, "ies") : `${m}s`}` : `a ${m}`;
      return L(lang, [many, n > 1 ? `${n} Motive` : "ein Motiv", n > 1 ? `${n} motivos` : "un motivo", n > 1 ? `${n} motivos` : "um motivo"]);
    }
    case "resize_graphic": case "move_graphic": case "rotate_graphic": case "remove_graphic": {
      const t = String(g.target ?? "") || L(lang, ["graphic", "Motiv", "motivo", "motivo"]);
      return L(lang, [`the ${t}`, `das ${t}`, `el ${t}`, `o ${t}`]);
    }
    default: return phrase(a, lang).replace(/[.!]+$/, "");
  }
}

const EDIT_ONLY = new Set(["recolor", "set_print", "set_size", "set_measurement", "undo", "add_piece", "remove_piece"]);

/** One step on its own, as an intention: "Opening the pattern.", "Selecting the sleeves." */
function single(a: Act, lang: Lang): string {
  const g = a.args ?? {};
  const seg = segment(a, lang);
  switch (a.name) {
    case "navigate": case "open_pack": case "factory_pack":
      return L(lang, [`Opening ${seg}.`, `Ich öffne ${seg}.`, `Abro ${seg}.`, `Abrindo ${seg}.`]);
    case "select_part":
      return L(lang, [`Selecting the ${part(g.part, "en")}.`, `Ich wähle ${part(g.part, "de")} aus.`, `Selecciono ${part(g.part, "es")}.`, `Selecionando ${part(g.part, "pt")}.`]);
    case "select_piece": {
      const p = String(g.id).replace(/_/g, " ");
      return L(lang, [`Selecting the ${p}.`, `Ich wähle ${p} aus.`, `Selecciono ${p}.`, `Selecionando ${p}.`]);
    }
    case "simulate": return g.on === false
      ? L(lang, ["Stopping the simulation.", "Ich stoppe die Simulation.", "Paro la simulación.", "Parando a simulação."])
      : L(lang, ["Running the simulation.", "Ich starte die Simulation.", "Inicio la simulación.", "Iniciando a simulação."]);
    case "render": return L(lang, ["Making a photoreal render.", "Ich mache ein Foto-Rendering.", "Hago un render fotorrealista.", "Fazendo uma renderização fotorrealista."]);
    case "comment": return L(lang, [`Adding ${seg}.`, `Ich setze ${seg}.`, `Añado ${seg}.`, `Adicionando ${seg}.`]);
    case "change_design": return L(lang, [`Starting ${seg}.`, `Ich starte ${seg}.`, `Empiezo ${seg}.`, `Iniciando ${seg}.`]);
    case "place_graphic": return L(lang, [`Adding ${seg}.`, `Ich füge ${seg} hinzu.`, `Añado ${seg}.`, `Adicionando ${seg}.`]);
    case "resize_graphic": return L(lang, [`Resizing ${seg}.`, `Ich ändere die Größe: ${seg}.`, `Cambio el tamaño: ${seg}.`, `Redimensionando ${seg}.`]);
    case "move_graphic": return L(lang, [`Moving ${seg}.`, `Ich verschiebe ${seg}.`, `Muevo ${seg}.`, `Movendo ${seg}.`]);
    case "rotate_graphic": return L(lang, [`Turning ${seg}.`, `Ich drehe ${seg}.`, `Giro ${seg}.`, `Girando ${seg}.`]);
    case "remove_graphic": return L(lang, [`Removing ${seg}.`, `Ich entferne ${seg}.`, `Quito ${seg}.`, `Removendo ${seg}.`]);
    case "use_version": return L(lang, [`Going back to ${seg}.`, `Zurück zu ${seg}.`, `Vuelvo a ${seg}.`, `Voltando para ${seg}.`]);
    case "compare_versions": case "sketch_view": case "shading": case "compare_size": case "avatar": case "pose":
      return L(lang, [`Showing ${seg}.`, `Ich zeige ${seg}.`, `Muestro ${seg}.`, `Mostrando ${seg}.`]);
    default: return "";
  }
}

/** The one sentence said when a plan starts. Empty when there is nothing to say yet (describe_screen speaks its result). */
export function planSentence(calls: Act[], lang: Lang): string {
  const acts = calls.filter((c) => c.name !== "say" && c.name !== "reply" && c.name !== "new_design");
  if (!acts.length) return "";
  if (acts.every((a) => EDIT_ONLY.has(a.name))) return confirmation({ acts }, lang);
  if (acts.length === 1 && acts[0].name === "describe_screen") return "";
  const parts = acts.map((a) => segment(a, lang)).filter(Boolean);
  if (!parts.length) return "";
  // "Opening the pattern." for one UI step; "Size L, then the 3D studio and the simulation." for several.
  if (acts.length === 1) return single(acts[0], lang) || `${cap(parts[0])}.`;
  const [first, ...rest] = parts;
  const last = rest.pop();
  const and = L(lang, ["and", "und", "y", "e"]);
  const then = L(lang, ["then", "dann", "luego", "depois"]);
  const tail = rest.length ? `${rest.join(", ")} ${and} ${last}` : last;
  return `${cap(first)}, ${then} ${tail}.`;
}

/** The plan card's line for one step. */
export function stepLabel(a: Act): string {
  const g = a.args ?? {};
  switch (a.name) {
    case "navigate": return `Open ${SCREEN_LABEL[String(g.screen)] ?? g.screen}`;
    case "simulate": return g.on === false ? "Stop simulation" : "Simulate";
    case "open_pack": case "factory_pack": return `Factory pack · ${langName(g.language, "en")}`;
    case "render": return "Photoreal render";
    case "select_part": return `Select ${part(g.part, "en")}`;
    case "select_piece": return `Select ${String(g.id).replace(/_/g, " ")}`;
    case "sketch_view": return g.view === "back" ? "Show the back" : "Show the front";
    case "shading": return g.mode === "strain" ? "Strain map" : "Fabric shading";
    case "compare_size": return g.size === "none" ? "End size compare" : `Compare with ${g.size}`;
    case "avatar": return `Avatar · ${g.body}`;
    case "pose": return `Pose · ${g.pose === "a" ? "A-pose" : g.pose === "down" ? "arms down" : "turn"}`;
    case "comment": return `Comment on ${part(g.part, "en")}: ${String(g.text)}`;
    case "compare_versions": return `Compare V${g.a} and V${g.b}`;
    case "use_version": return `Use V${g.n}`;
    case "describe_screen": return "Look at the screen";
    case "say": case "reply": return String(g.message ?? "");
    case "change_design": return `Redraw · ${String(g.change ?? "")}`;
    case "place_graphic": {
      if (g.artwork) return `Placement artwork · ${String(g.prompt ?? "")}`.slice(0, 90);
      const n = Number(g.count ?? 1);
      const m = canonicalMotif(String(g.prompt ?? ""));
      const where = typeof g.where === "string" && g.where ? "where you said" : humanPiece(String(g.pieceId ?? ""));
      return `Add ${n > 1 ? `${n} × ` : ""}${m} → ${where}`;
    }
    case "set_size": return `Size ${g.size}`;
    case "set_measurement": return `${String(g.name)} ${g.cm} cm`;
    case "recolor": return `${g.part === "all" ? "All" : cap(part(g.part, "en"))} ${String(g.colorName || g.color)}`;
    case "set_print": {
      const m = String(g.motif || "motif").trim();
      const what = g.type === "motif" ? (/\bprint$/i.test(m) ? m : `${m} print`) : String(g.type);
      if (typeof g.zone === "string" && g.zone) return `${what} · only ${g.zone.replace(/^(make|put|add|give|print)\s+/i, "").replace(/^only\s+/i, "").slice(0, 60)}`;
      return `${what} on ${g.part === "all" ? "all" : part(g.part, "en")}`;
    }
    case "undo": return Number(g.steps ?? 1) > 1 ? `Undo ${g.steps} steps` : "Undo";
    case "add_piece": return `Add ${String(g.type)}`;
    case "resize_graphic": return `Resize ${String(g.target || "graphic")} → ${g.widthCm ? `${g.widthCm} cm wide` : `×${Number(g.factor ?? 1.5).toFixed(2).replace(/\.?0+$/, "")}`}`;
    case "move_graphic": {
      const r = g.region as { pieceId?: string } | undefined;
      const unit = (v: unknown) => (g.steps ? (Math.abs(Number(v)) === 1 ? "" : ` ×${Math.abs(Number(v))}`) : ` ${Math.abs(Number(v))} cm`);
      const how = r ? `to the box (${humanPiece(String(r.pieceId))})` : g.to ? `to the ${g.to}` : [g.centre && "centre", g.dy && `${Number(g.dy) < 0 ? "up" : "down"}${unit(g.dy)}`, g.dx && `${Number(g.dx) < 0 ? "left" : "right"}${unit(g.dx)}`].filter(Boolean).join(", ");
      return `Move ${String(g.target || "graphic")} ${how}`;
    }
    case "rotate_graphic": return `Turn ${String(g.target || "graphic")} ${g.absolute ? "to " : ""}${g.deg}°`;
    case "remove_graphic": return `Remove ${String(g.target || "graphic")}`;
    case "remove_piece": return `Remove ${String(g.id).replace(/_/g, " ")}`;
    case "new_design": return "New design";
    default: return a.name;
  }
}

/** "Stopped after step 2." / "Step 3 failed: …" */
export const STOPPED: Tri = ["Stopped.", "Angehalten.", "Detenido.", "Parado."];
export const NOTHING_TO_UNDO: Tri = ["Nothing of that plan to undo.", "Von diesem Plan gibt es nichts rückgängig zu machen.", "No hay nada de ese plan que deshacer.", "Não há nada desse plano para desfazer."];
export const UNDONE_ALL: Tri = ["Undid the whole plan.", "Den ganzen Plan rückgängig gemacht.", "Deshice todo el plan.", "Desfiz o plano todo."];
export const QUEUED: Tri = ["Next, after this.", "Danach als Nächstes.", "Después de esto.", "Em seguida, depois disto."];
