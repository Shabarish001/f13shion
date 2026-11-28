// Stand-in for A's voice and command router: one button per command, calling the store actions
// directly. B and C put this on their dev pages; A's router later calls the very same actions.
import type { Commands } from "../src/contract";

export function MockCommandBar({ actions }: { actions: Partial<Commands> }) {
  const run = (name: keyof Commands, ...args: unknown[]) => {
    const fn = actions[name] as ((...a: unknown[]) => unknown) | undefined;
    if (!fn) return console.warn(`command ${name} not wired yet`);
    console.info("command", name, args);
    fn(...args);
  };
  const btn = (label: string, name: keyof Commands, ...args: unknown[]) => (
    <button key={label} onClick={() => run(name, ...args)}>{label}</button>
  );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 8 }}>
      {btn("Size M", "set_size", "M")}
      {btn("Size L", "set_size", "L")}
      {btn("Neck 41 cm", "set_measurement", "neck", 41)}
      {btn("Sleeve 66 cm", "set_measurement", "sleeve", 66)}
      {btn("Add pocket", "add_piece", "pocket")}
      {btn("Remove pocket", "remove_piece", "pocket")}
      {btn("Sleeve red", "recolor", "sleeve", "#d94b4b")}
      {btn("Bee on chest", "place_graphic", "a small embroidered bee", "front_left")}
      {btn("Mandarin collar", "change_design", "mandarin collar, no pocket")}
      {btn("Render", "render")}
      {btn("Factory pack (pt)", "factory_pack", "pt")}
    </div>
  );
}
