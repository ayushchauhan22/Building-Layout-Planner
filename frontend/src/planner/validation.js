// All placement rules live here so they can be changed in one place.
// Footprints are the real transformed polygons (rotation by ANY angle, L-shaped apartments, ...), not bounding boxes.
import { buildLayout, effectiveTemplate, geometryIssues, isTemplateStale } from "./layout";
import { bbox, bboxesTouch, piecesOverlap, polygonDistance, transformPolygon } from "./geometry";
import { mixStatus } from "./mix";
import { BASEMENT, PARKING, elementPieces } from "./elements";

export const MIN_GAP = 3; // metres required between buildings

/** The pieces of a building's footprint in site coordinates: [{ poly, box }] */
export function footprintPieces(building, templateById, layout = buildLayout(building, templateById)) {
  const pose = { x: building.x, z: building.z, rotation: building.rotation };
  return layout.pieces.map((local) => {
    const poly = transformPolygon(local, pose);
    return { poly, box: bbox(poly) };
  });
}

// Axis-aligned box of the whole rotated footprint (cheap pre-check and used for sizes/duplicating)
export function footprint(building, templateById) {
  const pieces = footprintPieces(building, templateById);
  const box = bbox(pieces.flatMap((p) => p.poly));
  return { x1: box.x1, x2: box.x2, z1: box.y1, z2: box.y2, w: box.w, l: box.l };
}

function insideSite(pieces, site) {
  return pieces.every(({ poly }) => poly.every(([x, y]) => x >= -1e-9 && y >= -1e-9 && x <= site.width + 1e-9 && y <= site.length + 1e-9));
}

function nearestDistance(a, b) {
  let best = Infinity;
  for (const pa of a) {
    for (const pb of b) {
      if (!bboxesTouch(pa.box, pb.box, best)) continue;
      best = Math.min(best, polygonDistance(pa.poly, pb.poly));
      if (best === 0) return 0;
    }
  }
  return best;
}

const overlapping = (a, b) => a.some((pa) => b.some((pb) => piecesOverlap(pa, pb)));
const boxOf = (pieces) => bbox(pieces.flatMap((p) => p.poly));

/**
 * Returns { [id]: [{ level: "error" | "warn" | "info", code, text }] } for buildings AND site elements.
 * An empty list means valid. "info" never changes the status colour; it only explains something.
 */
export function validateAll(buildings, site, templates, elements = []) {
  const templateById = Object.fromEntries(templates.map((t) => [t.id, t]));
  const all = buildings.map((b) => {
    const pieces = footprintPieces(b, templateById);
    return { pieces, box: boxOf(pieces) };
  });
  const result = {};

  buildings.forEach((b, i) => {
    const messages = [];
    const mine = all[i];

    if (!insideSite(mine.pieces, site)) {
      messages.push({ level: "error", code: "OUTSIDE", text: `${b.name} is outside the site boundary`, fix: "Drag it back inside the site, or make the site larger." });
    }

    buildings.forEach((other, j) => {
      if (i === j) return;
      const theirs = all[j];
      if (!bboxesTouch(mine.box, theirs.box, MIN_GAP)) return; // far apart: nothing to check

      if (overlapping(mine.pieces, theirs.pieces)) {
        messages.push({ level: "error", code: "COLLISION", text: `${b.name} overlaps ${other.name}`, fix: `Move one of them away; keep at least ${MIN_GAP} m between buildings.` });
      } else if (nearestDistance(mine.pieces, theirs.pieces) < MIN_GAP) {
        messages.push({ level: "warn", code: "TOO_CLOSE", text: `${b.name} is less than ${MIN_GAP} m from ${other.name}`, fix: "Move them further apart." });
      }
    });

    // a parking area may not sit under a tower (a basement may: that is its purpose)
    elements.filter((e) => e.type === PARKING).forEach((e) => {
      const pieces = elementPieces(e);
      if (bboxesTouch(mine.box, boxOf(pieces)) && overlapping(mine.pieces, pieces)) {
        messages.push({ level: "error", code: "COLLISION", text: `${b.name} overlaps ${e.name}`, fix: "Move the building or the parking area." });
      }
    });

    const shares = b.distribution.map((d) => ({ d, t: effectiveTemplate(d, templateById) })).filter((x) => x.t);
    const used = shares.map((x) => x.t);
    const maxFloors = used.length ? Math.min(...used.map((t) => t.maxFloors)) : Infinity;
    if (b.floors > maxFloors) {
      messages.push({ level: "error", code: "FLOORS", text: `${b.name} has ${b.floors} floors but its templates allow at most ${maxFloors}`, fix: "Reduce the number of floors, or choose a template that allows more." });
    }

    // never a silent rectangle: broken geometry is an error, a missing footprint is said out loud
    used.forEach((t) => {
      if (geometryIssues(t).length) {
        messages.push({ level: "error", code: "BAD_GEOMETRY", text: `${b.name}: the footprint of "${t.name}" is invalid`, fix: "Open the template on the Templates page and correct or re-trace its footprint." });
      } else if (!t.geometry && (t.imageKey || t.floorPlanImage)) {
        messages.push({ level: "warn", code: "NO_FOOTPRINT", text: `${b.name}: "${t.name}" has a floor-plan image but no confirmed footprint, so it is drawn as a plain rectangle`, fix: "Edit the template and confirm its footprint." });
      }
    });

    // a template edited after the building was placed: the building still shows its own copy until told otherwise
    shares.forEach(({ d, t }) => {
      if (isTemplateStale(d, templateById)) {
        messages.push({ level: "warn", code: "STALE_TEMPLATE", text: `${b.name} uses an older version of "${t.name}"`, fix: "Select the building and choose Update building to use the latest geometry." });
      }
    });

    const mix = mixStatus(b.distribution);
    if (!mix.valid) {
      messages.push({ level: "error", code: "MIX", text: `${b.name}: apartment mix ${mix.message.toLowerCase()} (it must total 100%)`, fix: "Adjust the percentages in Apartment mix until the total is 100%." });
    }

    result[b.id] = dedupe(messages);
  });

  elements.forEach((e) => {
    const messages = [];
    const pieces = elementPieces(e);
    if (!insideSite(pieces, site)) {
      messages.push({ level: "error", code: "OUTSIDE", text: `${e.name} is outside the site boundary`, fix: "Drag it back inside the site, or make the site larger." });
    }
    elements.forEach((o) => {
      if (o === e || o.type !== e.type) return;
      if (o.id > e.id) return; // report each pair once, on the later element
      if (overlapping(pieces, elementPieces(o))) {
        messages.push({ level: "error", code: "COLLISION", text: `${e.name} overlaps ${o.name}`, fix: "Move one of them away." });
      }
    });
    if (e.type === PARKING) {
      buildings.forEach((b, i) => {
        if (bboxesTouch(boxOf(pieces), all[i].box) && overlapping(pieces, all[i].pieces)) {
          messages.push({ level: "error", code: "COLLISION", text: `${e.name} overlaps ${b.name}`, fix: "Move the parking area or the building." });
        }
      });
    }
    if (e.type === BASEMENT && !buildings.some((b, i) => bboxesTouch(boxOf(pieces), all[i].box) && overlapping(pieces, all[i].pieces))) {
      messages.push({ level: "info", code: "EMPTY_BASEMENT", text: "No tower stands over this basement yet." });
    }
    result[e.id] = dedupe(messages);
  });

  return result;
}

function dedupe(messages) {
  const seen = new Set();
  return messages.filter((m) => !seen.has(m.text) && seen.add(m.text));
}

// "error" > "warn" > "ok" ("info" does not count)
export function statusOf(messages = []) {
  if (messages.some((m) => m.level === "error")) return "error";
  return messages.some((m) => m.level === "warn") ? "warn" : "ok";
}

export const hasMixError = (messages = []) => messages.some((m) => m.code === "MIX");
