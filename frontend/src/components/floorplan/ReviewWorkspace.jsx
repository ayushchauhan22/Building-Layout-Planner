import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Eraser, Link2, Loader2, Minus, MousePointer2, PenLine, Redo2, ScanText, Scan, Square, Tag, Trash2, Undo2, Wand2, ZoomIn, ZoomOut,
} from "lucide-react";
import ImageCanvas from "./ImageCanvas.jsx";
import NumberField from "../planner/NumberField.jsx";
import { Badge, Button, IconButton } from "../../ui";
import { bbox, nearestPointOnSegment, polygonArea, polygonSelfIntersects } from "../../planner/geometry";
import { rectilinearize } from "../../planner/extraction";
import { cleanWalls, outlineIssues, removeDuplicateCorners, snapWalls, toMeterGeometry, wallIssues } from "../../planner/floorplan";
import {
  ROOM_TYPES, centroid, defaultRoomName, describeRoom, geometrySignature, isLabelled, refreshRooms, roomColor, roomIssues, roomMetrics, roomTypeLabel,
} from "../../planner/rooms";
import { applyNameSuggestions, matchNamesToRooms, recognizeLines } from "../../planner/ocr";

const MIN_WALL_PX = 8;
const REFRESH_DELAY = 250; // ms after the last edit before the rooms are rebuilt from the walls
const clone = (d) => ({
  outline: d.outline.map((p) => [...p]),
  walls: d.walls.map((w) => [...w]),
  rooms: d.rooms.map((r) => ({ ...r, polygon: r.polygon.map((p) => [...p]) })),
  roomsSig: d.roomsSig ?? null,
});

/**
 * "Review geometry and label rooms". The canvas is the focus and the whole workspace fits the dialog: zoom and pan
 * happen inside the canvas (wheel = smooth zoom at the pointer, right-click and drag = pan; there is no Pan tool), the
 * side panel holds size / problems / rooms, and nothing needs page scrolling.
 *
 * Everything here is in image pixels; `scale` (metres per pixel) only feeds the measurements.
 * The geometry is a DRAFT: the user corrects the outline, the walls and the rooms before confirming. From the moment
 * the user edits it, the edited geometry is the single source of truth:
 *   * rooms are rebuilt from the CURRENT walls a moment after every edit (names, types and notes are carried over),
 *   * the undo history is handed back to the wizard (`historyRef`) so it survives Back / Next,
 *   * nothing in here ever runs detection on the picture again.
 */
export default function ReviewWorkspace({ work, imageUrl, initialDraft, scale, dimensionsStatus, onDimensionsChange, onDraftChange, notice, historyRef }) {
  const canvas = useRef(null);
  const drag = useRef(null);
  const [history, setHistory] = useState(() => {
    const saved = historyRef?.current;
    // resume the undo history only when it still ends in exactly the geometry we start from
    if (saved && geometrySignature(saved.present) === geometrySignature(initialDraft)) return { ...saved, present: clone(initialDraft) };
    return { past: [], present: clone(initialDraft), future: [] };
  });
  const [tool, setTool] = useState(initialDraft.outline.length >= 3 ? "select" : "trace");
  const [selection, setSelection] = useState(null); // { type: "vertex" | "wall" | "room", index | id }
  const [tracing, setTracing] = useState([]); // points of an outline / room being drawn
  const [wallDraft, setWallDraft] = useState(null);
  const [snapMark, setSnapMark] = useState(null);
  const [ocr, setOcr] = useState({ status: "idle", progress: 0, message: "" });
  const draft = history.present;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  if (historyRef) historyRef.current = history;

  useEffect(() => onDraftChange(draft), [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next) => setHistory((h) => ({ past: [...h.past, h.present], present: next, future: [] }));
  const replace = (next) => setHistory((h) => ({ ...h, present: next }));
  const undo = () => setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past.at(-1), future: [h.present, ...h.future] } : h));
  const redo = () => setHistory((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h));

  // ---- derived values ---------------------------------------------------------------------------------------
  const box = draft.outline.length >= 3 ? bbox(draft.outline) : null;
  const meters = useMemo(() => (draft.outline.length >= 3 ? toMeterGeometry(draft, scale) : null), [draft, scale]);
  const oIssues = useMemo(() => (meters ? outlineIssues(meters.outline) : []), [meters]);
  const tolerance = Math.max(5, 0.12 / scale); // px: ends closer than ~12 cm count as touching
  const wIssues = useMemo(() => wallIssues(draft.walls, draft.outline, tolerance), [draft.walls, draft.outline, tolerance]);
  const openEnds = wIssues.filter((i) => i.code === "OPEN_END");
  const badWalls = new Set(wIssues.filter((i) => i.code !== "OPEN_END").map((i) => i.index));
  const crosses = oIssues.some((i) => i.code === "CROSSES");
  const dupCorners = new Set(oIssues.filter((i) => i.code === "DUPLICATE").map((i) => i.index));
  const sig = geometrySignature(draft);
  const rIssues = useMemo(() => roomIssues(draft.rooms, draft.outline, scale), [draft.rooms, draft.outline, scale]);
  const problemRooms = new Set(rIssues.map((i) => i.roomId));
  const unlabelled = draft.rooms.filter((r) => !isLabelled(r)).length;
  const handDrawn = draft.rooms.some((r) => r.manual);
  const roomsStale = draft.rooms.length > 0 && draft.roomsSig !== sig;
  const sizeW = box ? box.w * scale : 0;
  const sizeL = box ? box.l * scale : 0;
  const selectedRoom = selection?.type === "room" ? draft.rooms.find((r) => r.id === selection.id) : null;

  // ---- rooms follow the walls ----------------------------------------------------------------------------------
  // A moment after the last edit the rooms are rebuilt from the CURRENT outline and walls, so the colours, names and
  // boundaries shown here, in the confirmation preview and in the saved template can never describe old geometry.
  // Rooms drawn by hand are the user's own: those are only refreshed when asked.
  useEffect(() => {
    const d = draftRef.current;
    if (d.outline.length < 3 || d.roomsSig === sig || handDrawn) return undefined;
    if (!d.walls.length && !d.rooms.length) return undefined;
    const timer = setTimeout(() => {
      const latest = draftRef.current;
      if (geometrySignature(latest) !== sig) return;
      replace({ ...clone(latest), rooms: refreshRooms(latest, latest.rooms), roomsSig: sig });
    }, REFRESH_DELAY);
    return () => clearTimeout(timer);
  }, [sig, handDrawn]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- snapping: ends meet cleanly -----------------------------------------------------------------------------
  function snapTo(point, unit, ignoreWall = -1) {
    const reach = 9 * unit;
    let best = null;
    let bestDistance = reach;
    const consider = (candidate, kind) => {
      const d = Math.hypot(candidate[0] - point[0], candidate[1] - point[1]);
      if (d < bestDistance) {
        bestDistance = d;
        best = { point: candidate, kind };
      }
    };
    draft.outline.forEach((p) => consider(p, "corner"));
    draft.walls.forEach((w, i) => {
      if (i === ignoreWall) return;
      consider([w[0], w[1]], "end");
      consider([w[2], w[3]], "end");
    });
    draft.outline.forEach((p, i) => consider(nearestPointOnSegment(point, p, draft.outline[(i + 1) % draft.outline.length]), "edge"));
    draft.walls.forEach((w, i) => i !== ignoreWall && consider(nearestPointOnSegment(point, [w[0], w[1]], [w[2], w[3]]), "wall"));
    return best;
  }

  const constrain = (from, to, force) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const angle = (Math.abs(Math.atan2(dy, dx)) * 180) / Math.PI;
    if (force) return Math.abs(dx) >= Math.abs(dy) ? [to[0], from[1]] : [from[0], to[1]];
    if (angle < 3 || angle > 177) return [to[0], from[1]];
    if (Math.abs(angle - 90) < 3) return [from[0], to[1]];
    return to;
  };

  // ---- pointer handling (left button only: right / middle drag is the canvas pan) -------------------------------
  function beginDrag(event, info) {
    if (event.button !== undefined && event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault(); // keep the browser from moving focus away from the canvas ...
    event.currentTarget.ownerSVGElement?.focus(); // ... so Delete / Ctrl+Z work right after selecting something
    try {
      event.currentTarget.ownerSVGElement.setPointerCapture(event.pointerId);
    } catch {
      // optional
    }
    drag.current = { ...info, pushed: false, last: canvas.current.toImage(event) };
    if (info.type === "vertex") setSelection({ type: "vertex", index: info.index });
    else if (info.type === "wall" || info.type === "wallEnd") setSelection({ type: "wall", index: info.index });
  }

  function handlePointerMove(event, unit) {
    const p = canvas.current.toImage(event);
    if (tool === "wall") {
      const snapped = snapTo(p, unit);
      setSnapMark(snapped ? snapped.point : null);
      if (wallDraft) setWallDraft({ ...wallDraft, b: snapped ? snapped.point : constrain(wallDraft.a, p, event.shiftKey) });
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (!d.pushed) {
      d.pushed = true;
      setHistory((h) => ({ past: [...h.past, h.present], present: h.present, future: [] }));
    }
    const next = clone(history.present);
    if (d.type === "vertex") {
      next.outline[d.index] = p;
    } else if (d.type === "wallEnd") {
      const wall = next.walls[d.index];
      const keep = d.end === 0 ? [wall[2], wall[3]] : [wall[0], wall[1]];
      const snapped = snapTo(p, unit, d.index);
      setSnapMark(snapped ? snapped.point : null);
      const moved = snapped ? snapped.point : constrain(keep, p, event.shiftKey);
      next.walls[d.index] = d.end === 0 ? [moved[0], moved[1], keep[0], keep[1]] : [keep[0], keep[1], moved[0], moved[1]];
    } else if (d.type === "wall") {
      const dx = p[0] - d.last[0];
      const dy = p[1] - d.last[1];
      const wall = next.walls[d.index];
      next.walls[d.index] = [wall[0] + dx, wall[1] + dy, wall[2] + dx, wall[3] + dy];
    }
    d.last = p;
    replace(next);
  }

  function handlePointerUp(event) {
    if (wallDraft) {
      const length = Math.hypot(wallDraft.b[0] - wallDraft.a[0], wallDraft.b[1] - wallDraft.a[1]);
      if (length >= MIN_WALL_PX) {
        const next = clone(draft);
        next.walls.push([...wallDraft.a, ...wallDraft.b]);
        commit(next);
        setSelection({ type: "wall", index: next.walls.length - 1 });
      }
      setWallDraft(null);
    }
    drag.current = null;
    setSnapMark(null);
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // optional
    }
  }

  function handleBackgroundDown(event, unit) {
    if (event.button !== undefined && event.button !== 0) return;
    const p = canvas.current.toImage(event);
    if (tool === "trace" || tool === "room") {
      const first = tracing[0];
      if (first && tracing.length >= 3 && Math.hypot(p[0] - first[0], p[1] - first[1]) < 12 * unit) return finishTrace();
      const snapped = snapTo(p, unit);
      setTracing([...tracing, (snapped ? snapped.point : p).map((v) => Math.round(v * 10) / 10)]);
    } else if (tool === "wall") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // optional
      }
      const snapped = snapTo(p, unit);
      const a = snapped ? snapped.point : p;
      setWallDraft({ a, b: a });
    } else {
      setSelection(null);
    }
  }

  function finishTrace() {
    if (tracing.length < 3) return;
    if (tool === "trace") {
      commit({ ...clone(draft), outline: tracing });
      setTool("select");
    } else {
      const id = `r${Date.now().toString(36)}`;
      commit({ ...clone(draft), rooms: [...draft.rooms.map((r) => ({ ...r })), { id, name: "", type: null, polygon: tracing, manual: true }] });
      setSelection({ type: "room", id });
      setTool("select");
    }
    setTracing([]);
  }

  function removeSelection() {
    if (!selection) return;
    const next = clone(draft);
    if (selection.type === "vertex") {
      if (next.outline.length <= 3) return;
      next.outline.splice(selection.index, 1);
    } else if (selection.type === "wall") {
      next.walls.splice(selection.index, 1);
    } else if (selection.type === "room") {
      next.rooms = next.rooms.filter((r) => r.id !== selection.id);
    }
    commit(next);
    setSelection(null);
  }

  function handleKeyDown(event) {
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      event.preventDefault();
      event.shiftKey ? redo() : undo();
    } else if ((event.ctrlKey || event.metaKey) && key === "y") {
      event.preventDefault();
      redo();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeSelection();
    } else if (event.key === "Escape") {
      setTracing([]);
      setWallDraft(null);
      setSelection(null);
      setTool("select");
    } else if (event.key === "Enter" && (tool === "trace" || tool === "room")) {
      finishTrace();
    }
  }

  function insertVertex(event, edgeIndex) {
    if (event.button !== undefined && event.button !== 0) return;
    const a = draft.outline[edgeIndex];
    const b = draft.outline[(edgeIndex + 1) % draft.outline.length];
    const next = clone(draft);
    next.outline.splice(edgeIndex + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    commit(next);
    beginDrag(event, { type: "vertex", index: edgeIndex + 1 });
    drag.current.pushed = true;
  }

  // ---- tidy-up actions (each fixes a listed problem) -------------------------------------------------------
  const tidy = {
    closeGaps: () => commit({ ...clone(draft), walls: snapWalls(draft.walls, draft.outline, Math.max(tolerance * 2.5, 10)) }),
    cleanWalls: () => commit({ ...clone(draft), walls: cleanWalls(draft.walls, tolerance) }),
    dupCorners: () => commit({ ...clone(draft), outline: removeDuplicateCorners(draft.outline) }),
    straighten: () => {
      const straight = rectilinearize(draft.outline, 0.3);
      if (straight && !polygonSelfIntersects(straight)) commit({ ...clone(draft), outline: straight });
    },
    clearWalls: () => commit({ ...clone(draft), walls: [] }),
    retrace: () => {
      setTool("trace");
      setTracing([]);
      setSelection(null);
    },
    refreshRooms: () => commit({ ...clone(draft), rooms: refreshRooms(draft, draft.rooms), roomsSig: sig }),
    removeRoom: (id) => {
      commit({ ...clone(draft), rooms: draft.rooms.filter((r) => r.id !== id) });
      setSelection(null);
    },
  };

  function updateRoom(id, patch) {
    commit({ ...clone(draft), rooms: draft.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  }

  // typing a name or choosing a type makes it the user's own: it is no longer a suggestion from the picture
  const ownLabel = { nameSource: undefined };

  function setRoomType(room, type) {
    const wasDefault = !room.name || room.name === roomTypeLabel(room.type) || /^[A-Za-z ]+ \d+$/.test(room.name);
    updateRoom(room.id, { ...ownLabel, type: type || null, name: wasDefault && type ? defaultRoomName(type, draft.rooms.filter((r) => r.id !== room.id)) : room.name });
  }

  // ---- optional: names from the picture ----------------------------------------------------------------------------
  async function readNames() {
    setOcr({ status: "running", progress: 0, message: "" });
    try {
      const lines = await recognizeLines(work.imageData, { onProgress: (progress) => setOcr((o) => ({ ...o, progress })) });
      const latest = draftRef.current;
      const { rooms, applied } = applyNameSuggestions(latest.rooms, matchNamesToRooms(lines, latest.rooms));
      if (applied) commit({ ...clone(latest), rooms });
      setOcr({
        status: "done",
        progress: 100,
        message: applied
          ? `Suggested a name for ${applied} room${applied === 1 ? "" : "s"}. They are marked "from the picture": check and correct them.`
          : lines.length
            ? "No room names could be matched with confidence. Name the rooms by hand."
            : "No readable text was found in the picture. Name the rooms by hand.",
      });
    } catch (error) {
      setOcr({ status: "error", progress: 0, message: error.message });
    }
  }

  const problemsCount = oIssues.length + badWalls.size + openEnds.length + rIssues.length;
  const sizeField = (axis, value) => (
    <NumberField
      key={`${axis}-${dimensionsStatus}`}
      label={axis === "w" ? "Real width" : "Real length"}
      value={Math.round(value * 100) / 100}
      min={0.5}
      max={200}
      step={0.05}
      suffix="m"
      onCommit={(v) => onDimensionsChange(axis, v)}
    />
  );

  return (
    <div className="rw">
      <div className="rw__main">
        <div className="rw__toolbar" role="toolbar" aria-label="Footprint editing tools">
          <div className="segmented" role="group" aria-label="Tool">
            <button type="button" className="segmented__item" aria-pressed={tool === "select"} onClick={() => setTool("select")}>
              <MousePointer2 size={14} aria-hidden="true" /> Select
            </button>
            <button type="button" className="segmented__item" aria-pressed={tool === "wall"} onClick={() => setTool("wall")} disabled={draft.outline.length < 3}>
              <Minus size={14} aria-hidden="true" /> Draw wall
            </button>
            <button type="button" className="segmented__item" aria-pressed={tool === "boundary"} onClick={() => setTool("boundary")} disabled={draft.outline.length < 3}>
              <Square size={14} aria-hidden="true" /> Edit boundary
            </button>
            <button type="button" className="segmented__item" aria-pressed={tool === "room"} onClick={() => setTool("room")} disabled={draft.outline.length < 3}>
              <Tag size={14} aria-hidden="true" /> Draw room
            </button>
          </div>
          <IconButton label="Delete selected (Del)" icon={Trash2} size="sm" onClick={removeSelection} disabled={!selection} />
          <IconButton label="Undo (Ctrl+Z)" icon={Undo2} size="sm" onClick={undo} disabled={!history.past.length} />
          <IconButton label="Redo (Ctrl+Y)" icon={Redo2} size="sm" onClick={redo} disabled={!history.future.length} />
          <span className="rw__sep" aria-hidden="true" />
          <IconButton label="Zoom out" icon={ZoomOut} size="sm" onClick={() => canvas.current.zoomBy(1 / 1.4)} />
          <IconButton label="Zoom in" icon={ZoomIn} size="sm" onClick={() => canvas.current.zoomBy(1.4)} />
          <IconButton label="Fit to window" icon={Scan} size="sm" onClick={() => canvas.current.fit()} />
          <span className="rw__sep" aria-hidden="true" />
          <Button size="sm" onClick={tidy.retrace}>
            <PenLine size={14} aria-hidden="true" /> Retrace outline
          </Button>
          <span className="rw__hint-inline muted">Scroll to zoom · right-click and drag to pan</span>
        </div>

        {(tool === "trace" || tool === "room") && (
          <div className="rw__hint" role="status">
            {tool === "trace" ? "Click each corner of the outer boundary in order." : "Click the corners of the room."}{" "}
            {tracing.length} placed. Click the first corner again, press Enter, or{" "}
            <Button size="sm" variant="primary" disabled={tracing.length < 3} onClick={finishTrace}>Finish</Button>
          </div>
        )}
        {tool === "wall" && <div className="rw__hint" role="status">Drag on the plan to draw a wall. Ends snap to corners and other walls; hold Shift for a straight line.</div>}
        {tool === "boundary" && <div className="rw__hint" role="status">Drag a corner to move it, drag the small circle on an edge to add a corner, double-click a corner to delete it.</div>}
        {notice}

        <div className="rw__canvas">
          <ImageCanvas
            ref={canvas}
            work={work}
            imageUrl={imageUrl}
            cursor={tool === "select" || tool === "boundary" ? "default" : "crosshair"}
            onPointerDown={(e) => handleBackgroundDown(e, canvas.current.getUnit())}
            onPointerMove={(e) => handlePointerMove(e, canvas.current.getUnit())}
            onPointerUp={handlePointerUp}
            onKeyDown={handleKeyDown}
            aria-label="Floor plan editor. Use the toolbar to choose a tool; scroll to zoom, right-click and drag to pan."
          >
            {(unit) => (
              <g>
                {/* rooms first (behind walls) */}
                {draft.rooms.map((r) => {
                  const selected = selection?.type === "room" && selection.id === r.id;
                  const bad = problemRooms.has(r.id);
                  return (
                    <polygon
                      key={r.id}
                      points={r.polygon.map((p) => p.join(",")).join(" ")}
                      fill={isLabelled(r) ? roomColor(r.type) : "#f8fafc"} fillOpacity={isLabelled(r) ? 0.55 : 0.35}
                      stroke={bad ? "#dc2626" : selected ? "#2563eb" : "none"} strokeWidth={2.5} strokeDasharray={bad ? "6 4" : undefined} vectorEffect="non-scaling-stroke"
                      style={{ cursor: "pointer" }} data-testid="room-shape" data-label={r.name || ""}
                      onPointerDown={(e) => {
                        if ((e.button === undefined || e.button === 0) && (tool === "select" || tool === "boundary")) {
                          e.stopPropagation();
                          e.preventDefault();
                          e.currentTarget.ownerSVGElement?.focus();
                          setSelection({ type: "room", id: r.id });
                        }
                      }}
                    />
                  );
                })}

                {draft.outline.length >= 3 && (
                  <polygon
                    points={draft.outline.map((p) => p.join(",")).join(" ")}
                    fill="none" stroke={crosses ? "#dc2626" : "#2563eb"} strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" pointerEvents="none"
                  />
                )}

                {draft.walls.map(([x1, y1, x2, y2], i) => {
                  const selected = selection?.type === "wall" && selection.index === i;
                  const bad = badWalls.has(i);
                  return (
                    <g key={i}>
                      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={bad ? "#dc2626" : selected ? "#2563eb" : "#ea580c"} strokeWidth={selected ? 4 : 3} strokeDasharray={bad ? "5 4" : undefined} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                      {(tool === "select" || tool === "boundary") && (
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} vectorEffect="non-scaling-stroke" style={{ cursor: "move" }} onPointerDown={(e) => beginDrag(e, { type: "wall", index: i })} />
                      )}
                      {selected && (tool === "select" || tool === "boundary") && [0, 1].map((end) => (
                        <circle key={end} cx={end ? x2 : x1} cy={end ? y2 : y1} r={6 * unit} fill="#fff" stroke="#2563eb" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ cursor: "grab" }} onPointerDown={(e) => beginDrag(e, { type: "wallEnd", index: i, end })} />
                      ))}
                    </g>
                  );
                })}

                {/* room names on top of the walls: sized to the room, hidden only while too small to read (zoom in) */}
                {draft.rooms.map((r) => {
                  const m = roomMetrics(r, scale);
                  const b = bbox(r.polygon);
                  const [cx, cy] = centroid(r.polygon);
                  const name = r.name?.trim() || (r.type ? roomTypeLabel(r.type) : "");
                  const dims = m.rectangular || r.enteredWidth ? `${(r.enteredWidth ?? m.width).toFixed(1)} × ${(r.enteredLength ?? m.length).toFixed(1)} m` : `${m.area.toFixed(1)} m²`;
                  const size = Math.min(13 * unit, (b.w * 0.92) / (Math.max(name.length, dims.length * 0.8, 4) * 0.55), b.l / 3.2);
                  if (size / unit < 6) return null;
                  return (
                    <text key={`t${r.id}`} x={cx} y={cy} textAnchor="middle" fontSize={size} fill="#0f172a" stroke="#fff" strokeWidth={size * 0.22} paintOrder="stroke" pointerEvents="none" data-testid="room-label">
                      {name && <tspan x={cx} dy={-size * 0.1}>{name}</tspan>}
                      <tspan x={cx} dy={name ? size * 1.15 : size * 0.35} fontSize={size * 0.8} fill="#475569">{dims}</tspan>
                    </text>
                  );
                })}

                {/* open gaps / disconnected ends */}
                {openEnds.map((issue) => {
                  const w = draft.walls[issue.index];
                  const [x, y] = issue.end ? [w[2], w[3]] : [w[0], w[1]];
                  return <circle key={`o${issue.index}-${issue.end}`} cx={x} cy={y} r={9 * unit} fill="rgba(220,38,38,0.12)" stroke="#dc2626" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" data-testid="open-end" />;
                })}

                {wallDraft && <line x1={wallDraft.a[0]} y1={wallDraft.a[1]} x2={wallDraft.b[0]} y2={wallDraft.b[1]} stroke="#2563eb" strokeWidth={3} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
                {snapMark && <circle cx={snapMark[0]} cy={snapMark[1]} r={7 * unit} fill="none" stroke="#16a34a" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" />}

                {tracing.length > 0 && (
                  <g pointerEvents="none">
                    <polyline points={tracing.map((p) => p.join(",")).join(" ")} fill="none" stroke="#2563eb" strokeWidth={2.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    {tracing.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={(i === 0 ? 7 : 4.5) * unit} fill={i === 0 ? "#2563eb" : "#fff"} stroke="#2563eb" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
                  </g>
                )}

                {tool === "boundary" && draft.outline.length >= 3 && draft.outline.map((p, i) => {
                  const q = draft.outline[(i + 1) % draft.outline.length];
                  const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
                  const length = Math.hypot(q[0] - p[0], q[1] - p[1]) * scale;
                  return (
                    <g key={`e${i}`}>
                      {length >= 0.3 && (
                        <text x={mid[0]} y={mid[1] - 10 * unit} textAnchor="middle" fontSize={12 * unit} fill="#0f172a" stroke="#fff" strokeWidth={3 * unit} paintOrder="stroke" pointerEvents="none">{length.toFixed(2)} m</text>
                      )}
                      <circle cx={mid[0]} cy={mid[1]} r={4.5 * unit} fill="#fff" fillOpacity="0.7" stroke="#2563eb" strokeWidth={1.5} vectorEffect="non-scaling-stroke" style={{ cursor: "copy" }} onPointerDown={(e) => insertVertex(e, i)}>
                        <title>Drag to add a corner here</title>
                      </circle>
                    </g>
                  );
                })}

                {tool === "boundary" && draft.outline.map((p, i) => {
                  const selected = selection?.type === "vertex" && selection.index === i;
                  return (
                    <circle key={`v${i}`} cx={p[0]} cy={p[1]} r={7 * unit} fill={dupCorners.has(i) ? "#fecaca" : selected ? "#2563eb" : "#fff"} stroke={dupCorners.has(i) ? "#dc2626" : "#2563eb"} strokeWidth={2.5} vectorEffect="non-scaling-stroke" style={{ cursor: "grab" }}
                      onPointerDown={(e) => beginDrag(e, { type: "vertex", index: i })}
                      onDoubleClick={() => {
                        if (draft.outline.length > 3) {
                          const next = clone(draft);
                          next.outline.splice(i, 1);
                          commit(next);
                          setSelection(null);
                        }
                      }}>
                      <title>Corner {i + 1}. Drag to move, double-click to delete.</title>
                    </circle>
                  );
                })}
              </g>
            )}
          </ImageCanvas>
        </div>
      </div>

      <aside className="rw__side" aria-label="Geometry details">
        <section className="isection">
          <header className="isection__head">
            <Link2 size={15} aria-hidden="true" />
            <h3>Size</h3>
            <Badge tone={dimensionsStatus === "CONFIRMED" ? "ok" : "warn"}>{dimensionsStatus === "CONFIRMED" ? "Confirmed" : "Estimated"}</Badge>
          </header>
          <div className="igrid">
            {sizeField("w", sizeW)}
            {sizeField("l", sizeL)}
          </div>
          <p className="muted rw__note" data-testid="dimension-note">
            {dimensionsStatus === "CONFIRMED"
              ? `Area ${(box ? polygonArea(draft.outline) * scale * scale : 0).toFixed(1)} m² from your measurements.`
              : "Estimated from the picture (a picture has no real size). Type the real width or length to confirm."}
          </p>
        </section>

        {/* only exists while something is actually wrong */}
        {problemsCount > 0 && (
          <section className="isection" aria-label="Problems">
            <header className="isection__head">
              <AlertTriangle size={15} aria-hidden="true" />
              <h3>Problems</h3>
              <Badge tone="error">{problemsCount}</Badge>
            </header>
            <ul className="rw__issues" data-testid="issues">
              {oIssues.map((i, k) => (
                <li key={`o${k}`}>
                  <span>{i.message}</span>
                  {i.code === "DUPLICATE" && <Button size="sm" onClick={tidy.dupCorners}>Remove duplicates</Button>}
                  {i.code === "CROSSES" && <Button size="sm" onClick={() => setTool("boundary")}>Edit boundary</Button>}
                </li>
              ))}
              {badWalls.size > 0 && (
                <li>
                  <span>{badWalls.size} duplicate or zero-length wall{badWalls.size === 1 ? "" : "s"}.</span>
                  <Button size="sm" onClick={tidy.cleanWalls}>Remove them</Button>
                </li>
              )}
              {openEnds.length > 0 && (
                <li>
                  <span>{openEnds.length} wall end{openEnds.length === 1 ? "" : "s"} not connected (gap).</span>
                  <Button size="sm" onClick={tidy.closeGaps}>Close gaps</Button>
                </li>
              )}
              {rIssues.map((i, k) => (
                <li key={`r${k}`}>
                  <span>{i.message}</span>
                  {i.code !== "OVERLAP" && <Button size="sm" onClick={() => tidy.removeRoom(i.roomId)}>Delete room</Button>}
                  {i.code === "OVERLAP" && <Button size="sm" onClick={tidy.refreshRooms}>Refresh rooms</Button>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="isection" aria-label="Tidy up">
          <header className="isection__head">
            <Wand2 size={15} aria-hidden="true" />
            <h3>Tidy up</h3>
          </header>
          <div className="rw__row" style={{ marginTop: 0 }}>
            <Button size="sm" onClick={tidy.straighten} disabled={draft.outline.length < 4}>
              <Wand2 size={14} aria-hidden="true" /> Straighten outline
            </Button>
            <Button size="sm" onClick={tidy.clearWalls} disabled={!draft.walls.length}>
              <Eraser size={14} aria-hidden="true" /> Clear walls
            </Button>
          </div>
        </section>

        <section className="isection" aria-label="Rooms">
          <header className="isection__head">
            <Tag size={15} aria-hidden="true" />
            <h3>Rooms</h3>
            <Badge tone={unlabelled ? "warn" : "ok"} data-testid="unlabelled-count">{draft.rooms.length ? `${unlabelled} unlabelled` : "none yet"}</Badge>
          </header>
          <p className="muted rw__note" style={{ marginTop: 0 }}>Rooms follow your walls: they are rebuilt automatically when you edit them, and the names you gave are kept.</p>
          <div className="rw__row">
            {(roomsStale || handDrawn) && (
              <Button size="sm" onClick={tidy.refreshRooms} disabled={draft.outline.length < 3} data-testid="detect-rooms">
                {draft.rooms.length ? "Refresh rooms" : "Detect rooms"}
              </Button>
            )}
            {!draft.rooms.length && !roomsStale && !handDrawn && draft.outline.length >= 3 && (
              <Button size="sm" onClick={tidy.refreshRooms} data-testid="detect-rooms">Detect rooms</Button>
            )}
            {work.imageData && draft.rooms.length > 0 && (
              <Button size="sm" onClick={readNames} disabled={ocr.status === "running"} data-testid="read-names" title="Looks for room names written on the picture. Optional: you can always name rooms by hand.">
                {ocr.status === "running" ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <ScanText size={14} aria-hidden="true" />} Read names from picture
              </Button>
            )}
          </div>
          {roomsStale && handDrawn && <p className="muted rw__note">Walls changed since the rooms were drawn. Hand-drawn rooms do not follow the walls on their own.</p>}
          {ocr.status === "running" && <p className="muted rw__note" role="status">Reading the picture… {ocr.progress ? `${ocr.progress}%` : ""}</p>}
          {ocr.message && ocr.status !== "running" && <p className={`rw__note ${ocr.status === "error" ? "text-error" : "muted"}`} role="status" data-testid="ocr-message">{ocr.message}</p>}
          <ul className="rw__rooms">
            {draft.rooms.map((r) => (
              <li key={r.id}>
                <button type="button" className={`rw__room ${selectedRoom?.id === r.id ? "rw__room--on" : ""}`} onClick={() => setSelection({ type: "room", id: r.id })}>
                  <span className="rw__swatch" style={{ background: roomColor(r.type) }} aria-hidden="true" />
                  <span>{isLabelled(r) ? describeRoom(r, scale) : `Unassigned — ${roomMetrics(r, scale).area.toFixed(1)} m²`}{r.nameSource === "image" ? " · from picture" : ""}</span>
                </button>
              </li>
            ))}
          </ul>
          {selectedRoom && (
            <div className="rw__room-editor" data-testid="room-editor">
              <label className="field__label" htmlFor="room-type">Room type</label>
              <select id="room-type" className="select input--sm" value={selectedRoom.type || ""} onChange={(e) => setRoomType(selectedRoom, e.target.value)}>
                <option value="">Unassigned</option>
                {ROOM_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              <label className="field__label" htmlFor="room-name">Room name</label>
              <input id="room-name" className="input input--sm" value={selectedRoom.name || ""} maxLength={60} placeholder="e.g. Master bedroom" onChange={(e) => updateRoom(selectedRoom.id, { ...ownLabel, name: e.target.value })} />
              {selectedRoom.nameSource === "image" && <p className="muted rw__note">Suggested from the picture: check it and change it if it is wrong.</p>}
              <p className="muted rw__note" data-testid="room-measured">
                {(() => {
                  const m = roomMetrics(selectedRoom, scale);
                  return m.rectangular ? `Measured ${m.width.toFixed(2)} × ${m.length.toFixed(2)} m · ${m.area.toFixed(1)} m²` : `Irregular room: ${m.area.toFixed(1)} m², about ${m.width.toFixed(1)} × ${m.length.toFixed(1)} m (approximate).`;
                })()}
              </p>
              <div className="igrid">
                <NumberField label="Width (note)" value={selectedRoom.enteredWidth ?? Math.round(roomMetrics(selectedRoom, scale).width * 100) / 100} min={0.3} max={200} step={0.05} suffix="m" onCommit={(v) => updateRoom(selectedRoom.id, { enteredWidth: v })} />
                <NumberField label="Length (note)" value={selectedRoom.enteredLength ?? Math.round(roomMetrics(selectedRoom, scale).length * 100) / 100} min={0.3} max={200} step={0.05} suffix="m" onCommit={(v) => updateRoom(selectedRoom.id, { enteredLength: v })} />
              </div>
              <p className="muted rw__note">Entered sizes are notes only; they do not move any walls.</p>
              <Button size="sm" onClick={() => updateRoom(selectedRoom.id, { enteredWidth: undefined, enteredLength: undefined })} disabled={selectedRoom.enteredWidth === undefined && selectedRoom.enteredLength === undefined}>
                Use measured size
              </Button>
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
