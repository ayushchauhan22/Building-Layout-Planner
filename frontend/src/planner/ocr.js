// Reading room names from the floor-plan picture (optional, never invented).
//
// Text recognition (tesseract.js) runs in the browser from files served by this app (see scripts/copy-ocr-assets.mjs),
// so nothing is downloaded and the picture never leaves the machine. Recognised text only ever becomes a SUGGESTION:
// it is attached to rooms that have no name yet, marked as coming from the image, and the user can change it.
import { ROOM_TYPES } from "./rooms";
import { pointInPolygon, polygonArea } from "./geometry";

const MIN_WORD_CONFIDENCE = 55;
const MIN_LETTERS = 3;
const MAX_NAME_LENGTH = 40;

// words that belong to the drawing's furniture rather than to a room
const IGNORED = new Set(["plan", "scale", "north", "elevation", "title", "floor", "sqft", "sq", "ft", "area", "total", "mm", "cm", "dn", "up", "ref", "dim"]);

// a token that is only digits and measurement marks: 12'0", 3.5m, 10x12, 4500
const MEASUREMENT = /^[\d.,'"′″x×X\-–/()*=+:;mMftFT]+$/;

const KEYWORDS = [
  ["BEDROOM", /\b(bed\s*room|bedroom|master|guest\s*room|bed|br|mbr|kids?)\b/i],
  ["KITCHEN", /\b(kitchen|kit|pantry|cook)\b/i],
  ["BATHROOM", /\b(bath\s*room|bathroom|bath|toilet|wc|w\.c|washroom|lavatory|powder|shower)\b/i],
  ["BALCONY", /\b(balcony|terrace|verandah|veranda|deck|patio|sit\s*out)\b/i],
  ["STUDY", /\b(study|office|library|work\s*room)\b/i],
  ["CORRIDOR", /\b(corridor|passage|lobby|foyer|entry|entrance|hall\s*way|hallway)\b/i],
  ["LIVING", /\b(living|lounge|drawing|dining|hall|family|sitting)\b/i],
];

/** The room type a recognised name points to (null when it matches none: the name stays, the type is left empty). */
export function guessRoomType(name) {
  const hit = KEYWORDS.find(([, pattern]) => pattern.test(name));
  return hit && ROOM_TYPES.some((t) => t.value === hit[0]) ? hit[0] : null;
}

const letters = (text) => (text.match(/[A-Za-z]/g) || []).length;

const titleCase = (text) =>
  text
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bWc\b/g, "WC");

/** One recognised line -> a clean label, or null when it is a measurement, noise or too uncertain. */
export function cleanLine(line) {
  const words = (line.words?.length ? line.words : [{ text: line.text, confidence: line.confidence }])
    .filter((w) => (w.confidence ?? 100) >= MIN_WORD_CONFIDENCE)
    .map((w) => w.text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.]+$/g, ""))
    .filter((t) => t && !MEASUREMENT.test(t) && letters(t) >= 2 && letters(t) / t.length >= 0.6 && !IGNORED.has(t.toLowerCase()));
  const text = words.join(" ").replace(/\s+/g, " ").trim();
  if (letters(text) < MIN_LETTERS) return null;
  return titleCase(text).slice(0, MAX_NAME_LENGTH);
}

const lineCentre = (b) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];

/**
 * Matches recognised lines to rooms (same coordinate unit for both) and returns [{ roomId, name, type, confidence }].
 * A line belongs to the smallest room that contains its centre; stacked lines of one room ("MASTER" / "BEDROOM") are joined.
 */
export function matchNamesToRooms(lines, rooms) {
  const found = new Map(); // roomId -> [{ text, bbox, confidence }]
  for (const line of lines) {
    const label = cleanLine(line);
    if (!label || !line.bbox) continue;
    const centre = lineCentre(line.bbox);
    const room = rooms
      .filter((r) => r.polygon.length >= 3 && pointInPolygon(centre, r.polygon))
      .sort((a, b) => polygonArea(a.polygon) - polygonArea(b.polygon))[0];
    if (!room) continue;
    if (!found.has(room.id)) found.set(room.id, []);
    found.get(room.id).push({ text: label, bbox: line.bbox, confidence: line.confidence ?? 0 });
  }

  const result = [];
  for (const [roomId, items] of found) {
    items.sort((a, b) => a.bbox.y0 - b.bbox.y0);
    // group lines that stack directly under each other, keep the group with the most text
    const groups = [];
    for (const item of items) {
      const group = groups.at(-1);
      const height = item.bbox.y1 - item.bbox.y0;
      if (group && item.bbox.y0 - group.at(-1).bbox.y1 < height * 1.2 && Math.abs(lineCentre(item.bbox)[0] - lineCentre(group.at(-1).bbox)[0]) < (item.bbox.x1 - item.bbox.x0 + 1) * 0.8) group.push(item);
      else groups.push([item]);
    }
    groups.sort((a, b) => letters(b.map((i) => i.text).join("")) - letters(a.map((i) => i.text).join("")));
    const best = groups[0];
    const name = best.map((i) => i.text).join(" ").slice(0, MAX_NAME_LENGTH);
    const confidence = best.reduce((sum, i) => sum + i.confidence, 0) / best.length;
    result.push({ roomId, name, type: guessRoomType(name), confidence: Math.round(confidence) });
  }
  return result;
}

/**
 * Applies suggestions to rooms that are still unnamed and untyped. Rooms the user already named are never touched.
 * Returns { rooms, applied }.
 */
export function applyNameSuggestions(rooms, suggestions) {
  let applied = 0;
  const next = rooms.map((room) => {
    const hit = suggestions.find((s) => s.roomId === room.id);
    if (!hit || room.type || (room.name && room.name.trim())) return room;
    applied++;
    return { ...room, name: hit.name, type: hit.type, nameSource: "image" };
  });
  return { rooms: next, applied };
}

// ---- the recogniser -------------------------------------------------------------------------------------------------

function assetBase() {
  const base = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : "/";
  return `${new URL(base, window.location.origin).href.replace(/\/$/, "")}/ocr`;
}

function toCanvas(imageData) {
  const canvas = document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  canvas.getContext("2d").putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * A copy of the picture with the long straight lines (walls, outlines) erased, so they do not swallow the letters that
 * touch or sit next to them. Only dark runs much longer than any stroke of a letter are removed; the picture the user
 * sees and the stored original are never changed.
 */
export function withoutLongLines(imageData, minRun = Math.max(40, Math.round(Math.max(imageData.width, imageData.height) * 0.04))) {
  const { width, height } = imageData;
  const copy = new ImageData(new Uint8ClampedArray(imageData.data), width, height);
  const d = copy.data;
  const dark = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) dark[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11 < 140 ? 1 : 0;
  const erase = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && dark[y * width + x] === 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= minRun) for (let k = start; k < x; k++) erase[y * width + k] = 1;
        start = -1;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let start = -1;
    for (let y = 0; y <= height; y++) {
      const on = y < height && dark[y * width + x] === 1;
      if (on && start < 0) start = y;
      if (!on && start >= 0) {
        if (y - start >= minRun) for (let k = start; k < y; k++) erase[k * width + x] = 1;
        start = -1;
      }
    }
  }
  for (let i = 0; i < width * height; i++) {
    if (erase[i]) {
      d[i * 4] = 255;
      d[i * 4 + 1] = 255;
      d[i * 4 + 2] = 255;
    }
  }
  return copy;
}

/**
 * Recognises the text of a working image. Resolves to [{ text, confidence, bbox: { x0, y0, x1, y1 }, words }] in image
 * pixels. Rejects with a readable message when the engine cannot run (the caller falls back to manual naming).
 */
export async function recognizeLines(imageData, { onProgress, signal } = {}) {
  let worker;
  try {
    const { createWorker } = await import("tesseract.js");
    const base = assetBase();
    worker = await createWorker("eng", 1, {
      workerPath: `${base}/worker.min.js`,
      corePath: base,
      langPath: base,
      gzip: true,
      logger: (m) => m.status === "recognizing text" && onProgress?.(Math.round(m.progress * 100)),
    });
    if (signal?.aborted) throw new Error("cancelled");
    // sparse text: labels are scattered over the drawing rather than set in paragraphs
    await worker.setParameters({ tessedit_pageseg_mode: "11" });
    const { data } = await worker.recognize(toCanvas(withoutLongLines(imageData)), {}, { blocks: true });
    const lines = [];
    for (const block of data.blocks || []) {
      for (const paragraph of block.paragraphs || []) {
        for (const line of paragraph.lines || []) lines.push(line);
      }
    }
    return lines;
  } catch (error) {
    if (error?.message === "cancelled") throw error;
    throw new Error("Reading text from the picture is not available here. Name the rooms by hand instead.");
  } finally {
    worker?.terminate().catch(() => {});
  }
}
