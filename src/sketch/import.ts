// Import the user's own sketch.
//   SVG   -> sanitised and indexed as-is (source "import"); Gemini vision reads a rasterised copy for the brief.
//   image -> (PNG, JPEG, WEBP, GIF, HEIC if the browser decodes it) Gemini vision describes the garment,
//            then F13 redraws it as a clean, editable vector. The original stays visible next to the redraw.
// Two server calls (read, then redraw) so the progress label tells the truth about what is happening.
import DOMPurify from "dompurify";
import type { Garment, Sketch } from "../contract";
import { postDraw, toSketch } from "./generate";
import { indexParts } from "./indexParts";
import { requestFor } from "./request";
import { setOriginal, setSketchUi, sketchUi } from "./state";
import { store } from "../store";

const shorten = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export interface ImportResult { sketch: Sketch; brief: string }

interface ReadResponse { brief: string; garment: Garment | null; description: string; confidence: number; visionMs: number; visionModel: string }

const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif|heic|heif|avif|bmp)$/;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|heic|heif|avif|bmp)$/i;
const MAX_FILE = 25 * 1024 * 1024;
const MAX_SIDE = 1600;

export const ACCEPT = ".svg,.png,.jpg,.jpeg,.webp,.gif,.heic,.heif,image/svg+xml,image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif";

export function isSvgFile(f: File) { return f.type === "image/svg+xml" || /\.svg$/i.test(f.name); }
export function isImageFile(f: File) { return IMAGE_TYPES.test(f.type) || IMAGE_EXT.test(f.name); }

export async function importSketch(file: File): Promise<ImportResult> {
  if (file.size > MAX_FILE) throw new Error("That file is too large. Use an image under 25 MB.");
  try {
    if (isSvgFile(file)) return await importSvg(file);
    if (isImageFile(file)) return await importImage(file);
  } finally {
    setSketchUi({ stage: null });
  }
  throw new Error(`Can't import "${file.name}". Use a PNG, JPEG, WEBP, HEIC or SVG file.`);
}

// ---------- images ----------

async function importImage(file: File): Promise<ImportResult> {
  setSketchUi({ stage: "Opening your image…" });
  const { dataUrl, previewUrl } = await toJpeg(file);
  setSketchUi({ stage: "Reading your sketch…" });
  const read = await readGarment(dataUrl);
  // Show what was read right away: the redraw takes another 15-30 s.
  store().setBrief(read.brief);
  setSketchUi({ stage: `Read it as “${shorten(read.brief)}”. Redrawing it as a clean vector…` });
  const r = await postDraw({ request: requestFor(read.description, "front") });
  setOriginal({ url: previewUrl, name: file.name, kind: "image" });
  setSketchUi({ view: "front", back: null, backError: null, garment: read.garment ?? r.garment, importDescription: read.description });
  return { sketch: toSketch({ ...r, garment: read.garment ?? r.garment }, "import"), brief: read.brief };
}

/** Decode any image the browser can, downscale to MAX_SIDE, and re-encode as JPEG on white. */
async function toJpeg(file: File): Promise<{ dataUrl: string; previewUrl: string }> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error(/hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type)
      ? "This browser can't open HEIC photos. Export it as JPEG (or use Safari) and try again."
      : `Can't open "${file.name}" as an image.`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  return { dataUrl, previewUrl: blob ? URL.createObjectURL(blob) : dataUrl };
}

async function readGarment(dataUrl: string): Promise<ReadResponse> {
  let res: Response;
  try {
    res = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: dataUrl, redraw: false }),
    });
  } catch {
    throw new Error("Can't reach the server. Is `npm run dev` running?");
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Couldn't read that image (${res.status}).`);
  return j as ReadResponse;
}

// ---------- SVG ----------

const DRAWABLE = new Set(["g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "use", "text"]);
const AUTO_ID = /^(path|g|rect|circle|ellipse|polygon|polyline|line|layer|svg|group|shape|use|text|tspan|_?x?\d)[-_\d]*$/i;

/** A human name for an element from its label, title, data-name or a meaningful id. */
function nameOf(el: Element): string | null {
  const label = el.getAttribute("data-name") ?? el.getAttribute("aria-label")
    ?? el.querySelector(":scope > title")?.textContent;
  if (label?.trim()) return label.trim();
  const id = el.getAttribute("data-orig-id") ?? el.getAttribute("id");
  if (id && !AUTO_ID.test(id) && !/^component-\d+$/.test(id)) return id.replace(/[_-]+/g, " ").trim();
  const cls = el.getAttribute("class");
  if (cls && !/^(st|cls|fil|str)\d*/.test(cls)) return cls.split(/\s+/)[0].replace(/[_-]+/g, " ");
  return null;
}

/**
 * Make any SVG look like an F13 drawing to the indexer: every top-level drawable becomes <g id="component-N">
 * with an HTML comment naming it (when it has a name). F13 SVGs (already component groups) pass through.
 */
export function normaliseSvg(raw: string): string {
  // Keep Inkscape / Illustrator layer names: DOMPurify drops namespaced attributes, data-name survives.
  // Ids are copied too, because DOMPurify drops ids that clash with DOM names ("body", "title", "forms").
  const named = raw
    .replace(/\b(?:inkscape:label|sodipodi:label)=/g, "data-name=")
    .replace(/(<[a-zA-Z][^>]*?)\sid="([^"]*)"/g, '$1 id="$2" data-orig-id="$2"');
  const clean = DOMPurify.sanitize(named, { USE_PROFILES: { svg: true, svgFilters: true } });
  if (/<g\b[^>]*\bid="component-\d+"/.test(clean)) return clean;
  // DOMPurify returns HTML-serialised markup, so parse it leniently as HTML and serialise back as XML.
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${clean}`, "text/html");
  const svg = doc.querySelector("svg");
  if (!svg) throw new Error("That SVG file can't be read.");
  // Descend through single wrapper groups (Illustrator / Inkscape layers) to the real parts.
  let root: Element = svg;
  for (;;) {
    const kids = [...root.children].filter((c) => DRAWABLE.has(c.localName));
    if (kids.length === 1 && kids[0].localName === "g") root = kids[0];
    else break;
  }
  let n = 0;
  for (const el of [...root.children]) {
    if (!DRAWABLE.has(el.localName)) continue;
    let g = el;
    if (el.localName !== "g") {
      g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
      el.replaceWith(g);
      g.appendChild(el);
    }
    const name = nameOf(el) ?? (g !== el ? null : nameOf(g));
    g.setAttribute("id", `component-${++n}`);
    g.removeAttribute("data-orig-id");
    if (name) g.insertBefore(doc.createComment(name.replace(/--/g, "-")), g.firstChild);
  }
  if (!svg.getAttribute("viewBox")) {
    const w = parseFloat(svg.getAttribute("width") ?? ""), h = parseFloat(svg.getAttribute("height") ?? "");
    if (w && h) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  }
  if (n === 0) throw new Error("That SVG has no shapes to work with.");
  return new XMLSerializer().serializeToString(svg);
}

async function importSvg(file: File): Promise<ImportResult> {
  setSketchUi({ stage: "Opening your SVG…" });
  const svg = normaliseSvg(await file.text());
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  setSketchUi({ stage: "Reading your sketch…" });
  let brief: string, garment: Garment | null = null, description: string | null = null;
  try {
    const read = await readGarment(await rasterise(url));
    brief = read.brief;
    garment = read.garment;
    description = read.description;
  } catch {
    // The drawing itself still imports; describe it from its part names so the spec has something to go on.
    const names = Object.keys(indexParts(svg));
    brief = `Imported garment sketch${names.length ? ` with ${names.join(", ")}` : ""}`;
  }
  setOriginal({ url, name: file.name, kind: "svg" });
  setSketchUi({ view: "front", back: null, backError: null, garment, importDescription: description });
  return { sketch: { svg, parts: indexParts(svg, garment), source: "import" }, brief };
}

/** An SVG (object URL) as a PNG data URL on white, for Gemini vision. */
async function rasterise(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
  const scale = Math.min(2, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

/**
 * Redraw an imported SVG with F13, from what Gemini read in it: an unlabelled line drawing becomes a clean,
 * part-by-part editable vector (with a back view). The user's original stays visible.
 */
export async function redrawImported(): Promise<Sketch> {
  const { importDescription, garment } = sketchUi();
  if (!importDescription) throw new Error("Nothing to redraw: this sketch wasn't read on import.");
  setSketchUi({ stage: "Redrawing it as a clean vector…" });
  try {
    const r = await postDraw({ request: requestFor(importDescription, "front") });
    setSketchUi({ view: "front", back: null, backError: null });
    return toSketch({ ...r, garment: garment ?? r.garment }, "import");
  } finally {
    setSketchUi({ stage: null });
  }
}
