// STUB (v2). The Edit loop subchat owns this file. The command bar (Brief, src/brief/submit.ts) calls
// routeText() once a design exists: "handled" = it was an edit and has been applied;
// "new-design" = it reads as a brand-new garment, so the bar calls runDesign(text) instead.
export type RouteResult = "handled" | "new-design";

export async function routeText(_text: string): Promise<RouteResult> {
  return "new-design";
}
