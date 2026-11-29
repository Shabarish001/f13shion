import { graphicCommand, regionCommand } from "./intent";
const cases: [string, boolean, unknown][] = [
  ["make the logo bigger", false, [{ op: "resize", factor: 1.5 }]],
  ["bigger", true, [{ op: "resize", factor: 1.5 }]],
  ["much bigger", true, [{ op: "resize", factor: 2 }]],
  ["make them bigger", true, [{ op: "resize", factor: 1.5 }]],
  ["move them right", true, [{ op: "move", dx: 1, dy: 0, steps: true }]],
  ["move them to the right and make it bigger", true, [{ op: "move", dx: 1, dy: 0, steps: true }, { op: "resize", factor: 1.5 }]],
  ["twice as big", true, [{ op: "resize", factor: 2 }]],
  ["8 cm wide", true, [{ op: "resize", widthCm: 8 }]],
  ["make it 8 cm wide", true, [{ op: "resize", widthCm: 8 }]],
  ["move it up 2 cm", true, [{ op: "move", dx: 0, dy: -2 }]],
  ["move the logo up 2 cm", false, [{ op: "move", dx: 0, dy: -2 }]],
  ["centre it on the chest", true, [{ op: "move", to: "chest", centre: true }]],
  ["move it to the left sleeve", true, [{ op: "move", to: "left sleeve" }]],
  ["remove the logo", false, [{ op: "remove" }]],
  ["make the bee smaller", false, [{ op: "resize", factor: 0.67 }]],
  ["rotate it 15 degrees", true, [{ op: "rotate", deg: 15 }]],
  ["mach das Logo größer", false, [{ op: "resize", factor: 1.5 }]],
  ["das Logo 2 cm nach oben", false, [{ op: "move", dx: 0, dy: -2 }]],
  ["haz el logo más pequeño", false, [{ op: "resize", factor: 0.67 }]],
  ["make it navy", true, null],
  ["make the sleeves red", true, null],
  ["make it size L", true, null],
  ["a bit smaller", true, [{ op: "resize", factor: 0.83 }]],
];
let bad = 0;
for (const [t, inPlay, want] of cases) {
  const got = graphicCommand(t, ["bee", "logo"], inPlay)?.ops ?? null;
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", t, "->", JSON.stringify(got));
}
for (const t of ["put the logo here", "a small bee here", "make this area navy", "add a pocket here", "put it here", "das Logo hierhin", "pon una estrella aquí", "navy"]) {
  console.log("region", JSON.stringify(t), "->", JSON.stringify(regionCommand(t, "left chest")));
}
process.exit(bad ? 1 : 0);
