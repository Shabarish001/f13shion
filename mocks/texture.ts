// Stand-in for B's pieceTexture(): a flat colour per piece with a 5 cm grid and the piece name,
// so C can see stretching on the 3D shirt. Replace with B's src/pattern/texture.ts when it lands.
import type { Piece, Spec, PartName } from "../src/contract";

const PART_OF: Record<string, PartName> = {
  front: "body", back: "body", yoke: "body", sleeve: "sleeve", cuff: "cuff",
  collar: "collar", collar_stand: "collar", pocket: "pocket", sleeve_placket: "placket",
};

export function mockPieceTexture(piece: Piece, spec: Spec, pxPerCm = 10): HTMLCanvasElement {
  const [x0, y0, x1, y1] = piece.bbox;
  const c = document.createElement("canvas");
  c.width = Math.ceil((x1 - x0) * pxPerCm);
  c.height = Math.ceil((y1 - y0) * pxPerCm);
  const g = c.getContext("2d")!;
  g.fillStyle = spec.colors[PART_OF[piece.pattern] ?? "body"] ?? "#cccccc";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(0,0,0,0.25)";
  g.lineWidth = 1;
  for (let x = Math.ceil(x0 / 5) * 5; x <= x1; x += 5) {
    g.beginPath(); g.moveTo((x - x0) * pxPerCm, 0); g.lineTo((x - x0) * pxPerCm, c.height); g.stroke();
  }
  for (let y = Math.ceil(y0 / 5) * 5; y <= y1; y += 5) {
    g.beginPath(); g.moveTo(0, (y - y0) * pxPerCm); g.lineTo(c.width, (y - y0) * pxPerCm); g.stroke();
  }
  g.fillStyle = "rgba(0,0,0,0.6)";
  g.font = `${2 * pxPerCm}px sans-serif`;
  g.fillText(piece.id, 1 * pxPerCm, 3 * pxPerCm);
  return c;
}
// Texture coordinates for a vertex (x, y) in cm: u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0).
