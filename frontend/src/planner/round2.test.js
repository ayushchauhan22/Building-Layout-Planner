import { describe, expect, it } from "vitest";
import { BASEMENT, PARKING, basementDepth, elementPieces, newElement, parkingBays } from "./elements";
import { cleanWalls, estimateScale, outlineIssues, removeDuplicateCorners, scaleFromDimension, wallIssues } from "./floorplan";
import { buildLayout, effectiveTemplate, geometryIssues, isTemplateStale, makeSnapshot } from "./layout";
import { statusOf, validateAll } from "./validation";

const L = [[0, 0], [12, 0], [12, 4], [6, 4], [6, 9], [0, 9]];
const tpl = (id, extra = {}) => ({ id, name: `T${id}`, type: "2 BHK", width: 9, length: 9, maxFloors: 20, floorHeight: 3, revision: 1, color: "#8fa8e8", geometry: { outline: [[0, 0], [9, 0], [9, 9], [0, 9]], walls: [], rooms: [] }, ...extra });
const building = (id, x, z, template, extra = {}) => ({
  id, name: `B${id}`, x, z, rotation: 0, floors: 5, floorHeight: 3, unitsPerFloor: 2,
  distribution: [{ templateId: template.id, percentage: 100, snapshot: makeSnapshot(template) }], ...extra,
});
const site = { width: 200, length: 200 };

describe("template snapshots: existing buildings never change silently", () => {
  it("a building keeps drawing the shape it was placed with after the template is edited", () => {
    const old = tpl(1, { geometry: { outline: L, walls: [], rooms: [] }, width: 12, length: 9 });
    const b = building("a", 50, 50, old);
    const edited = { ...old, revision: 2, name: "Renamed", geometry: { outline: [[0, 0], [9, 0], [9, 9], [0, 9]], walls: [], rooms: [] }, width: 9 };

    const layout = buildLayout(b, { 1: edited });
    expect(layout.units[0].polygon.length).toBe(6); // still the L
    expect(effectiveTemplate(b.distribution[0], { 1: edited }).name).toBe("T1");
    expect(isTemplateStale(b.distribution[0], { 1: edited })).toBe(true);
    expect(isTemplateStale(b.distribution[0], { 1: old })).toBe(false);

    // the explicit update action simply replaces the snapshot
    const updated = { ...b, distribution: [{ ...b.distribution[0], snapshot: makeSnapshot(edited) }] };
    expect(buildLayout(updated, { 1: edited }).units[0].polygon.length).toBe(4);
  });

  it("still renders when the live template no longer exists", () => {
    const t = tpl(1);
    const b = building("a", 50, 50, t);
    expect(buildLayout(b, {}).units.length).toBeGreaterThan(0);
  });
});

describe("invalid or missing geometry is never silently turned into a rectangle", () => {
  it("flags a broken outline as an error and marks the unit invalid", () => {
    const bad = tpl(1, { geometry: { outline: [[0, 0], [9, 9], [9, 0], [0, 9]], walls: [], rooms: [] } });
    expect(geometryIssues(bad).map((i) => i.code)).toContain("CROSSES");
    const b = building("a", 50, 50, bad);
    expect(buildLayout(b, { 1: bad }).units[0].invalid).toBe(true);
    const messages = validateAll([b], site, [bad])["a"];
    expect(messages.find((m) => m.code === "BAD_GEOMETRY")).toMatchObject({ level: "error" });
    expect(statusOf(messages)).toBe("error");
  });

  it("says so when a template has an image but no confirmed footprint, and says nothing about plain rectangles (not a problem)", () => {
    const withImage = tpl(1, { geometry: null, imageKey: "abc.png" });
    const plain = tpl(2, { geometry: null });
    expect(validateAll([building("a", 50, 50, withImage)], site, [withImage]).a.find((m) => m.code === "NO_FOOTPRINT")).toMatchObject({ level: "warn" });
    expect(validateAll([building("a", 50, 50, plain)], site, [plain]).a).toEqual([]);
    expect(statusOf(validateAll([building("a", 50, 50, plain)], site, [plain]).a)).toBe("ok");
  });

  it("finds duplicate corners and zero-length edges and can remove them", () => {
    const dup = [[0, 0], [10, 0], [10, 0], [10, 8], [0, 8]];
    expect(outlineIssues(dup).map((i) => i.code)).toContain("DUPLICATE");
    expect(outlineIssues(removeDuplicateCorners(dup))).toEqual([]);
    expect(outlineIssues([[0, 0], [10, 0]]).map((i) => i.code)).toEqual(["TOO_FEW"]);
    expect(outlineIssues([[0, 0], [1, 0], [1, 1], [0, 1]]).map((i) => i.code)).toContain("TOO_SMALL");
  });

  it("highlights open wall ends, duplicates and zero-length walls", () => {
    const outline = [[0, 0], [100, 0], [100, 80], [0, 80]];
    const walls = [[0, 40, 46, 40], [50, 10, 50, 70], [50, 10, 50, 70], [30, 30, 30, 30]];
    const issues = wallIssues(walls, outline, 3);
    expect(issues.filter((i) => i.code === "OPEN_END").length).toBeGreaterThan(0); // the wall that stops 4 px short
    expect(issues.some((i) => i.code === "DUPLICATE" && i.index === 2)).toBe(true);
    expect(issues.some((i) => i.code === "ZERO" && i.index === 3)).toBe(true);
    expect(cleanWalls(walls, 3).length).toBe(2);
  });
});

describe("dimensions without a scale page", () => {
  const outline = [[100, 80], [700, 80], [700, 380], [100, 380]]; // 600 x 300 px

  it("estimates a scale from the picture and lets the real width or length replace it", () => {
    expect(estimateScale(outline)).toBeCloseTo(10 / 600);
    expect(scaleFromDimension(outline, "w", 12)).toBeCloseTo(0.02);
    expect(scaleFromDimension(outline, "l", 6)).toBeCloseTo(0.02);
    expect(scaleFromDimension(outline, "w", 0)).toBeNull();
    expect(scaleFromDimension(outline, "w", 5000)).toBeNull();
    expect(scaleFromDimension(outline, "w", "abc")).toBeNull();
  });
});

describe("parking and basement elements", () => {
  const t = tpl(1);
  const tower = building("t", 60, 60, t);

  it("create sensible defaults and measures", () => {
    const p = newElement(PARKING, "el-1", 20, 20);
    const b = newElement(BASEMENT, "el-2", 20, 20, 2);
    expect(p).toMatchObject({ width: 30, length: 12, name: "Parking" });
    expect(b).toMatchObject({ levels: 1, name: "Basement 2" });
    expect(parkingBays(p)).toBe(13);
    expect(basementDepth({ ...b, levels: 3, levelHeight: 3 })).toBe(9);
    expect(elementPieces({ ...p, rotation: 90 })[0].box.w).toBeCloseTo(12);
  });

  it("parking may not overlap a tower, but a basement may sit under one", () => {
    const parkingOnTower = { ...newElement(PARKING, "el-1", 60, 60), width: 10, length: 10 };
    const basementUnder = { ...newElement(BASEMENT, "el-2", 60, 60), width: 40, length: 40 };
    const result = validateAll([tower], site, [t], [parkingOnTower, basementUnder]);
    expect(result["el-1"].some((m) => m.code === "COLLISION")).toBe(true);
    expect(result.t.some((m) => m.code === "COLLISION")).toBe(true);
    expect(result["el-2"].some((m) => m.level === "error")).toBe(false);
    expect(result["el-2"].some((m) => m.code === "EMPTY_BASEMENT")).toBe(false);
  });

  it("flags elements outside the site, overlapping each other, and rotated corners sticking out", () => {
    const outside = { ...newElement(PARKING, "el-1", 5, 100), width: 20, length: 10 };
    expect(validateAll([], site, [], [outside])["el-1"].some((m) => m.code === "OUTSIDE")).toBe(true);
    const a = newElement(PARKING, "el-1", 50, 50);
    const b = newElement(PARKING, "el-2", 55, 50);
    const both = validateAll([], site, [], [a, b]);
    expect(both["el-2"].some((m) => m.code === "COLLISION")).toBe(true);
    const edge = { ...newElement(PARKING, "el-3", 10.5, 100), width: 20, length: 20 };
    expect(validateAll([], site, [], [edge])["el-3"].some((m) => m.code === "OUTSIDE")).toBe(false);
    expect(validateAll([], site, [], [{ ...edge, rotation: 45 }])["el-3"].some((m) => m.code === "OUTSIDE")).toBe(true);
  });
});
