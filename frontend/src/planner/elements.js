// Parking areas and basements: simple rectangles on the site, in metres. Kept apart from towers on purpose:
// they are NOT apartment buildings (no floors, no mix, no templates).
import { bbox, rectPolygon, transformPolygon } from "./geometry";

export const PARKING = "PARKING";
export const BASEMENT = "BASEMENT";

export const ELEMENT_DEFAULTS = {
  [PARKING]: { name: "Parking", width: 30, length: 12 },
  [BASEMENT]: { name: "Basement", width: 40, length: 30, levels: 1, levelHeight: 3.2 },
};

export const MIN_ELEMENT_SIZE = 3;
export const BAY_AREA = 27; // m2 per car bay including its share of the driving aisle

export function newElement(type, id, x, z, count = 1) {
  const d = ELEMENT_DEFAULTS[type];
  return {
    id, type, name: count > 1 ? `${d.name} ${count}` : d.name,
    x, z, rotation: 0, width: d.width, length: d.length,
    ...(type === BASEMENT ? { levels: d.levels, levelHeight: d.levelHeight } : {}),
  };
}

/** The element's rectangle in site coordinates: [{ poly, box }] (same shape as a building's footprint pieces). */
export function elementPieces(el) {
  const poly = transformPolygon(rectPolygon(-el.width / 2, -el.length / 2, el.width, el.length), { x: el.x, z: el.z, rotation: el.rotation });
  return [{ poly, box: bbox(poly) }];
}

export const parkingBays = (el) => Math.max(1, Math.floor((el.width * el.length) / BAY_AREA));
export const basementDepth = (el) => (el.levels || 1) * (el.levelHeight || 3.2);
