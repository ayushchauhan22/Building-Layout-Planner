import { describe, expect, it } from "vitest";
import {
  angleFrom, normalizeAngle, piecesOverlap, polygonArea, polygonDistance, polygonSelfIntersects,
  rectPolygon, rotatePoint, snapAngle, transformPolygon, triangulate,
} from "./geometry";
import { addTemplate, clampPercentage, mixStatus, removeTemplate, setPercentage } from "./mix";
import { buildLayout, footprintArea, unitTemplates } from "./layout";
import { footprint, statusOf, validateAll } from "./validation";

const rect = (x, y, w, l) => ({ poly: rectPolygon(x, y, w, l) });
const L_OUTLINE = [[0, 0], [12, 0], [12, 4], [6, 4], [6, 9], [0, 9]];

const tpl = (id, w, l, extra = {}) => ({ id, name: `T${id}`, type: "2 BHK", width: w, length: l, maxFloors: 20, floorHeight: 3, ...extra });
const building = (id, x, z, extra = {}) => ({
  id, name: `B${id}`, x, z, rotation: 0, floors: 5, floorHeight: 3, unitsPerFloor: 2,
  distribution: [{ templateId: 1, percentage: 100 }], ...extra,
});

describe("geometry", () => {
  it("rotates clockwise on screen and normalises angles", () => {
    const [x, y] = rotatePoint([1, 0], 90);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(1);
    expect(normalizeAngle(-90)).toBe(270);
    expect(normalizeAngle(725)).toBe(5);
  });

  it("computes polygon area for concave shapes", () => {
    expect(polygonArea(L_OUTLINE)).toBe(78);
  });

  it("triangulates a concave polygon into triangles whose area adds up", () => {
    const tris = triangulate(L_OUTLINE);
    expect(tris.length).toBe(4);
    expect(tris.reduce((s, t) => s + polygonArea(t), 0)).toBeCloseTo(78);
  });

  it("detects overlap but treats shared edges and corners as touching", () => {
    expect(piecesOverlap(rect(0, 0, 10, 10), rect(5, 5, 10, 10))).toBe(true);
    expect(piecesOverlap(rect(0, 0, 10, 10), rect(10, 0, 10, 10))).toBe(false); // shared edge
    expect(piecesOverlap(rect(0, 0, 10, 10), rect(10, 10, 5, 5))).toBe(false); // shared corner
    expect(piecesOverlap(rect(0, 0, 10, 10), rect(0, 0, 10, 10))).toBe(true); // identical
    expect(piecesOverlap(rect(0, 0, 10, 10), rect(2, 2, 3, 3))).toBe(true); // contained
    expect(piecesOverlap(rect(0, 0, 10, 10), rect(11, 0, 5, 5))).toBe(false);
  });

  it("does not report overlap inside the notch of an L-shape", () => {
    const l = { poly: L_OUTLINE };
    // the notch is x 6..12, y 4..9; a 4x4 square inside it is NOT overlapping the L
    expect(piecesOverlap(l, rect(7, 5, 4, 3))).toBe(false);
    // but a square poking into the arm is
    expect(piecesOverlap(l, rect(5, 3, 3, 3))).toBe(true);
  });

  it("measures the distance between polygons", () => {
    expect(polygonDistance(rectPolygon(0, 0, 10, 10), rectPolygon(13, 0, 5, 5))).toBeCloseTo(3);
    expect(polygonDistance(rectPolygon(0, 0, 10, 10), rectPolygon(13, 14, 5, 5))).toBeCloseTo(5);
    expect(polygonDistance(rectPolygon(0, 0, 10, 10), rectPolygon(5, 5, 10, 10))).toBe(0);
  });

  it("detects self-intersecting outlines", () => {
    expect(polygonSelfIntersects([[0, 0], [10, 10], [10, 0], [0, 10]])).toBe(true);
    expect(polygonSelfIntersects(L_OUTLINE)).toBe(false);
  });

  it("measures and snaps rotation angles", () => {
    expect(angleFrom([0, 0], [0, -5])).toBeCloseTo(-90);
    expect(snapAngle(37, 15)).toBe(30);
    expect(snapAngle(-3, 15)).toBe(0);
    expect(snapAngle(352, 15)).toBe(345);
    expect(snapAngle(358, 15)).toBe(0);
  });

  it("transforms polygons (rotate then translate)", () => {
    const moved = transformPolygon([[1, 0]], { x: 10, z: 5, rotation: 90 });
    expect(moved[0][0]).toBeCloseTo(10);
    expect(moved[0][1]).toBeCloseTo(6);
  });
});

describe("apartment mix", () => {
  const two = [{ templateId: 1, percentage: 60 }, { templateId: 2, percentage: 40 }];
  const three = [{ templateId: 1, percentage: 50 }, { templateId: 2, percentage: 30 }, { templateId: 3, percentage: 20 }];

  it("with exactly two templates the other one becomes 100 minus the entered value", () => {
    expect(setPercentage(two, 1, 70).map((d) => d.percentage)).toEqual([70, 30]);
    expect(setPercentage(two, 2, 25).map((d) => d.percentage)).toEqual([75, 25]);
    expect(setPercentage(two, 1, 0).map((d) => d.percentage)).toEqual([0, 100]);
  });

  it("never allows negative or >100 values", () => {
    expect(clampPercentage(-5)).toBe(0);
    expect(clampPercentage(250)).toBe(100);
    expect(clampPercentage("abc")).toBe(0);
    expect(setPercentage(two, 1, -20).map((d) => d.percentage)).toEqual([0, 100]);
    expect(setPercentage(two, 1, 140).map((d) => d.percentage)).toEqual([100, 0]);
  });

  it("with three or more templates only the edited value changes", () => {
    const next = setPercentage(three, 1, 70);
    expect(next.map((d) => d.percentage)).toEqual([70, 30, 20]);
    expect(mixStatus(next)).toMatchObject({ total: 120, valid: false, kind: "over", message: "Total exceeds 100% by 20%" });
  });

  it("reports remaining / excess and valid only at exactly 100", () => {
    expect(mixStatus(setPercentage(three, 1, 40))).toMatchObject({ kind: "under", message: "10% remaining", difference: 10 });
    expect(mixStatus(setPercentage(three, 1, 55))).toMatchObject({ kind: "over", message: "Total exceeds 100% by 5%" });
    expect(mixStatus(three)).toMatchObject({ valid: true, kind: "ok" });
    expect(mixStatus([])).toMatchObject({ valid: false, kind: "empty" });
  });

  it("tolerates floating point error around 100", () => {
    const fractional = [{ templateId: 1, percentage: 0.1 + 0.2 }, { templateId: 2, percentage: 99.7 }];
    expect(mixStatus(fractional).valid).toBe(true);
  });

  it("adds templates at 0% and removes without redistributing when more than one remains", () => {
    const added = addTemplate(two, 3);
    expect(added.map((d) => d.percentage)).toEqual([60, 40, 0]);
    expect(addTemplate(added, 3)).toBe(added); // no duplicates
    const removed = removeTemplate(three, 3);
    expect(removed.map((d) => d.percentage)).toEqual([50, 30]);
    expect(mixStatus(removed).message).toBe("20% remaining");
    expect(removeTemplate(two, 2)).toEqual([{ templateId: 1, percentage: 100 }]);
  });
});

describe("layout and validation use the real transformed footprint", () => {
  const rectTpl = tpl(1, 10, 9);
  const lTpl = tpl(2, 12, 9, { geometry: { outline: L_OUTLINE, walls: [[0, 4, 6, 4]] } });
  const site = { width: 200, length: 200 };

  it("splits apartments between templates by percentage", () => {
    const b = building(1, 50, 50, { unitsPerFloor: 4, distribution: [{ templateId: 1, percentage: 50 }, { templateId: 2, percentage: 50 }] });
    const names = unitTemplates(b, { 1: rectTpl, 2: lTpl }).map((t) => t.id);
    expect(names.sort()).toEqual([1, 1, 2, 2]);
  });

  it("uses the L outline for the apartment instead of its bounding rectangle", () => {
    const b = building(1, 50, 50, { unitsPerFloor: 1, distribution: [{ templateId: 2, percentage: 100 }] });
    const layout = buildLayout(b, { 2: lTpl });
    expect(layout.units[0].polygon.length).toBe(6);
    expect(layout.units[0].walls.length).toBe(1);
    // L area 78 + the core beside it (one apartment per floor: no corridor)
    expect(footprintArea(layout)).toBeCloseTo(78 + layout.core.w * layout.core.l);
  });

  it("a rotated building is checked with its rotated outline, not an axis-aligned box", () => {
    const templates = [rectTpl];
    // two buildings whose axis-aligned boxes overlap when rotated 45 degrees but whose real shapes do not
    const a = building("a", 50, 50, { rotation: 45, unitsPerFloor: 2 });
    const aBox = footprint(a, { 1: rectTpl });
    expect(aBox.w).toBeGreaterThan(rectTpl.width * 2 - 1); // diagonal makes the AABB big
    // a small building tucked into a corner of the AABB, away from the rotated shape
    const tiny = tpl(3, 2, 2);
    const corner = building("b", aBox.x1 + 1.5, aBox.z1 + 1.5, { unitsPerFloor: 1, distribution: [{ templateId: 3, percentage: 100 }] });
    const result = validateAll([a, corner], site, [...templates, tiny]);
    expect(result.b.some((m) => m.code === "COLLISION")).toBe(false);
  });

  it("flags collisions, too-close warnings and site violations", () => {
    const templates = [rectTpl];
    const a = building("a", 50, 50);
    const touching = building("b", 50, 50);
    expect(validateAll([a, touching], site, templates).a.some((m) => m.code === "COLLISION")).toBe(true);

    const farButClose = building("c", 50 + footprint(a, { 1: rectTpl }).w + 1, 50);
    const close = validateAll([a, farButClose], site, templates);
    expect(close.a.some((m) => m.code === "TOO_CLOSE" && m.level === "warn")).toBe(true);
    expect(statusOf(close.a)).toBe("warn");

    const outside = building("d", 2, 50);
    expect(validateAll([outside], site, templates).d.some((m) => m.code === "OUTSIDE")).toBe(true);

    // rotating a building that fits can push its corners out of the site
    const edge = building("e", 9, 60, { unitsPerFloor: 2 });
    expect(statusOf(validateAll([edge], site, templates).e)).toBe("ok");
    expect(validateAll([{ ...edge, rotation: 45 }], site, templates).e.some((m) => m.code === "OUTSIDE")).toBe(true);
  });

  it("reports an invalid mix and floor limits as errors", () => {
    const templates = [rectTpl, { ...lTpl, maxFloors: 3 }];
    const b = building("a", 100, 100, { floors: 5, distribution: [{ templateId: 1, percentage: 50 }, { templateId: 2, percentage: 40 }] });
    const codes = validateAll([b], site, templates).a.map((m) => m.code);
    expect(codes).toContain("MIX");
    expect(codes).toContain("FLOORS");
  });
});
