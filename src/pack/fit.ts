// The fit report, shared by the 3D studio (src/ar/FitReport.tsx, which measures it) and the pack's "Fit approval"
// page (FitPage.tsx, which prints it): its words, the requests F13 draws as bar charts, and where it is kept. A report
// belongs to one design and size (its signature); the pack never prints one measured on another design.
import type { Piece, Size, Spec } from "../contract";

export const ZONES = ["chest", "waist", "hip", "hem"] as const;
export type ZoneKey = (typeof ZONES)[number];
/** One zone of the body: how far the cloth stands off it on average (cm), how much the cloth stretches across (%). */
export interface Zone { key: ZoneKey; roomCm: number; stretchPct: number | null }

export interface FitReport {
  signature: string;
  garment: string;
  size: Size;
  body: "man" | "woman";
  /** The model's girths as measured on it (cm). */
  girths: Partial<Record<"chest" | "waist" | "hip", number>>;
  zones: Zone[];
  /** The same garment in S, M and L on this same body, when compared. */
  sizes?: Partial<Record<Size, Zone[]>>;
  at: string;
}

export const COMPARED: Size[] = ["S", "M", "L"];

export const WORDS = {
  title: "Fit approval", room: "Room between garment and body", stretch: "Fabric stretch", zone: "Zone",
  chest: "Chest", bust: "Bust", waist: "Waist", hip: "Hip", hem: "Hem",
  roomUnit: "Room (cm)", stretchUnit: "Stretch (%)", size: "Size", model: "Body model (cm)",
  measured: "Measured on the 3D drape.",
  how: "Room: average distance between cloth and body around each line. Stretch: across the body, where the cloth pulls most. A dash: the garment does not cover that line.",
  approved: "Approved by", date: "Date", comments: "Comments",
  none: "No fit report for this design and size yet. Open the 3D studio and press Fit report.",
} as const;
export type Word = keyof typeof WORDS;
export const WORD_KEYS = Object.keys(WORDS) as Word[];

export const zoneWord = (key: ZoneKey, body: FitReport["body"]): Word => (key === "chest" && body === "woman" ? "bust" : key);

/** The design and size a report was measured on: any change to the cloth's shape or fabric gives another. */
export function signatureOf(spec: Spec, size: string, pieces: Piece[]): string {
  const shape = pieces.map((p) => `${p.id}:${p.outline.length}:${Math.round(p.outline.reduce((a, [x, y]) => a + x * 3 + y, 0))}`).sort().join(",");
  let h = 5381;
  for (const c of shape) h = ((h << 5) + h + c.charCodeAt(0)) | 0;
  return `${spec.garment}|${spec.fabric}|${size}|${(h >>> 0).toString(36)}`;
}

const KEY = "f13shion.fit";
const KEEP = 8;

function all(): FitReport[] {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? "[]") as FitReport[];
    return Array.isArray(j) ? j.filter((r) => r && Array.isArray(r.zones)) : [];
  } catch { return []; }
}
export const loadReport = (signature: string) => all().find((r) => r.signature === signature) ?? null;
export function saveReport(report: FitReport) {
  try { localStorage.setItem(KEY, JSON.stringify([report, ...all().filter((r) => r.signature !== report.signature)].slice(0, KEEP))); }
  catch { /* private browsing: the report lives on this page only */ }
}

// ---------- F13 requests (F13 does not translate charts, so the words arrive translated) ----------

const quote = (s: string) => s.replace(/["\n\r]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/** The two bar charts of a report: room and stretch by zone; grouped by size when sizes were compared. */
export function chartRequests(report: FitReport, w: (key: Word) => string): { room: string; stretch: string | null } {
  const name = (z: ZoneKey) => quote(w(zoneWord(z, report.body)));
  const compared = report.sizes ? COMPARED.filter((s) => report.sizes![s]?.length) : [];
  const build = (title: Word, unit: string, value: (z: Zone) => number | null) => {
    if (compared.length > 1) {
      const groups = ZONES.flatMap((key) => {
        const bars = compared.map((s) => [s, report.sizes![s]!.find((z) => z.key === key)] as const)
          .flatMap(([s, z]) => (z && value(z) !== null ? [`${s} ${value(z)}`] : []));
        return bars.length === compared.length ? [`${name(key)}: ${bars.join(", ")}`] : [];   // only zones every size covers
      });
      return groups.length ? `grouped bar chart titled "${quote(w(title))}" in ${unit}, by zone and size ${compared.join(", ")}: ${groups.join("; ")}` : null;
    }
    const bars = report.zones.flatMap((z) => (value(z) === null ? [] : [`${name(z.key)} ${value(z)}`]));
    return bars.length ? `bar chart titled "${quote(w(title))}" in ${unit}, zones in this order: ${bars.join(", ")}` : null;
  };
  return {
    room: build("room", "centimetres", (z) => z.roomCm) ?? "",
    stretch: build("stretch", "percent", (z) => z.stretchPct),
  };
}
