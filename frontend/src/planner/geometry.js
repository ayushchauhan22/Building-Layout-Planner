// Shared 2D geometry used by the 2D canvas, the 3D scene and the placement validation.
// Points are [x, y] arrays in metres. On the site, "y" is the site's z axis (down on screen).
// Rotation follows the SVG convention: positive degrees turn clockwise on screen.

export const OVERLAP_EPS = 1e-6; // metres of penetration that still counts as "touching"

export const toRad = (deg) => (deg * Math.PI) / 180;
export const toDeg = (rad) => (rad * 180) / Math.PI;

export function normalizeAngle(deg) {
  return ((deg % 360) + 360) % 360;
}

export function rotatePoint([x, y], deg) {
  const r = toRad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [x * c - y * s, x * s + y * c];
}

/** Rotates a local polygon around its origin, then moves it to (x, z). */
export function transformPolygon(poly, { x = 0, z = 0, rotation = 0 }) {
  return poly.map((p) => {
    const [rx, ry] = rotation ? rotatePoint(p, rotation) : p;
    return [rx + x, ry + z];
  });
}

export function signedArea(poly) {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export const polygonArea = (poly) => Math.abs(signedArea(poly));

export function bbox(points) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of points) {
    if (x < x1) x1 = x;
    if (y < y1) y1 = y;
    if (x > x2) x2 = x;
    if (y > y2) y2 = y;
  }
  return { x1, y1, x2, y2, w: x2 - x1, l: y2 - y1 };
}

export function bboxesTouch(a, b, margin = 0) {
  return a.x1 - margin <= b.x2 && b.x1 - margin <= a.x2 && a.y1 - margin <= b.y2 && b.y1 - margin <= a.y2;
}

export function rectPolygon(x, y, w, l) {
  return [[x, y], [x + w, y], [x + w, y + l], [x, y + l]];
}

/** Ray casting. Points exactly on the boundary may count either way. */
export function pointInPolygon([px, py], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function pointInTriangleStrict(p, a, b, c) {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  return d1 > 1e-12 && d2 > 1e-12 && d3 > 1e-12;
}

const sameVertex = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

/**
 * Ear-clipping triangulation of a simple polygon (convex or concave, any winding).
 * Returns triangles as [[p, q, r], ...]. Needed so concave footprints (L, U shapes) can be tested exactly.
 */
export function triangulate(polygon) {
  let pts = polygon.map((p) => [p[0], p[1]]);
  // drop repeated points
  pts = pts.filter((p, i) => !sameVertex(p, pts[(i + 1) % pts.length]));
  if (pts.length < 3) return [];
  if (signedArea(pts) < 0) pts.reverse(); // make it counter-clockwise (in the y-up sense of the formula)

  const triangles = [];
  let guard = pts.length * pts.length + 10;
  while (pts.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i + pts.length - 1) % pts.length];
      const cur = pts[i];
      const next = pts[(i + 1) % pts.length];
      const turn = cross(prev, cur, next);
      if (Math.abs(turn) < 1e-12) {
        // collinear vertex: remove without producing a triangle
        pts.splice(i, 1);
        clipped = true;
        break;
      }
      if (turn < 0) continue; // reflex vertex cannot be an ear
      const containsOther = pts.some(
        (q) => q !== prev && q !== cur && q !== next && !sameVertex(q, prev) && !sameVertex(q, cur) &&
          !sameVertex(q, next) && pointInTriangleStrict(q, prev, cur, next)
      );
      if (containsOther) continue;
      triangles.push([prev, cur, next]);
      pts.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // numerically degenerate polygon: clip anything so we always terminate
      triangles.push([pts[pts.length - 1], pts[0], pts[1]]);
      pts.splice(0, 1);
    }
  }
  if (pts.length === 3 && Math.abs(cross(pts[0], pts[1], pts[2])) > 1e-12) triangles.push([pts[0], pts[1], pts[2]]);
  return triangles;
}

function projectTriangle(t, nx, ny) {
  let min = Infinity, max = -Infinity;
  for (const [x, y] of t) {
    const v = x * nx + y * ny;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

/** Separating-axis test. Triangles that only touch along an edge or corner do NOT overlap. */
export function trianglesOverlap(t1, t2, eps = OVERLAP_EPS) {
  for (const t of [t1, t2]) {
    for (let i = 0; i < 3; i++) {
      const [x1, y1] = t[i];
      const [x2, y2] = t[(i + 1) % 3];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len === 0) continue;
      const nx = -(y2 - y1) / len;
      const ny = (x2 - x1) / len;
      const [min1, max1] = projectTriangle(t1, nx, ny);
      const [min2, max2] = projectTriangle(t2, nx, ny);
      if (max1 <= min2 + eps || max2 <= min1 + eps) return false;
    }
  }
  return true;
}

const trianglesOf = (piece) => piece.tris || (piece.tris = triangulate(piece.poly));

/** A piece is { poly: [[x,y]...], tris?: triangles }. Overlap of interiors, not mere touching. */
export function piecesOverlap(a, b) {
  if (!bboxesTouch(a.box || (a.box = bbox(a.poly)), b.box || (b.box = bbox(b.poly)))) return false;
  const ta = trianglesOf(a);
  const tb = trianglesOf(b);
  for (const t1 of ta) {
    for (const t2 of tb) {
      if (trianglesOverlap(t1, t2)) return true;
    }
  }
  return false;
}

export function segmentDistance(a1, a2, b1, b2) {
  if (segmentsIntersectProper(a1, a2, b1, b2)) return 0;
  return Math.min(
    pointSegmentDistance(a1, b1, b2), pointSegmentDistance(a2, b1, b2),
    pointSegmentDistance(b1, a1, a2), pointSegmentDistance(b2, a1, a2)
  );
}

export function nearestPointOnSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return [a[0] + t * dx, a[1] + t * dy];
}

export function pointSegmentDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Smallest distance between the outlines of two polygons (0 when they cross or touch). */
export function polygonDistance(a, b) {
  if (pointInPolygon(a[0], b) || pointInPolygon(b[0], a)) return 0; // one inside the other
  let best = Infinity;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      best = Math.min(best, segmentDistance(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]));
      if (best === 0) return 0;
    }
  }
  return best;
}

export function segmentsIntersectProper(p1, p2, p3, p4) {
  const d1 = cross(p3, p4, p1);
  const d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3);
  const d4 = cross(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** True when the polygon's edges cross each other (used by the floor-plan editor to reject bad outlines). */
export function polygonSelfIntersects(poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsIntersectProper(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Angle in degrees from `center` to `point` in the SVG convention (0 = +x, clockwise positive). */
export function angleFrom(center, point) {
  return toDeg(Math.atan2(point[1] - center[1], point[0] - center[0]));
}

export function snapAngle(deg, step) {
  return normalizeAngle(Math.round(deg / step) * step);
}
