// Rooms: regions of an apartment bounded by the outline and the internal walls.
// Works on any unit (pixels while editing a drawing, metres once confirmed): detection only needs geometry.
import { bbox, pointInPolygon, polygonArea, pointSegmentDistance, polygonSelfIntersects } from "./geometry";
import { rectilinearize, simplifyClosed, traceBoundary } from "./extraction";

export const ROOM_TYPES = [
  { value: "BEDROOM", label: "Bedroom", color: "#bfdbfe" },
  { value: "KITCHEN", label: "Kitchen", color: "#fde68a" },
  { value: "LIVING", label: "Living Room", color: "#bbf7d0" },
  { value: "BATHROOM", label: "Bathroom", color: "#a5f3fc" },
  { value: "BALCONY", label: "Balcony", color: "#d9f99d" },
  { value: "STUDY", label: "Study", color: "#ddd6fe" },
  { value: "CORRIDOR", label: "Corridor", color: "#e5e7eb" },
  { value: "OTHER", label: "Other", color: "#fbcfe8" },
];

export const roomTypeLabel = (type) => ROOM_TYPES.find((t) => t.value === type)?.label ?? "Unassigned";
export const roomColor = (type) => ROOM_TYPES.find((t) => t.value === type)?.color ?? "#f1f5f9";

/** "Bedroom 2": the next free numbered name for a type. */
export function defaultRoomName(type, rooms) {
  const label = roomTypeLabel(type);
  const used = rooms.filter((r) => r.type === type).length;
  return used === 0 ? label : `${label} ${used + 1}`;
}

/** A room counts as labelled when it has a type or a name. */
export const isLabelled = (room) => Boolean(room.type || (room.name && room.name.trim()));

export const centroid = (polygon) => {
  const b = bbox(polygon);
  return [b.x1 + b.w / 2, b.y1 + b.l / 2];
};

/** Interior size of a room in the unit of its polygon * scale: exact area, bounding-box width / length. */
export function roomMetrics(room, scale = 1) {
  const box = bbox(room.polygon);
  const box_w = box.w * scale;
  const box_l = box.l * scale;
  const areaBox = box_w * box_l;
  const area = polygonArea(room.polygon) * scale * scale;
  // a room is "rectangular" when it fills (nearly) all of its bounding box; otherwise sizes are only approximations
  return { area, width: box_w, length: box_l, rectangular: areaBox > 0 && area / areaBox > 0.97 };
}

/** "Bedroom — 4.8 m × 4.8 m" (entered sizes win and are marked as notes; irregular rooms show area instead). */
export function describeRoom(room, scale = 1) {
  const m = roomMetrics(room, scale);
  const name = room.name?.trim() || roomTypeLabel(room.type);
  const w = room.enteredWidth ?? m.width;
  const l = room.enteredLength ?? m.length;
  if (m.rectangular || room.enteredWidth) return `${name} — ${w.toFixed(1)} m × ${l.toFixed(1)} m`;
  return `${name} — ${m.area.toFixed(1)} m² (about ${m.width.toFixed(1)} × ${m.length.toFixed(1)} m)`;
}

/** A change of the outline or the walls makes previously detected rooms stale. */
export const geometrySignature = ({ outline, walls }) =>
  JSON.stringify([outline.map((p) => p.map((v) => Math.round(v))), walls.map((w) => w.map((v) => Math.round(v)))]);

/**
 * Detects the rooms enclosed by the outline and the walls. A wall that does not reach the next wall leaves a gap and the
 * two rooms merge into one region (the editor highlights such open ends so they can be closed).
 * @returns [{ id, polygon }] in the same unit as the input
 */
export function detectRooms({ outline, walls }, { cells = 360, minShare = 0.012 } = {}) {
  if (!outline || outline.length < 3) return [];
  const box = bbox(outline);
  const s = cells / Math.max(box.w, box.l);
  const W = Math.ceil(box.w * s) + 3;
  const H = Math.ceil(box.l * s) + 3;
  const toX = (i) => box.x1 + (i - 1 + 0.5) / s;
  const toY = (j) => box.y1 + (j - 1 + 0.5) / s;
  const index = (i, j) => j * W + i;

  const inside = new Uint8Array(W * H);
  let insideCount = 0;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (pointInPolygon([toX(i), toY(j)], outline)) {
        inside[index(i, j)] = 1;
        insideCount++;
      }
    }
  }
  if (insideCount === 0) return [];

  // Walls become barriers about 2 cells thick. The OUTLINE is the outer face of the outer wall while internal walls are
  // drawn along their centre line, so a partition that meets the outline would otherwise leave a thin gap beside the outer
  // wall: the outline therefore gets a thicker barrier (about the thickness of an outer wall).
  const barrier = new Uint8Array(W * H);
  const thick = 1.1 / s;
  const outlineThick = Math.max(thick, 0.012 * Math.max(box.w, box.l));
  const segments = [
    ...walls.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, t: thick })),
    ...outline.map((p, i) => ({ x1: p[0], y1: p[1], x2: outline[(i + 1) % outline.length][0], y2: outline[(i + 1) % outline.length][1], t: outlineThick })),
  ];
  for (const { x1, y1, x2, y2, t } of segments) {
    const pad = Math.ceil(t * s) + 3;
    const i0 = Math.max(0, Math.floor((Math.min(x1, x2) - box.x1) * s) - pad);
    const i1 = Math.min(W - 1, Math.ceil((Math.max(x1, x2) - box.x1) * s) + pad + 2);
    const j0 = Math.max(0, Math.floor((Math.min(y1, y2) - box.y1) * s) - pad);
    const j1 = Math.min(H - 1, Math.ceil((Math.max(y1, y2) - box.y1) * s) + pad + 2);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (pointSegmentDistance([toX(i), toY(j)], [x1, y1], [x2, y2]) <= t) barrier[index(i, j)] = 1;
      }
    }
  }

  // connected open regions (4-neighbour flood fill)
  const label = new Int32Array(W * H);
  const sizes = [0];
  let next = 1;
  const stack = [];
  for (let start = 0; start < W * H; start++) {
    if (!inside[start] || barrier[start] || label[start]) continue;
    const id = next++;
    sizes[id] = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const c = stack.pop();
      sizes[id]++;
      const i = c % W;
      for (const n of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c >= W ? c - W : -1, c < W * (H - 1) ? c + W : -1]) {
        if (n >= 0 && inside[n] && !barrier[n] && !label[n]) {
          label[n] = id;
          stack.push(n);
        }
      }
    }
  }
  const kept = new Set();
  sizes.forEach((size, id) => id > 0 && size >= minShare * insideCount && kept.add(id));
  if (kept.size === 0) return [];

  // wall cells are shared out to the nearest kept room (a few cells), so rooms tile the footprint up to the wall centre
  const owner = new Int32Array(W * H);
  let frontier = [];
  for (let c = 0; c < W * H; c++) {
    if (kept.has(label[c])) {
      owner[c] = label[c];
      frontier.push(c);
    }
  }
  for (let round = 0; round < Math.ceil(outlineThick * s) + 3 && frontier.length; round++) {
    const grown = [];
    for (const c of frontier) {
      const i = c % W;
      for (const n of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c >= W ? c - W : -1, c < W * (H - 1) ? c + W : -1]) {
        if (n >= 0 && inside[n] && barrier[n] && !owner[n]) {
          owner[n] = owner[c];
          grown.push(n);
        }
      }
    }
    frontier = grown;
  }

  const rooms = [];
  let counter = 1;
  for (const id of [...kept].sort((a, b) => a - b)) {
    const mask = new Uint8Array(W * H);
    for (let c = 0; c < W * H; c++) if (owner[c] === id) mask[c] = 1;
    const path = traceBoundary(mask, W, H);
    if (path.length < 3) continue;
    let polygon = simplifyClosed(path, 0.9).map(([i, j]) => [toX(i), toY(j)]);
    const straight = rectilinearize(polygon.map(([x, y]) => [x * s, y * s]), 0.25);
    if (straight) polygon = straight.map(([x, y]) => [x / s, y / s]);
    if (polygon.length >= 3 && polygonArea(polygon) > 0) rooms.push({ id: `r${counter++}`, polygon });
  }
  return rooms;
}

/** Keeps names / types the user already gave when rooms are detected again after a small edit. */
export function carryOverRoomMeta(fresh, old) {
  const taken = new Set();
  return fresh.map((room) => {
    const match = old.find((o) => !taken.has(o.id) && pointInPolygon(centroid(o.polygon), room.polygon));
    if (!match) return room;
    taken.add(match.id);
    return { ...room, id: match.id, name: match.name, type: match.type, enteredWidth: match.enteredWidth, enteredLength: match.enteredLength, nameSource: match.nameSource };
  });
}

/**
 * Rooms for the CURRENT outline and walls, keeping the names / types / notes the user already gave (matched by position).
 * This is what keeps the rooms in the review, the confirmation preview and the saved template in step with the walls.
 */
export function refreshRooms(draft, existing = []) {
  const carried = carryOverRoomMeta(detectRooms(draft), existing).map((r) => ({ name: "", type: null, ...r }));
  const seen = new Set();
  return carried.map((r) => {
    let id = r.id;
    for (let n = 2; seen.has(id); n++) id = `${r.id}-${n}`;
    seen.add(id);
    return id === r.id ? r : { ...r, id };
  });
}

/** "Bedroom 2" / the typed name / "Room 3": how a room is called in messages. */
export const roomLabel = (room, index = 0) => room.name?.trim() || (room.type ? roomTypeLabel(room.type) : `Room ${index + 1}`);

/**
 * Real problems with the rooms of a drawing, as { code, roomId, message }. `scale` converts the polygon unit to metres.
 * Only things that are actually wrong are listed, each with the way to fix it.
 */
export function roomIssues(rooms, outline, scale = 1) {
  const issues = [];
  rooms.forEach((room, i) => {
    const name = roomLabel(room, i);
    if (!room.polygon || room.polygon.length < 3) {
      issues.push({ code: "INCOMPLETE", roomId: room.id, message: `${name} has fewer than 3 corners. Delete it or draw it again.` });
      return;
    }
    if (outline && outline.length >= 3 && !pointInPolygon(centroid(room.polygon), outline)) {
      issues.push({ code: "OUTSIDE", roomId: room.id, message: `${name} lies outside the outline. Delete it, or use "Refresh rooms" to rebuild the rooms from the walls.` });
    }
    if (polygonSelfIntersects(room.polygon)) {
      issues.push({ code: "CROSSES", roomId: room.id, message: `${name} crosses itself. Delete it and draw it again.` });
    }
    if (polygonArea(room.polygon) * scale * scale < 0.3) {
      issues.push({ code: "TINY", roomId: room.id, message: `${name} is smaller than 0.3 m². Delete it or close the gap that splits it off.` });
    }
  });
  rooms.forEach((a, i) => {
    rooms.slice(i + 1).forEach((b, j) => {
      if (a.polygon?.length >= 3 && b.polygon?.length >= 3 && (pointInPolygon(centroid(a.polygon), b.polygon) || pointInPolygon(centroid(b.polygon), a.polygon))) {
        issues.push({ code: "OVERLAP", roomId: b.id, message: `${roomLabel(a, i)} and ${roomLabel(b, i + j + 1)} overlap. Delete one of them or refresh the rooms.` });
      }
    });
  });
  return issues;
}

const r3 = (v) => Math.round(v * 1000) / 1000;

/** Rooms in pixels -> rooms in metres relative to the footprint's top-left corner (what gets saved). */
export function roomsToMeters(rooms, scale, originPx) {
  return rooms.map((r) => ({
    id: r.id,
    name: (r.name || "").trim(),
    type: r.type || "",
    polygon: r.polygon.map(([x, y]) => [r3((x - originPx[0]) * scale), r3((y - originPx[1]) * scale)]),
    enteredWidth: r.enteredWidth ?? null,
    enteredLength: r.enteredLength ?? null,
  }));
}

/** Saved rooms (metres) -> editable rooms in pixels. */
export function roomsToPixels(rooms, scale, originPx = [0, 0]) {
  return (rooms || [])
    .filter((r) => r.polygon && r.polygon.length >= 3)
    .map((r) => ({
      id: r.id,
      name: r.name || "",
      type: r.type || null,
      polygon: r.polygon.map(([x, y]) => [x / scale + originPx[0], y / scale + originPx[1]]),
      enteredWidth: r.enteredWidth ?? undefined,
      enteredLength: r.enteredLength ?? undefined,
    }));
}
