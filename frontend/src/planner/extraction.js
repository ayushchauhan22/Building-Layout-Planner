// Floor-plan extraction MVP (runs in the browser on the pixels of the normalised working image).
//
//   1. ink mask      : grayscale -> Otsu threshold (auto-inverts light-on-dark plans)
//   2. footprint     : close small gaps (doors/windows in the outer wall), flood-fill the outside from the
//                      image border; everything NOT reachable from the border is the building
//   3. outline       : trace the footprint boundary, simplify (Douglas-Peucker), straighten to a rectilinear polygon
//                      when the plan is mostly axis aligned
//   4. internal walls: long thin horizontal / vertical ink runs inside the footprint, merged and de-duplicated
//   5. confidence    : honest rating + warnings. The result is a SUGGESTION the user must review and correct.
//
// Everything works on { data, width, height } (RGBA like canvas ImageData) and returns pixel coordinates.

import { bbox, pointInPolygon, polygonArea, polygonSelfIntersects } from "./geometry";
import { snapWalls } from "./floorplan";

export const CONFIDENCE = { good: 0.65, low: 0.4 };

// ---------------------------------------------------------------------------------------------------
// Step 1: ink mask

export function toGray({ data, width, height }) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const alpha = data[p + 3] / 255;
    const luminance = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    gray[i] = Math.round(luminance * alpha + 255 * (1 - alpha)); // transparent = white paper
  }
  return gray;
}

export function otsuThreshold(gray) {
  const histogram = new Array(256).fill(0);
  for (const v of gray) histogram[v]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * histogram[t];
  let sumB = 0, weightB = 0, best = 0, threshold = 128;
  for (let t = 0; t < 256; t++) {
    weightB += histogram[t];
    if (weightB === 0) continue;
    const weightF = total - weightB;
    if (weightF === 0) break;
    sumB += t * histogram[t];
    const between = weightB * weightF * (sumB / weightB - (sum - sumB) / weightF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** 1 = ink (wall / line). Light-on-dark drawings are inverted so ink is always the minority. */
export function inkMask(image) {
  const gray = toGray(image);
  const threshold = otsuThreshold(gray);
  const mask = new Uint8Array(gray.length);
  let dark = 0;
  for (let i = 0; i < gray.length; i++) {
    if (gray[i] <= threshold) {
      mask[i] = 1;
      dark++;
    }
  }
  if (dark > gray.length / 2) {
    for (let i = 0; i < mask.length; i++) mask[i] = mask[i] ? 0 : 1;
  }
  return mask;
}

// ---------------------------------------------------------------------------------------------------
// Step 2: morphology + footprint

function dilate(mask, w, h, r) {
  return slide(slide(mask, w, h, r, true), w, h, r, false);
}

// separable "any ink within r pixels" filter implemented with prefix sums; `horizontal` picks the axis
function slide(mask, w, h, r, horizontal) {
  const out = new Uint8Array(w * h);
  const lines = horizontal ? h : w;
  const length = horizontal ? w : h;
  const at = (line, i) => (horizontal ? line * w + i : i * w + line);
  const prefix = new Int32Array(length + 1);
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < length; i++) prefix[i + 1] = prefix[i] + mask[at(line, i)];
    for (let i = 0; i < length; i++) {
      const lo = Math.max(0, i - r);
      const hi = Math.min(length, i + r + 1);
      out[at(line, i)] = prefix[hi] - prefix[lo] > 0 ? 1 : 0;
    }
  }
  return out;
}

const invert = (mask) => mask.map((v) => 1 - v);

/** closing = dilate then erode (erode = invert(dilate(invert))) */
export function closeMask(mask, w, h, r) {
  if (r <= 0) return mask;
  return invert(dilate(invert(dilate(mask, w, h, r)), w, h, r));
}

/** Pixels NOT connected to the image border through empty space = the enclosed building. */
export function enclosedRegion(closed, w, h) {
  const outside = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    const i = y * w + x;
    if (!closed[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  return outside.map((v) => 1 - v);
}

/** Keeps only the biggest 4-connected component of a mask. Returns { mask, size }. */
export function largestComponent(mask, w, h) {
  const label = new Int32Array(w * h);
  let best = { id: 0, size: 0 };
  let next = 1;
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    const id = next++;
    let size = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const i = stack.pop();
      size++;
      const x = i % w;
      if (x > 0 && mask[i - 1] && !label[i - 1]) { label[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1] && !label[i + 1]) { label[i + 1] = id; stack.push(i + 1); }
      if (i >= w && mask[i - w] && !label[i - w]) { label[i - w] = id; stack.push(i - w); }
      if (i < w * (h - 1) && mask[i + w] && !label[i + w]) { label[i + w] = id; stack.push(i + w); }
    }
    if (size > best.size) best = { id, size };
  }
  const out = new Uint8Array(w * h);
  if (best.id) for (let i = 0; i < out.length; i++) if (label[i] === best.id) out[i] = 1;
  return { mask: out, size: best.size };
}

// ---------------------------------------------------------------------------------------------------
// Step 3: outline

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

/** Moore-neighbour boundary tracing of the single blob in `mask`. Returns pixel points [x, y]. */
export function traceBoundary(mask, w, h) {
  let startIndex = mask.indexOf(1);
  if (startIndex < 0) return [];
  const sx = startIndex % w;
  const sy = (startIndex - sx) / w;
  const isOn = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;

  const points = [[sx, sy]];
  let px = sx, py = sy;
  let bx = sx - 1, by = sy; // the empty pixel to the west of the first (top-left) pixel
  const limit = w * h * 2;
  for (let step = 0; step < limit; step++) {
    const k = DIRS.findIndex(([dx, dy]) => px + dx === bx && py + dy === by);
    let moved = false;
    for (let i = 1; i <= 8; i++) {
      const d = (k + i) % 8;
      const nx = px + DIRS[d][0];
      const ny = py + DIRS[d][1];
      if (isOn(nx, ny)) {
        const prev = (k + i - 1) % 8;
        bx = px + DIRS[prev][0];
        by = py + DIRS[prev][1];
        px = nx;
        py = ny;
        moved = true;
        break;
      }
    }
    if (!moved) break;
    if (px === sx && py === sy) break;
    points.push([px, py]);
  }
  return points;
}

function perpendicularDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dx * (a[1] - p[1]) - (a[0] - p[0]) * dy) / length;
}

function douglasPeucker(points, epsilon) {
  if (points.length < 3) return points;
  let maxDistance = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpendicularDistance(points[i], points[0], points.at(-1));
    if (d > maxDistance) {
      maxDistance = d;
      index = i;
    }
  }
  if (maxDistance <= epsilon) return [points[0], points.at(-1)];
  const left = douglasPeucker(points.slice(0, index + 1), epsilon);
  const right = douglasPeucker(points.slice(index), epsilon);
  return [...left.slice(0, -1), ...right];
}

/** Douglas-Peucker for a closed ring: split at the two points farthest apart. */
export function simplifyClosed(points, epsilon) {
  if (points.length <= 3) return points;
  let a = 0;
  let b = 0;
  let far = -1;
  const anchor = points[0];
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - anchor[0], points[i][1] - anchor[1]);
    if (d > far) {
      far = d;
      b = i;
    }
  }
  let far2 = -1;
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i][0] - points[b][0], points[i][1] - points[b][1]);
    if (d > far2) {
      far2 = d;
      a = i;
    }
  }
  const [lo, hi] = a < b ? [a, b] : [b, a];
  const first = douglasPeucker(points.slice(lo, hi + 1), epsilon);
  const second = douglasPeucker([...points.slice(hi), ...points.slice(0, lo + 1)], epsilon);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/**
 * If most of the outline is horizontal/vertical, rebuild it from axis-aligned edges so an L-shaped plan comes out
 * as 6 clean corners instead of a wobbly polygon. Returns null when the plan is not rectilinear.
 */
export function rectilinearize(polygon, tolerance = 0.18) {
  const n = polygon.length;
  if (n < 4) return null;
  const edges = polygon.map((p, i) => {
    const q = polygon[(i + 1) % n];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    return { length: Math.hypot(dx, dy), horizontal: Math.abs(dy) <= Math.abs(dx), dx, dy, p, q };
  });
  const total = edges.reduce((s, e) => s + e.length, 0);
  const axisAligned = edges.filter((e) => Math.min(Math.abs(e.dx), Math.abs(e.dy)) <= tolerance * e.length);
  if (axisAligned.reduce((s, e) => s + e.length, 0) < 0.85 * total) return null;

  // merge consecutive edges with the same orientation, keeping one coordinate per run (length-weighted)
  const runs = [];
  for (const e of edges) {
    const last = runs.at(-1);
    const coordinate = e.horizontal ? (e.p[1] + e.q[1]) / 2 : (e.p[0] + e.q[0]) / 2;
    if (last && last.horizontal === e.horizontal) {
      last.sum += coordinate * e.length;
      last.weight += e.length;
    } else {
      runs.push({ horizontal: e.horizontal, sum: coordinate * e.length, weight: e.length });
    }
  }
  if (runs.length > 1 && runs[0].horizontal === runs.at(-1).horizontal) {
    const last = runs.pop();
    runs[0].sum += last.sum;
    runs[0].weight += last.weight;
  }
  if (runs.length < 4 || runs.length % 2 !== 0) return null;

  const lines = runs.map((r) => ({ horizontal: r.horizontal, value: r.sum / r.weight }));
  const result = [];
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i];
    const b = lines[(i + 1) % lines.length];
    // vertex between a horizontal and a vertical edge
    result.push(a.horizontal ? [b.value, a.value] : [a.value, b.value]);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------
// Step 4: internal walls

/** Finds long thin runs of ink along one axis. `vertical` = scan columns instead of rows. */
function findRuns(mask, w, h, vertical, minLength, maxThickness) {
  const lines = vertical ? w : h;
  const length = vertical ? h : w;
  const at = (line, i) => (vertical ? i * w + line : line * w + i);
  let clusters = [];
  const done = [];

  for (let line = 0; line < lines; line++) {
    const runs = [];
    let start = -1;
    for (let i = 0; i <= length; i++) {
      const on = i < length && mask[at(line, i)] === 1;
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        if (i - start >= minLength) runs.push([start, i - 1]);
        start = -1;
      }
    }
    const stillOpen = [];
    for (const run of runs) {
      const match = clusters.find((c) => c.lastLine === line - 1 && overlap(c.from, c.to, run[0], run[1]) >= 0.5 * Math.min(c.to - c.from + 1, run[1] - run[0] + 1));
      if (match) {
        match.from = Math.min(match.from, run[0]);
        match.to = Math.max(match.to, run[1]);
        match.lastLine = line;
        match.lines.push(line);
        stillOpen.push(match);
      } else {
        stillOpen.push({ from: run[0], to: run[1], lastLine: line, lines: [line] });
      }
    }
    for (const c of clusters) if (!stillOpen.includes(c)) done.push(c);
    clusters = stillOpen;
  }
  done.push(...clusters);

  return done
    .filter((c) => c.lines.length <= maxThickness && c.to - c.from + 1 >= minLength && (c.to - c.from + 1) / c.lines.length >= 6)
    .map((c) => {
      const centre = c.lines.reduce((s, l) => s + l, 0) / c.lines.length;
      return vertical ? [centre, c.from, centre, c.to] : [c.from, centre, c.to, centre];
    });
}

const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1) + 1);

/** Merges collinear, nearly touching wall segments (closes small gaps) and snaps close parallel duplicates. */
export function mergeWalls(walls, gap, parallelTolerance) {
  const horizontal = walls.filter((s) => s[1] === s[3]).map((s) => ({ y: s[1], a: Math.min(s[0], s[2]), b: Math.max(s[0], s[2]) }));
  const vertical = walls.filter((s) => s[0] === s[2]).map((s) => ({ x: s[0], a: Math.min(s[1], s[3]), b: Math.max(s[1], s[3]) }));
  const merge = (list, key) => {
    list.sort((p, q) => p[key] - q[key] || p.a - q.a);
    const out = [];
    for (const s of list) {
      const last = out.find((o) => Math.abs(o[key] - s[key]) <= parallelTolerance && s.a <= o.b + gap && s.b >= o.a - gap);
      if (last) {
        last.a = Math.min(last.a, s.a);
        last.b = Math.max(last.b, s.b);
      } else out.push({ ...s });
    }
    return out;
  };
  return [
    ...merge(horizontal, "y").map((s) => [s.a, s.y, s.b, s.y]),
    ...merge(vertical, "x").map((s) => [s.x, s.a, s.x, s.b]),
  ];
}

/** Parts of a wall segment that are inside the outline and farther than `clearance` from its edges. */
export function clipToInterior(segment, outline, clearance, minLength) {
  const [x1, y1, x2, y2] = segment;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(2, Math.ceil(length / 2));
  const pieces = [];
  let start = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
    const inside = pointInPolygon(p, outline) && distanceToPolygonEdges(p, outline) > clearance;
    if (inside && start === null) start = t;
    if ((!inside || i === steps) && start !== null) {
      const end = inside ? t : (i - 1) / steps;
      if ((end - start) * length >= minLength) {
        pieces.push([x1 + (x2 - x1) * start, y1 + (y2 - y1) * start, x1 + (x2 - x1) * end, y1 + (y2 - y1) * end]);
      }
      start = null;
    }
  }
  return pieces;
}

function distanceToPolygonEdges(point, polygon) {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    best = Math.min(best, perpendicularToSegment(point, a, b));
  }
  return best;
}

function perpendicularToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  let t = lenSq ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

// ---------------------------------------------------------------------------------------------------
// Orchestration

/**
 * @param image {data, width, height}
 * @returns {{ ok: boolean, confidence: number, rating: "good"|"low"|"failed", outline: number[][], walls: number[][],
 *            warnings: string[] }} coordinates in image pixels
 */
export function extractFloorPlan(image) {
  const { width: w, height: h } = image;
  const warnings = [];
  const minSide = Math.min(w, h);
  const ink = inkMask(image);
  const inkCount = ink.reduce((s, v) => s + v, 0);

  if (inkCount < 0.002 * w * h) {
    return fail("The image looks blank: no lines were found. Use manual tracing.");
  }

  // try a small gap-closing radius first, then larger ones (doors and windows leave gaps in the outer wall)
  let footprint = null;
  let usedRadius = 0;
  for (const factor of [0.004, 0.012, 0.025, 0.045, 0.07]) {
    const r = Math.max(1, Math.round(minSide * factor));
    const closed = closeMask(ink, w, h, r);
    const region = largestComponent(enclosedRegion(closed, w, h), w, h);
    const fraction = region.size / (w * h);
    let inkInside = 0;
    for (let i = 0; i < region.mask.length; i++) if (region.mask[i] && ink[i]) inkInside++;
    const hasInterior = region.size > 1.6 * inkInside; // a leaked outline is only a thin ring of wall pixels
    if (fraction >= 0.04 && fraction <= 0.97 && hasInterior) {
      footprint = region.mask;
      usedRadius = r;
      break;
    }
  }
  if (!footprint) {
    return fail("Could not find a closed outer boundary. The outer wall may have large gaps. Use manual tracing.");
  }
  if (usedRadius > minSide * 0.02) warnings.push("The outer wall had gaps (doors/windows); they were closed automatically.");

  // outline
  const raw = traceBoundary(footprint, w, h);
  const epsilon = Math.max(2, minSide * 0.012);
  let outline = simplifyClosed(raw, epsilon);
  let rectilinear = false;
  const straightened = rectilinearize(outline);
  if (straightened && !polygonSelfIntersects(straightened) && polygonArea(straightened) > 0) {
    outline = straightened;
    rectilinear = true;
  }
  // the outer wall has thickness: the traced boundary is its outer face, which is what the footprint should be
  outline = outline.map(([x, y]) => [round(x), round(y)]);

  // internal walls
  const minRun = Math.max(12, Math.round(minSide * 0.05));
  const maxThickness = Math.max(3, Math.round(minSide * 0.03));
  const outlineBox = bbox(outline);
  const rawWalls = [
    ...findRuns(ink, w, h, false, minRun, maxThickness),
    ...findRuns(ink, w, h, true, minRun, maxThickness),
  ].map((s) => s.map(round));
  const outerClearance = Math.max(maxThickness * 1.5, minSide * 0.02);
  // A wall is only kept where it is inside the outline AND away from the thick outer wall. A partition that runs
  // straight into the outer wall (same line as an outline edge) is cut at the point where it joins it.
  const interior = rawWalls.flatMap((seg) => clipToInterior(seg, outline, outerClearance, minRun));
  const merged = mergeWalls(interior, Math.max(4, minSide * 0.02), Math.max(2, maxThickness / 2));
  // walls were cut short by the clearance next to the outer wall: stretch their ends back onto it
  const walls = snapWalls(merged, outline, outerClearance * 1.6).map((s) => s.map(round));

  // confidence from simple, explainable signals
  const polygonFraction = polygonArea(outline) / (outlineBox.w * outlineBox.l || 1);
  let confidence = 0.35;
  if (outline.length >= 4 && outline.length <= 24) confidence += 0.2;
  else warnings.push(`The outline has ${outline.length} corners, which is unusual for an apartment.`);
  if (rectilinear) confidence += 0.15;
  else warnings.push("The outline is not made of straight horizontal/vertical walls; please check every corner.");
  if (usedRadius <= minSide * 0.02) confidence += 0.15;
  if (walls.length > 0) confidence += 0.1;
  else warnings.push("No internal walls were detected. You can draw them by hand or leave them out.");
  if (polygonFraction < 0.35) {
    confidence -= 0.15;
    warnings.push("The outline fills very little of its bounding box; check it carefully.");
  }
  if (polygonSelfIntersects(outline)) {
    confidence = Math.min(confidence, 0.2);
    warnings.push("The detected outline crosses itself. Fix the corners or trace it by hand.");
  }
  confidence = Math.max(0, Math.min(1, confidence));
  const rating = confidence >= CONFIDENCE.good ? "good" : confidence >= CONFIDENCE.low ? "low" : "failed";
  if (rating === "low") warnings.unshift("Low confidence: review the outline and walls before confirming.");
  if (rating === "failed") warnings.unshift("The detection is not reliable for this image. Manual tracing is recommended.");

  return { ok: rating !== "failed", confidence, rating, outline, walls, warnings };
}

function fail(message) {
  return { ok: false, confidence: 0, rating: "failed", outline: [], walls: [], warnings: [message] };
}

const round = (v) => Math.round(v * 100) / 100;
