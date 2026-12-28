// "Save, reopen, compare": after a template is saved it is read back from the server and compared with the geometry
// that was confirmed in the preview. A difference is reported to the user, never hidden.

const TOLERANCE = 0.002; // metres: the server stores 3 decimals

const near = (a, b) => Math.abs(a - b) <= TOLERANCE;
const samePoint = (p, q) => near(p[0], q[0]) && near(p[1], q[1]);

// the server drops segments shorter than 10 cm and repeated walls (in either direction): do the same before comparing
function keptWalls(walls) {
  const seen = new Set();
  const key = (w) => w.map((v) => Math.round(v * 1000)).join(",");
  return walls.filter((w) => {
    if (Math.hypot(w[2] - w[0], w[3] - w[1]) < 0.1) return false;
    const k = key(w);
    const r = key([w[2], w[3], w[0], w[1]]);
    if (seen.has(k) || seen.has(r)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * @param sent   { outline, walls, rooms } in metres, as sent to the server
 * @param stored the geometry the server returned when the template was read back
 * @returns { verified, mismatches: string[] }
 */
export function compareSaved(sent, stored) {
  if (!sent) return { verified: true, mismatches: [] };
  if (!stored) return { verified: false, mismatches: ["The saved template has no stored footprint."] };
  const mismatches = [];

  if (stored.outline.length !== sent.outline.length || !stored.outline.every((p, i) => samePoint(p, sent.outline[i]))) {
    mismatches.push("The stored outline differs from the confirmed one.");
  }

  const wallsSent = keptWalls(sent.walls);
  if (stored.walls.length !== wallsSent.length || !stored.walls.every((w, i) => w.every((v, k) => near(v, wallsSent[i][k])))) {
    mismatches.push(`The stored walls differ from the confirmed ones (${stored.walls.length} stored, ${wallsSent.length} confirmed).`);
  }

  const roomsSent = sent.rooms.filter((r) => r.polygon && r.polygon.length >= 3);
  const roomsStored = stored.rooms || [];
  if (roomsStored.length !== roomsSent.length) {
    mismatches.push(`The stored template has ${roomsStored.length} rooms, the confirmed plan had ${roomsSent.length}.`);
  } else {
    roomsSent.forEach((room, i) => {
      const back = roomsStored[i];
      if ((back.name || "").trim() !== (room.name || "").trim() || (back.type || "").toUpperCase() !== (room.type || "").toUpperCase()) {
        mismatches.push(`Room ${i + 1} was saved as "${back.name || back.type || "Unassigned"}" but was confirmed as "${room.name || room.type || "Unassigned"}".`);
      }
    });
  }
  return { verified: mismatches.length === 0, mismatches };
}
