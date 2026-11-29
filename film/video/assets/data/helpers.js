// Shared drawing helpers for the scenes (deterministic; no randomness, no time).
window.F13 = (function () {
  const P = window.F13_PATTERN;
  // pattern points are cm with y up from the hem; SVG wants y down.
  function path(points, s, ox, oy) {
    return points.map((p, i) => (i ? "L" : "M") + (ox + p[0] * s).toFixed(1) + " " + (oy - p[1] * s).toFixed(1)).join(" ") + " Z";
  }
  function lerpPts(a, b, t) { return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]); }
  // edges of a body piece (index ranges into the outline): 0 hem-left, 1 hem-right, 2 armhole top right, 3.. top, last top-left
  function bodyEdges(pts, p) {
    const W = p.HALF_W, arm = p.LEN - p.ARM, n = pts.length;
    return {
      hem: [[-W, 0], [W, 0]],
      sideR: [[W, 0], [W, arm]], sideL: [[-W, arm], [-W, 0]],
      armR: [[W, arm], [W, p.LEN]], armL: [[-W, p.LEN], [-W, arm]],
      shoulderR: [[W, p.LEN], [p.NECK_W, p.LEN + p.RISE]], shoulderL: [[-p.NECK_W, p.LEN + p.RISE], [-W, p.LEN]],
    };
  }
  function seg(e, s, ox, oy) { return "M" + (ox + e[0][0] * s).toFixed(1) + " " + (oy - e[0][1] * s).toFixed(1) + " L" + (ox + e[1][0] * s).toFixed(1) + " " + (oy - e[1][1] * s).toFixed(1); }
  // the clean front flat sketch (viewBox 0 0 760 540), drawn from the pattern numbers at 6 px/cm
  const FLAT = {
    outline: "M320 50 L194 68 L64 143 L128 253 L194 206 L194 488 L566 488 L566 206 L632 253 L696 143 L566 68 L440 50 Q380 104 320 50 Z",
    neckRib: "M320 50 Q380 104 440 50 M330 52 Q380 92 430 52",
    backNeck: "M320 50 Q380 62 440 50",
    seams: "M194 68 L194 206 M566 68 L566 206 M200 476 L560 476 M76 160 L134 243 M684 160 L626 243",
    centre: "M380 104 L380 488",
    print: { cx: 440, cy: 143, r: 27 },
  };
  return { P, path, lerpPts, bodyEdges, seg, FLAT };
})();
