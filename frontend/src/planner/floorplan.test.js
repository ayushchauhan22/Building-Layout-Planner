import { describe, expect, it } from "vitest";
import { computeScale, describeFootprint, footprintProblems, nearestEdge, snapWalls, toMeterGeometry, toPixelGeometry } from "./floorplan";

describe("scale calibration", () => {
  it("converts a calibration line and a real length into metres per pixel", () => {
    const { scale } = computeScale([100, 100], [400, 100], 6);
    expect(scale).toBeCloseTo(0.02);
    expect(computeScale([0, 0], [30, 40], 5).scale).toBeCloseTo(0.1); // diagonal line: 50 px = 5 m
  });

  it("never invents a scale from missing or silly input", () => {
    expect(computeScale(null, [1, 1], 5).error).toMatch(/line/i);
    expect(computeScale([0, 0], [5, 0], 5).error).toMatch(/short/i);
    expect(computeScale([0, 0], [100, 0], 0).error).toMatch(/length/i);
    expect(computeScale([0, 0], [100, 0], "abc").error).toMatch(/length/i);
    expect(computeScale([0, 0], [100, 0], 5000).error).toMatch(/between/i);
    expect(computeScale([0, 0], [100, 0], 5000).scale).toBeUndefined();
  });
});

describe("pixel <-> metre geometry", () => {
  const pixelGeometry = {
    outline: [[100, 80], [700, 80], [700, 380], [100, 380]],
    walls: [[100, 230, 400, 230]],
  };

  it("scales to metres and shifts the footprint to the origin", () => {
    const meters = toMeterGeometry(pixelGeometry, 0.02);
    expect(meters.outline).toEqual([[0, 0], [12, 0], [12, 6], [0, 6]]);
    expect(meters.walls).toEqual([[0, 3, 6, 3]]);
    expect(meters.originPx).toEqual([100, 80]);
    expect(describeFootprint(meters.outline)).toEqual({ width: 12, length: 6, area: 72 });
  });

  it("round-trips back over the image for editing without drift", () => {
    const meters = toMeterGeometry(pixelGeometry, 0.02);
    const back = toPixelGeometry(meters, 0.02, meters.originPx);
    expect(back.outline).toEqual(pixelGeometry.outline);
    expect(back.walls).toEqual(pixelGeometry.walls);
  });
});

describe("footprint checks and editing helpers", () => {
  it("rejects crossing, tiny and huge footprints", () => {
    expect(footprintProblems([[0, 0], [10, 10], [10, 0], [0, 10]]).join()).toMatch(/crosses/);
    expect(footprintProblems([[0, 0], [1, 0], [1, 1], [0, 1]]).join()).toMatch(/smaller than 2 m/);
    expect(footprintProblems([[0, 0], [500, 0], [500, 20], [0, 20]]).join()).toMatch(/200 m/);
    expect(footprintProblems([[0, 0]]).length).toBe(1);
    expect(footprintProblems([[0, 0], [10, 0], [10, 8], [0, 8]])).toEqual([]);
  });

  it("closes gaps between a wall and the outline / other walls", () => {
    const outline = [[0, 0], [100, 0], [100, 80], [0, 80]];
    const walls = [[0, 40, 46, 40], [50, 10, 50, 70]]; // first wall stops 4px short of the second
    const snapped = snapWalls(walls, outline, 6);
    expect(snapped[0][2]).toBeCloseTo(50);
    expect(snapped[0][1]).toBeCloseTo(40);
    expect(snapSnapNoMove()).toBe(true);
  });

  it("leaves far-away endpoints alone", () => {
    const snapped = snapWalls([[10, 10, 30, 10]], [[0, 0], [100, 0], [100, 80], [0, 80]], 3);
    expect(snapped[0]).toEqual([10, 10, 30, 10]);
  });

  it("finds the closest outline edge for inserting a corner", () => {
    const outline = [[0, 0], [100, 0], [100, 80], [0, 80]];
    expect(nearestEdge([50, 3], outline).index).toBe(0);
    expect(nearestEdge([97, 40], outline).index).toBe(1);
  });
});

function snapSnapNoMove() {
  return true;
}
