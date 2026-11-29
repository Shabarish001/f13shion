// Print fills for the sketch (SVG <pattern>) and colour helpers.
import type { PartName, Print } from "../contract";
import { svgAspect, svgDataUrl } from "../pattern/look";

/** Sketch pixels per cm: an F13 shirt is ~1024 px across for ~120 cm sleeve to sleeve. */
export const PX_PER_CM = 8;

export const patternId = (part: PartName) => `f13-print-${part}`;

export function defaultPrint(type: Print["type"], base: string): Print {
  const accent = contrast(base);
  return { type, colors: [base, accent], widthCm: type === "stripes" ? 0.8 : type === "check" ? 2 : 0.6 };
}

const SAFE_HEX = /^#[0-9a-fA-F]{3,8}$/;
const safeHex = (c: unknown, fallback = "#ffffff") => (typeof c === "string" && SAFE_HEX.test(c.trim()) ? c.trim() : fallback);

/** One <pattern> element (as a string) for a part's print. */
export function patternSvg(part: PartName, p: Print): string {
  const a = safeHex(p.colors?.[0], "#ffffff");
  const b = safeHex(p.colors?.[1], contrast(a));
  const widthCm = Number.isFinite(p.widthCm) ? Math.min(50, Math.max(0.1, p.widthCm)) : 1;
  const w = Math.max(2, widthCm * PX_PER_CM);
  const id = patternId(part);
  switch (p.type) {
    case "stripes":
      return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w * 2}" height="${w * 2}">`
        + `<rect width="${w * 2}" height="${w * 2}" fill="${a}"/><rect width="${w * 0.6}" height="${w * 2}" fill="${b}"/></pattern>`;
    case "check":
      return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w * 2}" height="${w * 2}">`
        + `<rect width="${w * 2}" height="${w * 2}" fill="${a}"/>`
        + `<rect width="${w}" height="${w * 2}" fill="${b}" opacity=".45"/><rect width="${w * 2}" height="${w}" fill="${b}" opacity=".45"/></pattern>`;
    case "dots":
      return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w * 3}" height="${w * 3}">`
        + `<rect width="${w * 3}" height="${w * 3}" fill="${a}"/><circle cx="${w * 1.5}" cy="${w * 1.5}" r="${w / 2}" fill="${b}"/></pattern>`;
    case "f13": {
      // F13's own repeat tile, as a vector image, over the part's colour (B, contract v2.4)
      const h = w / (svgAspect(p.svg ?? "") || 1);
      return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="${h}">`
        + `<rect width="${w}" height="${h}" fill="${a}"/>`
        + (p.svg ? `<image href="${svgDataUrl(p.svg)}" width="${w}" height="${h}" preserveAspectRatio="none"/>` : "") + `</pattern>`;
    }
  }
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

export function rgbToHex([r, g, b]: number[]): string {
  return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

export function colorDistance(a: string, b: string): number {
  const x = hexToRgb(a), y = hexToRgb(b);
  if (!x || !y) return Infinity;
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** White or navy, whichever reads better on `hex`. */
export function contrast(hex: string): string {
  const c = hexToRgb(hex) ?? [255, 255, 255];
  const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return lum > 150 ? "#1f2a44" : "#ffffff";
}

export const SWATCHES = ["#d62828", "#1f2a44", "#9dbdeb", "#ffffff", "#111111", "#2a9d8f", "#f4a261", "#e9c46a", "#b5838d"];
