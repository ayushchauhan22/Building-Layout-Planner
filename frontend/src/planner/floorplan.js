// Conversions between the image (pixels) and the template geometry (metres) plus editing helpers.
import { bbox, pointSegmentDistance, polygonArea, polygonSelfIntersects } from "./geometry";

export const MIN_CALIBRATION_PX = 20;
export const MIN_REAL_LENGTH = 0.5; // metres
export const MAX_REAL_LENGTH = 200;

/** Metres per pixel from a calibration line and the length the user typed. Returns { scale } or { error }. */
export function computeScale(p1, p2, realLength) {
  if (!p1 || !p2) return { error: "Draw the calibration line on the image first." };
  const pixels = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  if (pixels < MIN_CALIBRATION_PX) return { error: `The line is too short. Draw it at least ${MIN_CALIBRATION_PX} pixels long.` };
  const length = Number(realLength);
  if (!Number.isFinite(length) || length <= 0) return { error: "Enter the real length of the line in metres." };
  if (length < MIN_REAL_LENGTH || length > MAX_REAL_LENGTH) return { error: `The length must be between ${MIN_REAL_LENGTH} and ${MAX_REAL_LENGTH} m.` };
  return { scale: length / pixels };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Pixel geometry -> metre geometry whose bounding box starts at (0, 0).
 * Also returns originPx (where that corner was in the image) so the geometry can be edited over the image again.
 */
export function toMeterGeometry({ outline, walls }, scale) {
  const box = bbox(outline);
  const origin = [box.x1, box.y1];
  return {
    outline: outline.map(([x, y]) => [r3((x - origin[0]) * scale), r3((y - origin[1]) * scale)]),
    walls: walls.map(([x1, y1, x2, y2]) => [
      r3((x1 - origin[0]) * scale), r3((y1 - origin[1]) * scale), r3((x2 - origin[0]) * scale), r3((y2 - origin[1]) * scale),
    ]),
    originPx: origin,
  };
}

/** Metre geometry -> pixel geometry for editing over the image (inverse of toMeterGeometry). */
export function toPixelGeometry({ outline, walls }, scale, originPx = [0, 0]) {
  return {
    outline: outline.map(([x, y]) => [x / scale + originPx[0], y / scale + originPx[1]]),
    walls: walls.map(([x1, y1, x2, y2]) => [x1 / scale + originPx[0], y1 / scale + originPx[1], x2 / scale + originPx[0], y2 / scale + originPx[1]]),
  };
}

const MIN_EDGE = 0.05; // metres: shorter outline edges are really duplicate points

/**
 * Everything wrong with an outline (metres), as { code, message, index? }. [] = usable.
 * Checked before a footprint can be confirmed AND before a stored template is turned into a 3D model.
 */
export function outlineIssues(outline) {
  const issues = [];
  if (!outline || outline.length < 3) return [{ code: "TOO_FEW", message: "The outline needs at least 3 corners." }];
  const bad = outline.findIndex((p) => !p || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]));
  if (bad >= 0) return [{ code: "INVALID_NUMBER", message: `Corner ${bad + 1} is not a valid point.`, index: bad }];
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % outline.length];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) < MIN_EDGE) {
      issues.push({ code: "DUPLICATE", message: `Corners ${i + 1} and ${((i + 1) % outline.length) + 1} are the same point (zero-length edge).`, index: i });
    }
  });
  if (polygonSelfIntersects(outline)) {
    issues.push({ code: "CROSSES", message: "The outline crosses itself. Move a corner so the edges do not cross." });
  }
  const box = bbox(outline);
  if (box.w < 2 || box.l < 2) issues.push({ code: "TOO_SMALL", message: "The footprint is smaller than 2 m in one direction." });
  if (box.w > 200 || box.l > 200) issues.push({ code: "TOO_LARGE", message: "The footprint is over 200 m wide. Check the size." });
  if (!issues.some((i) => i.code === "CROSSES") && polygonArea(outline) < 4) {
    issues.push({ code: "TOO_SMALL", message: "The footprint area is below 4 m²." });
  }
  return issues;
}

/** Problems that must be fixed before the footprint can be confirmed ([] = fine). `outline` is in metres. */
export function footprintProblems(outline) {
  return outlineIssues(outline).map((i) => i.message);
}

/** Removes repeated corners (the "duplicate point" fix). */
export function removeDuplicateCorners(outline) {
  const out = [];
  outline.forEach((p, i) => {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= MIN_EDGE) out.push(p);
  });
  while (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) < MIN_EDGE) out.pop();
  return out;
}

/**
 * Wall problems, in the same unit as the walls (pixels or metres): zero-length, duplicate, and "open" ends that
 * touch neither the outline nor another wall (these are the gaps the editor highlights).
 * Returns [{ code: "ZERO" | "DUPLICATE" | "OPEN_END", index, end? }]
 */
export function wallIssues(walls, outline, tolerance) {
  const issues = [];
  const key = (w) => w.map((v) => Math.round(v * 100) / 100).join(",");
  const seen = new Map();
  walls.forEach((w, i) => {
    if (Math.hypot(w[2] - w[0], w[3] - w[1]) < tolerance * 0.5) issues.push({ code: "ZERO", index: i });
    const k = key(w);
    const rk = key([w[2], w[3], w[0], w[1]]);
    if (seen.has(k) || seen.has(rk)) issues.push({ code: "DUPLICATE", index: i });
    seen.set(k, i);
    [0, 1].forEach((end) => {
      const p = end ? [w[2], w[3]] : [w[0], w[1]];
      const onOutline = outline.length >= 3 && outline.some((a, j) => pointSegmentDistance(p, a, outline[(j + 1) % outline.length]) <= tolerance);
      const onWall = walls.some((o, j) => j !== i && pointSegmentDistance(p, [o[0], o[1]], [o[2], o[3]]) <= tolerance);
      if (!onOutline && !onWall) issues.push({ code: "OPEN_END", index: i, end });
    });
  });
  return issues;
}

/** Drops zero-length and duplicate walls. */
export function cleanWalls(walls, tolerance) {
  const bad = new Set(wallIssues(walls, [], tolerance).filter((i) => i.code !== "OPEN_END").map((i) => i.index));
  return walls.filter((_, i) => !bad.has(i));
}

/** Plain-language size summary for the confirmation step. */
export function describeFootprint(outline) {
  const box = bbox(outline);
  return { width: r3(box.w), length: r3(box.l), area: r3(polygonArea(outline)) };
}

function nearestOnSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  let t = lenSq ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  return [a[0] + t * dx, a[1] + t * dy];
}

/**
 * "Close gaps": move wall endpoints that are within `tolerance` of the outline or of another wall onto it,
 * so walls actually meet instead of stopping short.
 */
export function snapWalls(walls, outline, tolerance) {
  const snapPoint = (point, selfIndex) => {
    let best = null;
    let bestDistance = tolerance;
    const consider = (candidate) => {
      const d = Math.hypot(candidate[0] - point[0], candidate[1] - point[1]);
      if (d <= bestDistance) {
        best = candidate;
        bestDistance = d;
      }
    };
    for (let i = 0; i < outline.length; i++) consider(nearestOnSegment(point, outline[i], outline[(i + 1) % outline.length]));
    walls.forEach((w, index) => {
      if (index === selfIndex) return;
      consider(nearestOnSegment(point, [w[0], w[1]], [w[2], w[3]]));
    });
    return best || point;
  };
  return walls.map((w, index) => {
    let a = snapPoint([w[0], w[1]], index);
    let b = snapPoint([w[2], w[3]], index);
    // a straight horizontal / vertical wall must stay straight: only slide its ends along its own direction
    const dx = Math.abs(w[2] - w[0]);
    const dy = Math.abs(w[3] - w[1]);
    if (dy <= dx * 0.02) {
      a = [a[0], w[1]];
      b = [b[0], w[1]];
    } else if (dx <= dy * 0.02) {
      a = [w[0], a[1]];
      b = [w[0], b[1]];
    }
    return [a[0], a[1], b[0], b[1]];
  });
}

/** Index of the outline edge closest to a point, with the distance (used to insert a corner). */
export function nearestEdge(point, outline) {
  let best = { index: 0, distance: Infinity };
  for (let i = 0; i < outline.length; i++) {
    const d = pointSegmentDistance(point, outline[i], outline[(i + 1) % outline.length]);
    if (d < best.distance) best = { index: i, distance: d };
  }
  return best;
}

// ---- dimensions without a dedicated "set scale" page ---------------------------------------------------------
// A picture has no real size. Until the user types a real width or length the geometry gets an ESTIMATED scale
// (longest side assumed to be 10 m) and is labelled as estimated everywhere. Typing the real width or length
// makes it CONFIRMED.
export const ESTIMATED_LONG_SIDE = 10; // metres

/** Metres per pixel assuming the longest side of the (pixel) outline is `longSide` metres. */
export function estimateScale(outlinePx, longSide = ESTIMATED_LONG_SIDE) {
  const box = bbox(outlinePx);
  const longest = Math.max(box.w, box.l);
  return longest > 0 ? longSide / longest : 0.02;
}

/** Scale that makes the outline exactly `meters` wide (axis "w") or long (axis "l"); null for unusable input. */
export function scaleFromDimension(outlinePx, axis, meters) {
  const box = bbox(outlinePx);
  const pixels = axis === "w" ? box.w : box.l;
  const value = Number(meters);
  if (!(pixels > 0) || !Number.isFinite(value) || value < MIN_REAL_LENGTH || value > MAX_REAL_LENGTH) return null;
  return value / pixels;
}
