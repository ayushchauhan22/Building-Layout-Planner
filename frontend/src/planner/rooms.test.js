import { describe, expect, it } from "vitest";
import { polygonArea } from "./geometry";
import { carryOverRoomMeta, defaultRoomName, describeRoom, detectRooms, geometrySignature, roomMetrics } from "./rooms";

// the seeded 2 BHK (9 x 9 m): five rooms
const TWO_BHK = {
  outline: [[0, 0], [9, 0], [9, 9], [0, 9]],
  walls: [[4, 0, 4, 4], [6, 0, 6, 9], [0, 4, 9, 4]],
};
const areas = (rooms) => rooms.map((r) => polygonArea(r.polygon)).sort((a, b) => a - b);

describe("room detection", () => {
  it("finds the five rooms of a 2 BHK with the right areas", () => {
    const rooms = detectRooms(TWO_BHK);
    expect(rooms.length).toBe(5);
    const found = areas(rooms);
    [8, 12, 15, 16, 30].forEach((expected, i) => expect(Math.abs(found[i] - expected) / expected).toBeLessThan(0.08));
    // the rooms tile the footprint (walls are shared out between neighbours)
    expect(found.reduce((a, b) => a + b, 0)).toBeGreaterThan(81 * 0.93);
  });

  it("a wall that stops short leaves a gap, so two rooms merge until the gap is closed", () => {
    const open = { ...TWO_BHK, walls: [[4, 0, 4, 2.5], [6, 0, 6, 9], [0, 4, 9, 4]] };
    expect(detectRooms(open).length).toBe(4);
    expect(detectRooms(TWO_BHK).length).toBe(5);
  });

  it("works on an L-shaped footprint and keeps the L shape of its rooms", () => {
    const l = { outline: [[0, 0], [12, 0], [12, 4], [6, 4], [6, 9], [0, 9]], walls: [[0, 4, 6, 4]] };
    const rooms = detectRooms(l);
    expect(rooms.length).toBe(2);
    const found = areas(rooms);
    expect(Math.abs(found[0] - 30) / 30).toBeLessThan(0.1); // lower wing 6 x 5
    expect(Math.abs(found[1] - 48) / 48).toBeLessThan(0.1); // top wing 12 x 4
  });

  it("a partition that is drawn on the centre line of a thick outer wall still separates the rooms", () => {
    // outline = OUTER face of 8 px walls (76..723 x 76..523), partitions on the wall centre lines (80, 240, 300, ...)
    const plan = {
      outline: [[76, 76], [724, 76], [724, 304], [404, 304], [404, 524], [76, 524]],
      walls: [[80, 300, 400, 300], [240, 80, 240, 300]],
    };
    const rooms = detectRooms(plan);
    expect(rooms.length).toBe(3);
  });

  it("returns nothing for a missing outline and one room for a plain rectangle", () => {
    expect(detectRooms({ outline: [], walls: [] })).toEqual([]);
    expect(detectRooms({ outline: TWO_BHK.outline, walls: [] }).length).toBe(1);
  });
});

describe("room metadata", () => {
  const room = { id: "a", name: "Kitchen", type: "KITCHEN", polygon: [[0, 0], [3, 0], [3, 2.7], [0, 2.7]] };

  it("measures rectangular rooms and labels them like 'Kitchen — 3.0 m × 2.7 m'", () => {
    const m = roomMetrics(room);
    expect(m.rectangular).toBe(true);
    expect(m.area).toBeCloseTo(8.1);
    expect(describeRoom(room)).toBe("Kitchen — 3.0 m × 2.7 m");
  });

  it("shows area for irregular rooms instead of pretending exact sizes", () => {
    const l = { name: "", type: "LIVING", polygon: [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]] };
    expect(roomMetrics(l).rectangular).toBe(false);
    expect(describeRoom(l)).toContain("27.0 m²");
    expect(describeRoom(l)).toContain("about");
  });

  it("entered sizes are notes that never change the geometry", () => {
    const noted = { ...room, enteredWidth: 3.2, enteredLength: 2.5 };
    expect(describeRoom(noted)).toBe("Kitchen — 3.2 m × 2.5 m");
    expect(roomMetrics(noted).area).toBeCloseTo(8.1);
  });

  it("numbers repeated room names and carries labels over after a re-detect", () => {
    expect(defaultRoomName("BEDROOM", [])).toBe("Bedroom");
    expect(defaultRoomName("BEDROOM", [{ type: "BEDROOM" }])).toBe("Bedroom 2");
    const old = [{ id: "keep", name: "Master", type: "BEDROOM", polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }];
    const fresh = [{ id: "r1", polygon: [[0.2, 0.2], [4.3, 0.2], [4.3, 4.1], [0.2, 4.1]] }, { id: "r2", polygon: [[5, 0], [9, 0], [9, 4], [5, 4]] }];
    const merged = carryOverRoomMeta(fresh, old);
    expect(merged[0]).toMatchObject({ id: "keep", name: "Master", type: "BEDROOM" });
    expect(merged[1].name).toBeUndefined();
  });

  it("signature changes when a wall moves", () => {
    const a = geometrySignature(TWO_BHK);
    const b = geometrySignature({ ...TWO_BHK, walls: [[4, 0, 4, 5], ...TWO_BHK.walls.slice(1)] });
    expect(a).not.toBe(b);
  });
});
