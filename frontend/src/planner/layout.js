// A building is a slab: apartments on both sides of a shared corridor, with the lift / stair core in the middle of it.
// Every apartment keeps the real outline of its template (rectangle, L-shape, ... from the confirmed floor plan).
//
// ONE canonical shape per apartment: `templateOutline`. The 2D plan, the 3D extrusion and the collision checks all
// take their polygons from buildLayout(), so they cannot drift apart.
import { polygonArea, rectPolygon } from "./geometry";
import { outlineIssues } from "./floorplan";

export const CORRIDOR = 3; // corridor depth in metres
export const CORE_WIDTH = 6; // lift + stairs block

/**
 * The template a distribution entry really uses: the SNAPSHOT taken when the building was placed (or last updated
 * on purpose). Editing a template later therefore never changes an existing building by surprise.
 * Falls back to the live template for entries that have no snapshot yet.
 */
export function effectiveTemplate(share, templateById) {
  const live = templateById[share.templateId];
  const s = share.snapshot;
  if (!s) return live;
  return {
    ...(live || {}),
    id: share.templateId,
    name: s.name,
    type: s.type,
    color: s.color,
    width: s.width,
    length: s.length,
    floorHeight: s.floorHeight,
    maxFloors: s.maxFloors,
    geometry: s.geometry || null,
    revision: s.revision,
  };
}

/** What gets stored in the building so it can be reproduced after the template changes. */
export function makeSnapshot(template) {
  return {
    revision: template.revision ?? 1,
    name: template.name,
    type: template.type,
    color: template.color,
    width: template.width,
    length: template.length,
    floorHeight: template.floorHeight,
    maxFloors: template.maxFloors,
    geometry: template.geometry || null,
  };
}

/** true when the live template has been edited since the building's snapshot was taken */
export function isTemplateStale(share, templateById) {
  const live = templateById[share.templateId];
  return Boolean(live && share.snapshot && (live.revision ?? 1) > (share.snapshot.revision ?? 1));
}

/** Problems that make a template's stored geometry unusable (empty = fine or no geometry at all). */
export function geometryIssues(template) {
  const g = template?.geometry;
  if (!g) return [];
  return outlineIssues(g.outline || []);
}

/** Outline of one apartment in its own frame (origin = top-left of its bounding box). */
export function templateOutline(template) {
  const outline = template.geometry?.outline;
  if (outline && outline.length >= 3 && geometryIssues(template).length === 0) return outline;
  return rectPolygon(0, 0, template.width, template.length);
}

export function templateWalls(template) {
  return geometryIssues(template).length === 0 ? template.geometry?.walls || [] : [];
}

export function templateRooms(template) {
  return geometryIssues(template).length === 0 ? template.geometry?.rooms || [] : [];
}

// Splits unitsPerFloor between the templates using the distribution percentages (largest remainder)
export function unitTemplates(building, templateById) {
  const resolved = building.distribution.map((d) => ({ d, t: effectiveTemplate(d, templateById) })).filter((x) => x.t);
  const items = resolved.filter((x) => x.d.percentage > 0);
  const total = items.reduce((sum, x) => sum + x.d.percentage, 0);
  const fallback = resolved[0]?.t || Object.values(templateById)[0];
  if (!fallback) return [];
  if (total === 0) return Array(building.unitsPerFloor).fill(fallback);

  const counts = items.map((x) => {
    const exact = (x.d.percentage / total) * building.unitsPerFloor;
    return { t: x.t, count: Math.floor(exact), rest: exact % 1 };
  });
  const missing = building.unitsPerFloor - counts.reduce((sum, c) => sum + c.count, 0);
  [...counts].sort((a, b) => b.rest - a.rest).slice(0, missing).forEach((c) => c.count++);

  return counts.flatMap((c) => Array(c.count).fill(c.t));
}

// Positions are in metres relative to the centre of the building, before rotation.
//
// Circulation (documented limitation: apartments / corridor / lift are GENERATED from the mix, they are not separate
// stored objects, so a template cannot carry its own corridor):
//
//        row 0 :  [ apartments ]  [ LIFT | STAIRS ]  [ apartments ]
//        spine :  ==== corridor ====  [   lobby   ]  ==== corridor ====      <- one continuous shared corridor
//        row 1 :  [ apartments ]  [   service     ]  [ apartments ]
//
// Apartments sit on BOTH sides of a shared corridor and the lift / stair core stands in the middle of it, as a block
// the corridor reaches on both sides (the corridor no longer runs through the lift). Every apartment keeps its confirmed
// outline in its own bounding-box slot: nothing is stretched, and parts never overlap or leave the floorplate.
// With one apartment per floor there is no corridor, only the core beside the apartment.
export const CORE_MIN_DEPTH = 6;

export function buildLayout(building, templateById) {
  const list = unitTemplates(building, templateById);
  const rows = [list.slice(0, Math.ceil(list.length / 2)), list.slice(Math.ceil(list.length / 2))];
  const twoRows = rows[1].length > 0;
  const depths = rows.map((row) => Math.max(0, ...row.map((t) => t.length)));
  const corridorDepth = twoRows ? CORRIDOR : 0;

  // each row is split around the core: the first half left of it, the rest right of it
  const halves = rows.map((row) => {
    const cut = Math.ceil(row.length / 2);
    return [row.slice(0, cut), row.slice(cut)];
  });
  const sum = (items) => items.reduce((total, t) => total + t.width, 0);
  const leftWidth = Math.max(...halves.map(([left]) => sum(left)));
  const rightWidth = Math.max(...halves.map(([, right]) => sum(right)));

  const coreX = leftWidth;
  const w = coreX + CORE_WIDTH + rightWidth;
  const l = Math.max(depths[0] + corridorDepth + depths[1], CORE_MIN_DEPTH);
  const rowZ = [0, depths[0] + corridorDepth];
  const ox = -w / 2;
  const oz = -l / 2;

  const units = [];
  halves.forEach(([left, right], rowIndex) => {
    const place = (group, startX, side) => {
      let x = startX;
      group.forEach((template) => {
        const ux = ox + x;
        const uz = oz + rowZ[rowIndex];
        const outline = templateOutline(template);
        units.push({
          template, row: rowIndex, side,
          x: ux, z: uz, w: template.width, l: template.length,
          // true when the template HAS geometry but it is unusable: drawn as a flagged placeholder, never silently
          invalid: geometryIssues(template).length > 0,
          // outline in the building's frame (scaled to the slot, a no-op for confirmed geometry)
          polygon: outline.map(([px, py]) => [ux + px, uz + py]),
          walls: templateWalls(template).map(([x1, y1, x2, y2]) => [ux + x1, uz + y1, ux + x2, uz + y2]),
          rooms: templateRooms(template).map((r) => ({ ...r, polygon: r.polygon.map(([px, py]) => [ux + px, uz + py]) })),
        });
        x += template.width;
      });
    };
    // the left group is flush against the core, so any raggedness is at the outer end of the row
    place(left, coreX - sum(left), "left");
    place(right, coreX + CORE_WIDTH, "right");
  });

  const rect = (x, z, rw, rl, kind) => ({ x: ox + x, z: oz + z, w: rw, l: rl, kind });

  // the shared corridor: continuous on each side of the core, as long as the apartments next to it
  const corridors = [];
  if (twoRows) {
    if (leftWidth > 0) corridors.push(rect(0, depths[0], leftWidth, corridorDepth, "corridor"));
    if (rightWidth > 0) corridors.push(rect(coreX + CORE_WIDTH, depths[0], rightWidth, corridorDepth, "corridor"));
  }

  // the core: lift + stairs on the first row's side, the lobby where the corridor meets it, services below
  const upper = twoRows ? depths[0] : l;
  const core = rect(coreX, 0, CORE_WIDTH, l, "core");
  const lift = rect(coreX, 0, CORE_WIDTH / 2, upper, "lift");
  const stairs = rect(coreX + CORE_WIDTH / 2, 0, CORE_WIDTH / 2, upper, "stairs");
  const lobby = twoRows ? rect(coreX, depths[0], CORE_WIDTH, corridorDepth, "lobby") : null;
  const service = twoRows && l - depths[0] - corridorDepth > 0.01 ? rect(coreX, depths[0] + corridorDepth, CORE_WIDTH, l - depths[0] - corridorDepth, "service") : null;

  return {
    w,
    l,
    units,
    corridors,
    core,
    lift,
    stairs,
    lobby,
    service,
    // what the arrangement is, for the inspector
    circulation: { sharedCorridor: twoRows, rows: twoRows ? 2 : 1, apartments: units.length },
    // everything that physically occupies the ground, in the building's frame (used for collision checks)
    pieces: [
      ...units.map((u) => u.polygon),
      ...corridors.map((c) => rectPolygon(c.x, c.z, c.w, c.l)),
      rectPolygon(core.x, core.z, core.w, core.l),
    ],
  };
}

/** Built footprint area (apartments + corridor) in m2. */
export function footprintArea(layout) {
  return layout.pieces.reduce((sum, poly) => sum + polygonArea(poly), 0);
}
