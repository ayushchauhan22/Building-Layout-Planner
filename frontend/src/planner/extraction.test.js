import { describe, expect, it } from "vitest";
import { bbox, polygonArea } from "./geometry";
import { extractFloorPlan, mergeWalls, otsuThreshold, rectilinearize, simplifyClosed, traceBoundary } from "./extraction";

// ---- tiny drawing helpers: white paper, black ink, RGBA like canvas ImageData ------------------------
function blank(width, height, paper = 255) {
  const data = new Uint8ClampedArray(width * height * 4).fill(paper);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { data, width, height };
}

function fillRect(image, x1, y1, x2, y2, value = 0) {
  for (let y = Math.max(0, y1); y <= Math.min(image.height - 1, y2); y++) {
    for (let x = Math.max(0, x1); x <= Math.min(image.width - 1, x2); x++) {
      const i = (y * image.width + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
    }
  }
}

// axis-aligned wall with thickness t, centred on the line
function wall(image, x1, y1, x2, y2, t = 6, value = 0) {
  const h = Math.floor(t / 2);
  fillRect(image, Math.min(x1, x2) - h, Math.min(y1, y2) - h, Math.max(x1, x2) + h, Math.max(y1, y2) + h, value);
}

function polylineWalls(image, points, t = 6, value = 0) {
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    wall(image, a[0], a[1], b[0], b[1], t, value);
  }
}

const near = (value, expected, tolerance = 10) => expect(Math.abs(value - expected)).toBeLessThanOrEqual(tolerance);

describe("extraction building blocks", () => {
  it("finds a threshold between dark ink and light paper", () => {
    const gray = new Uint8Array(1000).fill(250);
    for (let i = 0; i < 100; i++) gray[i] = 10;
    const t = otsuThreshold(gray);
    expect(t).toBeGreaterThanOrEqual(10);
    expect(t).toBeLessThan(250);
  });

  it("simplifies a traced rectangle to four corners", () => {
    const image = blank(100, 80);
    fillRect(image, 10, 10, 89, 69, 0);
    const mask = new Uint8Array(100 * 80);
    for (let y = 10; y <= 69; y++) for (let x = 10; x <= 89; x++) mask[y * 100 + x] = 1;
    const traced = traceBoundary(mask, 100, 80);
    expect(traced.length).toBeGreaterThan(200);
    const polygon = simplifyClosed(traced, 2);
    expect(polygon.length).toBe(4);
    const box = bbox(polygon);
    near(box.w, 79, 2);
    near(box.l, 59, 2);
  });

  it("straightens a wobbly L into six axis-aligned corners", () => {
    const wobbly = [[0, 0], [120, 2], [121, 40], [60, 41], [59, 90], [1, 91]];
    const clean = rectilinearize(wobbly);
    expect(clean).not.toBeNull();
    expect(clean.length).toBe(6);
    expect(polygonArea(clean)).toBeGreaterThan(7000);
    expect(rectilinearize([[0, 0], [100, 30], [60, 100], [-10, 60]])).toBeNull(); // not a rectilinear plan
  });

  it("merges collinear wall pieces and closes small gaps", () => {
    const merged = mergeWalls([[10, 50, 60, 50], [64, 50, 120, 50], [10, 90, 10, 140]], 8, 3);
    expect(merged).toContainEqual([10, 50, 120, 50]);
    expect(merged).toContainEqual([10, 90, 10, 140]);
    expect(merged.length).toBe(2);
  });
});

describe("extractFloorPlan", () => {
  it("detects a rectangular apartment and its internal walls", () => {
    const image = blank(700, 500);
    polylineWalls(image, [[60, 60], [640, 60], [640, 440], [60, 440]], 8);
    wall(image, 60, 250, 360, 250, 4); // horizontal partition
    wall(image, 360, 60, 360, 440, 4); // vertical partition
    const result = extractFloorPlan(image);

    expect(result.ok).toBe(true);
    expect(result.rating).not.toBe("failed");
    expect(result.outline.length).toBe(4);
    const box = bbox(result.outline);
    near(box.w, 588, 14); // outer face of the 8px walls
    near(box.l, 388, 14);
    expect(result.walls.length).toBeGreaterThanOrEqual(2);
    // one horizontal and one vertical partition were found
    expect(result.walls.some((s) => s[1] === s[3] && Math.abs(s[1] - 250) < 6)).toBe(true);
    expect(result.walls.some((s) => s[0] === s[2] && Math.abs(s[0] - 360) < 6)).toBe(true);
  });

  it("keeps a partition that runs on the same line as an outline edge (L-shaped plan with a cross wall)", () => {
    const image = blank(800, 600);
    polylineWalls(image, [[80, 80], [720, 80], [720, 300], [400, 300], [400, 520], [80, 520]], 8);
    wall(image, 80, 300, 400, 300, 4); // collinear with the outline edge 400..720 at y = 300
    wall(image, 240, 80, 240, 300, 4);
    const result = extractFloorPlan(image);
    expect(result.outline.length).toBe(6);
    expect(result.walls.some((s) => s[1] === s[3] && Math.abs(s[1] - 300) < 6 && Math.abs(s[2] - s[0]) > 200)).toBe(true);
    expect(result.walls.some((s) => s[0] === s[2] && Math.abs(s[0] - 240) < 6 && Math.abs(s[3] - s[1]) > 150)).toBe(true);
    // nothing is reported along the outer wall itself
    expect(result.walls.every((s) => !(s[1] === s[3] && Math.abs(s[1] - 80) < 12))).toBe(true);
  });

  it("keeps the non-rectangular shape of an L-shaped plan", () => {
    const image = blank(800, 600);
    const l = [[80, 80], [700, 80], [700, 300], [380, 300], [380, 520], [80, 520]];
    polylineWalls(image, l, 8);
    const result = extractFloorPlan(image);
    expect(result.ok).toBe(true);
    expect(result.outline.length).toBe(6);
    const area = polygonArea(result.outline);
    const box = bbox(result.outline);
    // an L fills clearly less than its bounding box (a rectangle would be 1.0)
    expect(area / (box.w * box.l)).toBeLessThan(0.8);
    expect(area / (box.w * box.l)).toBeGreaterThan(0.5);
  });

  it("closes door gaps in the outer wall", () => {
    const image = blank(700, 500);
    polylineWalls(image, [[60, 60], [640, 60], [640, 440], [60, 440]], 8);
    fillRect(image, 300, 50, 360, 70, 255); // 60px door opening in the top wall
    const result = extractFloorPlan(image);
    expect(result.ok).toBe(true);
    expect(result.outline.length).toBe(4);
    near(bbox(result.outline).w, 588, 16);
    expect(result.warnings.join(" ")).toMatch(/gaps/i);
  });

  it("works on light lines over a dark background", () => {
    const image = blank(700, 500, 20);
    polylineWalls(image, [[60, 60], [640, 60], [640, 440], [60, 440]], 8, 240);
    const result = extractFloorPlan(image);
    expect(result.ok).toBe(true);
    near(bbox(result.outline).w, 588, 14);
  });

  it("refuses a blank image instead of inventing a plan", () => {
    const result = extractFloorPlan(blank(400, 300));
    expect(result.ok).toBe(false);
    expect(result.rating).toBe("failed");
    expect(result.outline).toEqual([]);
    expect(result.warnings[0]).toMatch(/manual/i);
  });

  it("refuses an image with no closed outer boundary", () => {
    const image = blank(500, 400);
    wall(image, 50, 80, 450, 80, 6); // just two loose lines
    wall(image, 50, 300, 450, 300, 6);
    const result = extractFloorPlan(image);
    expect(result.ok).toBe(false);
    expect(result.warnings.join(" ")).toMatch(/manual/i);
  });
});
