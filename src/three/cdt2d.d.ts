// cdt2d ships without types: constrained Delaunay triangulation of 2D points.
declare module "cdt2d" {
  interface Options { delaunay?: boolean; interior?: boolean; exterior?: boolean; infinity?: boolean }
  export default function cdt2d(
    points: [number, number][],
    edges?: [number, number][],
    options?: Options,
  ): [number, number, number][];
}
