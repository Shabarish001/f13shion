// f13shion's own icon set for the Glass UI: 24 px grid, 1.6 px strokes, square caps and mitred joins (the brand is
// sharp corners; only the orb is round). Every icon is decorative (aria-hidden): the button around it carries the
// accessible name and a tooltip.
import type { ReactNode } from "react";

function I({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="square" strokeLinejoin="miter">{children}</svg>
  );
}

/** Run the cloth simulation. */
export const IcPlay = () => <I><path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" /></I>;
/** Stop it. */
export const IcPause = () => <I><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none" /></I>;
/** Strain / fit map: a body outline with stress bands. */
export const IcStrain = () => <I><path d="M8 3.5h8l3 4-2.5 1.5V20.5h-9V9L5 7.5z" /><path d="M9 12.5c2-1.2 4-1.2 6 0M9 16c2-1.2 4-1.2 6 0" strokeLinecap="round" /></I>;
/** Fabric look: a woven square. */
export const IcFabric = () => <I><path d="M4 4h16v16H4z" /><path d="M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16" strokeWidth={1} /></I>;
/** Comment on the 3D: a square pin. */
export const IcComment = () => <I><path d="M4 4h16v12h-9l-4 4v-4H4z" /><path d="M8 8.5h8M8 11.5h5" /></I>;
/** Camera views. */
export const IcCamera = () => <I><path d="M3.5 7.5h4l1.5-2.5h6l1.5 2.5h4v12h-17z" /><path d="M12 10a3.3 3.3 0 1 1 0 6.6A3.3 3.3 0 0 1 12 10z" /></I>;
/** Scene: a backdrop sweep and a key light. */
export const IcScene = () => <I><path d="M3.5 20.5h17M5 20.5V8c0-2 1.5-3.5 3.5-3.5H20" /><path d="M14 8.5l3 3M17 8.5l-3 3" /></I>;
/** Runway: a figure walking forward. */
export const IcRunway = () => <I><path d="M12 3.5a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z" /><path d="M12 8.5v6l-3 6M12 14.5l3 6M8.5 11l3.5-2.5 3.5 2.5" /></I>;
/** Record a clip. */
export const IcRecord = () => <I><path d="M4 6.5h11v11H4zM15 10l5-3v10l-5-3" /></I>;
/** Swatches: three stacked fabric squares. */
export const IcSwatch = () => <I><path d="M3.5 9.5h9v11h-9z" /><path d="M8 9.5V5h8.5v11h-4" /><path d="M12.5 5V3.5h8V13h-4" /></I>;
/** More 3D tools: sliders. */
export const IcSliders = () => <I><path d="M4 7h16M4 12h16M4 17h16" strokeWidth={1.2} /><path d="M8 5v4M15 10v4M10 15v4" strokeWidth={2.4} /></I>;
/** Enter the immersive view. */
export const IcExpand = () => <I><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /></I>;
/** Leave it. */
export const IcCollapse = () => <I><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5" /></I>;
/** The pattern drawer: a pattern piece with its sewing line. */
export const IcPattern = () => <I><path d="M5 4.5h9l5 5v10H5z" /><path d="M8 8h5l3 3v5.5H8z" strokeDasharray="2 1.6" strokeWidth={1.1} /></I>;
/** The properties drawer. */
export const IcPanel = () => <I><path d="M3.5 4.5h17v15h-17zM14.5 4.5v15" /><path d="M16.5 8.5h2M16.5 11.5h2M16.5 14.5h2" /></I>;
/** AI photo. */
export const IcSpark = () => <I><path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z" /><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" strokeWidth={1.1} /></I>;
/** Turntable. */
export const IcTurn = () => <I><path d="M20 12a8 4 0 1 1-4-3.5" /><path d="M16.5 5.5l-.5 3 3 .5" /></I>;
/** The 3D view: an open cube. */
export const IcCube = () => <I><path d="M12 3.5l8 4.5v8l-8 4.5-8-4.5V8z" /><path d="M4 8l8 4.5L20 8M12 12.5v8" /></I>;
/** Wireframe: a triangle mesh. */
export const IcWire = () => <I><path d="M4 19.5L12 4.5l8 15z" /><path d="M8 12h8M12 4.5v15M8 12l4 7.5 4-7.5" strokeWidth={1.1} /></I>;
