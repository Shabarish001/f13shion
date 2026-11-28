// Checks and prepares a file for runImport(): SVG, PNG, JPEG, WEBP, and HEIC/HEIF when this browser can decode it.
// Huge photos are scaled down and HEIC is converted to JPEG, so the upload is small and the server can read it.

export const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml,image/heic,image/heif,.svg,.heic,.heif";
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_SIDE = 2048;

export class ImportError extends Error {}

type Kind = "svg" | "raster" | "heic";

function kindOf(file: File): Kind | null {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  if (type === "image/svg+xml" || name.endsWith(".svg")) return "svg";
  if (type === "image/heic" || type === "image/heif" || /\.(heic|heif)$/.test(name)) return "heic";
  if (["image/png", "image/jpeg", "image/webp"].includes(type) || /\.(png|jpe?g|webp)$/.test(name)) return "raster";
  return null;
}

function describe(file: File) {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toUpperCase() : "";
  return ext ? `${ext} files` : file.type || "That file type";
}

/** Throws ImportError with a message for the user; resolves the file to hand to runImport. */
export async function checkImportFile(file: File): Promise<File> {
  const kind = kindOf(file);
  if (!kind)
    throw new ImportError(`${describe(file)} can't be imported. Use a sketch or photo as SVG, PNG, JPEG, WEBP or HEIC.`);
  if (file.size === 0) throw new ImportError(`"${file.name}" is empty.`);
  if (file.size > MAX_BYTES) throw new ImportError(`"${file.name}" is over 25 MB. Use a smaller image.`);

  if (kind === "svg") {
    const text = await file.text();
    if (!/<svg[\s>]/i.test(text)) throw new ImportError(`"${file.name}" isn't a valid SVG drawing.`);
    return file.type ? file : new File([text], file.name, { type: "image/svg+xml" });
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImportError(
      kind === "heic"
        ? "This browser can't open HEIC photos. Export the photo as JPEG or PNG and try again."
        : `"${file.name}" couldn't be opened as an image. It may be damaged.`,
    );
  }
  const { width, height } = bitmap;
  if (kind === "raster" && Math.max(width, height) <= MAX_SIDE) { bitmap.close(); return file; }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff"; // transparent PNGs become white, not black, as JPEG
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const keepPng = file.type === "image/png";
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, keepPng ? "image/png" : "image/jpeg", 0.9));
  if (!blob) throw new ImportError(`"${file.name}" couldn't be prepared for import.`);
  const base = file.name.replace(/\.[^.]+$/, "") || "import";
  return new File([blob], `${base}.${keepPng ? "png" : "jpg"}`, { type: blob.type });
}

/** Pasted SVG markup (copied from Illustrator, Figma, a code editor) as a file, or null. */
export function svgFromText(text: string): File | null {
  const t = text.trim();
  if (!/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(t) || !/<\/svg>\s*$/i.test(t)) return null;
  return new File([t], "pasted.svg", { type: "image/svg+xml" });
}
