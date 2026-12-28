import { describe, expect, it } from "vitest";
import { applyNameSuggestions, cleanLine, guessRoomType, matchNamesToRooms } from "./ocr";
import { compareSaved } from "./templateVerify";
import { geometrySignature, refreshRooms, roomIssues } from "./rooms";
import { buildLayout, CORE_WIDTH, CORRIDOR } from "./layout";
import { piecesOverlap, polygonArea, rectPolygon } from "./geometry";
import { replaceTemplate } from "./mix";
import { validateAll } from "./validation";

const L_OUTLINE = [[0, 0], [12, 0], [12, 4], [6, 4], [6, 9], [0, 9]];
const tpl = (id, w, l, extra = {}) => ({ id, name: `T${id}`, type: "2 BHK", width: w, length: l, maxFloors: 20, floorHeight: 3, ...extra });
const building = (extra = {}) => ({
  id: "b", name: "Tower A", x: 60, z: 45, rotation: 0, floors: 5, floorHeight: 3, unitsPerFloor: 4,
  distribution: [{ templateId: 1, percentage: 100 }], ...extra,
});
const line = (text, x0, y0, x1, y1, confidence = 90) => ({
  text, confidence, bbox: { x0, y0, x1, y1 }, words: text.split(" ").map((t) => ({ text: t, confidence })),
});

describe("reading room names from the picture", () => {
  it("keeps real names and drops measurements, noise and uncertain words", () => {
    expect(cleanLine(line("MASTER BEDROOM", 0, 0, 10, 2))).toBe("Master Bedroom");
    expect(cleanLine(line("12'0\" x 10'6\"", 0, 0, 10, 2))).toBeNull();
    expect(cleanLine(line("3.5m", 0, 0, 10, 2))).toBeNull();
    expect(cleanLine(line("KITCHEN", 0, 0, 10, 2, 30))).toBeNull(); // too uncertain: never guessed
    expect(cleanLine(line("FLOOR PLAN", 0, 0, 10, 2))).toBeNull(); // the drawing's title, not a room
    expect(cleanLine(line("A1", 0, 0, 10, 2))).toBeNull();
  });

  it("guesses the room type only when a keyword says so", () => {
    expect(guessRoomType("Master Bedroom")).toBe("BEDROOM");
    expect(guessRoomType("Toilet")).toBe("BATHROOM");
    expect(guessRoomType("Drawing Room")).toBe("LIVING");
    expect(guessRoomType("Pooja")).toBeNull();
  });

  const rooms = [
    { id: "r1", name: "", type: null, polygon: rectPolygon(0, 0, 100, 100) },
    { id: "r2", name: "", type: null, polygon: rectPolygon(100, 0, 100, 100) },
    { id: "r3", name: "Study (typed)", type: "STUDY", polygon: rectPolygon(0, 100, 100, 100) },
  ];

  it("attaches each recognised line to the room that contains it and joins stacked lines", () => {
    const lines = [
      line("MASTER", 30, 40, 70, 52),
      line("BEDROOM", 30, 54, 70, 66),
      line("12' x 10'", 30, 70, 70, 80),
      line("KITCHEN", 120, 40, 180, 55),
      line("BALCONY", 30, 140, 90, 155), // inside r3, which the user already named
      line("GARDEN", 400, 400, 450, 420), // outside every room
    ];
    const hits = matchNamesToRooms(lines, rooms);
    expect(hits.find((h) => h.roomId === "r1")).toMatchObject({ name: "Master Bedroom", type: "BEDROOM" });
    expect(hits.find((h) => h.roomId === "r2")).toMatchObject({ name: "Kitchen", type: "KITCHEN" });
    expect(hits.some((h) => h.name === "Garden")).toBe(false);

    const { rooms: next, applied } = applyNameSuggestions(rooms, hits);
    expect(applied).toBe(2);
    expect(next[2].name).toBe("Study (typed)"); // never overwrites the user's own naming
    expect(next[0].nameSource).toBe("image");
  });

  it("invents nothing when no text matches a room", () => {
    expect(matchNamesToRooms([line("NORTH", 400, 400, 450, 420)], rooms)).toEqual([]);
    expect(applyNameSuggestions(rooms, []).applied).toBe(0);
  });
});

describe("saved geometry is compared with the confirmed one", () => {
  const sent = {
    outline: [[0, 0], [10, 0], [10, 8], [0, 8]],
    walls: [[5, 0, 5, 8], [5, 0, 5, 8], [0, 4, 0.05, 4]],
    rooms: [{ id: "r1", name: "Living", type: "LIVING", polygon: [[0, 0], [5, 0], [5, 8], [0, 8]] }],
  };

  it("passes when the server stored what was sent (dropping the duplicate and the 5 cm stub it always drops)", () => {
    const stored = { outline: sent.outline, walls: [[5, 0, 5, 8]], rooms: [{ id: "r1", name: "Living", type: "LIVING" }] };
    expect(compareSaved(sent, stored)).toEqual({ verified: true, mismatches: [] });
  });

  it("reports changed outlines, walls and room names", () => {
    const stored = { outline: [[0, 0], [10, 0], [10, 9], [0, 9]], walls: [], rooms: [{ id: "r1", name: "Hall", type: "LIVING" }] };
    const result = compareSaved(sent, stored);
    expect(result.verified).toBe(false);
    expect(result.mismatches.join(" ")).toContain("outline");
    expect(result.mismatches.join(" ")).toContain("walls");
    expect(result.mismatches.join(" ")).toContain("Hall");
  });
});

describe("rooms follow the current walls", () => {
  const outline = [[0, 0], [400, 0], [400, 300], [0, 300]];
  const partition = [200, 0, 200, 300];

  it("rebuilds rooms after a wall edit and carries names over by position", () => {
    const before = { outline, walls: [partition], rooms: [] };
    const rooms = refreshRooms(before, []).map((r, i) => ({ ...r, name: i === 0 ? "Left room" : "Right room", type: "BEDROOM" }));
    expect(rooms).toHaveLength(2);

    // the user moves the partition: still two rooms, and each keeps its own name
    const moved = { outline, walls: [[260, 0, 260, 300]], rooms };
    const after = refreshRooms(moved, rooms);
    expect(after).toHaveLength(2);
    const left = after.find((r) => r.polygon.every(([x]) => x <= 262));
    expect(left.name).toBe(rooms.find((r) => r.polygon.every(([x]) => x <= 202)).name);
  });

  it("merges the rooms when the wall is deleted, instead of keeping the old two", () => {
    const rooms = refreshRooms({ outline, walls: [partition], rooms: [] }, []);
    const deleted = refreshRooms({ outline, walls: [], rooms }, rooms);
    expect(deleted).toHaveLength(1);
    expect(polygonArea(deleted[0].polygon)).toBeGreaterThan(0.9 * 400 * 300);
  });

  it("changes the signature when a wall changes, so stale rooms can be told apart", () => {
    expect(geometrySignature({ outline, walls: [partition] })).not.toBe(geometrySignature({ outline, walls: [[260, 0, 260, 300]] }));
  });

  it("lists only real problems with a way to fix each", () => {
    const fine = [{ id: "a", name: "Hall", polygon: rectPolygon(10, 10, 50, 50) }];
    expect(roomIssues(fine, outline)).toEqual([]);
    const outside = [{ id: "a", name: "Hall", polygon: rectPolygon(900, 900, 50, 50) }];
    const issues = roomIssues(outside, outline);
    expect(issues[0].code).toBe("OUTSIDE");
    expect(issues[0].message).toContain("Hall");
    expect(issues[0].message).toMatch(/Delete|Refresh/);
    const overlap = [{ id: "a", polygon: rectPolygon(10, 10, 80, 80) }, { id: "b", polygon: rectPolygon(20, 20, 40, 40) }];
    expect(roomIssues(overlap, outline).some((i) => i.code === "OVERLAP")).toBe(true);
  });
});

describe("circulation: one shared corridor, lift and stairs in the middle", () => {
  const rect = tpl(1, 9, 8);
  const lShape = tpl(2, 12, 9, { geometry: { outline: L_OUTLINE, walls: [[0, 4, 6, 4]], rooms: [] } });
  const polygons = (layout) => [
    ...layout.units.map((u) => u.polygon),
    ...layout.corridors.map((c) => rectPolygon(c.x, c.z, c.w, c.l)),
    rectPolygon(layout.core.x, layout.core.z, layout.core.w, layout.core.l),
  ];
  const noOverlaps = (list) => list.every((a, i) => list.slice(i + 1).every((b) => !piecesOverlap({ poly: a }, { poly: b })));
  const inside = (layout, polys) => polys.every((poly) => poly.every(([x, z]) => x >= -layout.w / 2 - 1e-6 && x <= layout.w / 2 + 1e-6 && z >= -layout.l / 2 - 1e-6 && z <= layout.l / 2 + 1e-6));

  it("puts apartments on both sides of a continuous corridor with the core in the middle", () => {
    const layout = buildLayout(building(), { 1: rect });
    expect(layout.units).toHaveLength(4);
    expect(layout.units.filter((u) => u.row === 0)).toHaveLength(2);
    expect(layout.units.filter((u) => u.row === 1)).toHaveLength(2);
    // one apartment per side of the core on each row
    expect(layout.units.filter((u) => u.side === "left")).toHaveLength(2);
    expect(layout.corridors).toHaveLength(2);
    expect(layout.core.w).toBe(CORE_WIDTH);
    // the corridor reaches the core from both sides and is as deep as CORRIDOR
    const [left, right] = layout.corridors;
    expect(left.x + left.w).toBeCloseTo(layout.core.x);
    expect(right.x).toBeCloseTo(layout.core.x + layout.core.w);
    expect(left.l).toBe(CORRIDOR);
    // apartments are on both sides of the corridor
    const above = layout.units.filter((u) => u.z + u.l <= left.z + 1e-6);
    const below = layout.units.filter((u) => u.z >= left.z + left.l - 1e-6);
    expect(above.length + below.length).toBe(4);
    // lift and stairs are inside the core, side by side
    expect(layout.lift.x).toBeCloseTo(layout.core.x);
    expect(layout.stairs.x).toBeCloseTo(layout.core.x + CORE_WIDTH / 2);
  });

  it("never lets parts overlap or leave the floorplate, for several mixes", () => {
    for (const unitsPerFloor of [1, 2, 3, 4, 5, 6, 7]) {
      const layout = buildLayout(building({ unitsPerFloor, distribution: [{ templateId: 1, percentage: 60 }, { templateId: 2, percentage: 40 }] }), { 1: rect, 2: lShape });
      const polys = polygons(layout);
      expect(inside(layout, polys), `${unitsPerFloor} per floor stays inside`).toBe(true);
      expect(noOverlaps(polys), `${unitsPerFloor} per floor has no overlaps`).toBe(true);
    }
  });

  it("keeps every confirmed outline as it is (nothing is stretched into a block)", () => {
    const layout = buildLayout(building({ unitsPerFloor: 2, distribution: [{ templateId: 2, percentage: 100 }] }), { 2: lShape });
    layout.units.forEach((u) => {
      expect(u.polygon).toHaveLength(6);
      expect(polygonArea(u.polygon)).toBeCloseTo(78);
    });
  });

  it("has no corridor when there is a single apartment per floor, only the core beside it", () => {
    const layout = buildLayout(building({ unitsPerFloor: 1 }), { 1: rect });
    expect(layout.corridors).toHaveLength(0);
    expect(layout.circulation.sharedCorridor).toBe(false);
    expect(noOverlaps(polygons(layout))).toBe(true);
  });
});

describe("mix: changing a template and validation messages", () => {
  it("replaces one template and keeps its percentage; a template already in the mix cannot be chosen twice", () => {
    const mix = [{ templateId: 1, percentage: 60 }, { templateId: 2, percentage: 40 }];
    expect(replaceTemplate(mix, 1, 3)).toEqual([{ templateId: 3, percentage: 60 }, { templateId: 2, percentage: 40 }]);
    expect(replaceTemplate(mix, 1, 2)).toBe(mix);
    expect(replaceTemplate(mix, 1, 1)).toBe(mix);
  });

  const site = { width: 200, length: 200 };
  const rect = tpl(1, 9, 8);

  it("a valid design has no messages at all", () => {
    const result = validateAll([building()], site, [rect]);
    expect(result.b).toEqual([]);
  });

  it("problems name the object and say what to do next", () => {
    const outside = validateAll([building({ x: 2 })], site, [rect]).b.find((m) => m.code === "OUTSIDE");
    expect(outside.text).toContain("Tower A");
    expect(outside.fix).toMatch(/inside|larger/);
    const overlap = validateAll([building(), building({ id: "c", name: "Tower C" })], site, [rect]).b.find((m) => m.code === "COLLISION");
    expect(overlap.text).toContain("Tower A");
    expect(overlap.text).toContain("Tower C");
    expect(overlap.fix).toBeTruthy();
  });

  it("an edited template is a warning on the buildings that still use the old copy", () => {
    const old = { revision: 1, name: "T1", type: "2 BHK", color: "#8fa8e8", width: 9, length: 8, floorHeight: 3, maxFloors: 20, geometry: null };
    const b = building({ distribution: [{ templateId: 1, percentage: 100, snapshot: old }] });
    const result = validateAll([b], site, [{ ...rect, revision: 2 }]).b;
    expect(result.some((m) => m.code === "STALE_TEMPLATE" && m.level === "warn")).toBe(true);
    expect(validateAll([b], site, [{ ...rect, revision: 1 }]).b).toEqual([]);
  });
});
