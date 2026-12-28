import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Copy, RotateCcw, RotateCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { buildLayout } from "../../planner/layout";
import { isLabelled, roomTypeLabel } from "../../planner/rooms";
import { statusOf } from "../../planner/validation";
import { angleFrom, bbox, normalizeAngle, rotatePoint, snapAngle, transformPolygon } from "../../planner/geometry";
import { BASEMENT, MIN_ELEMENT_SIZE, PARKING, basementDepth, elementPieces, parkingBays } from "../../planner/elements";
import { getDrag } from "../../planner/dragStore";
import useViewport from "../../hooks/useViewport";
import { IconButton } from "../../ui";

const PAD = 5; // empty margin around the site, in metres
const HANDLE_DISTANCE = 4; // rotation handle distance from the item's edge, in metres
const DRAG_THRESHOLD = 4; // screen pixels before a click becomes a drag (a click must never nudge anything)
const COLORS = { warn: "#d97706", error: "#dc2626" };
const SELECT = "#2563eb";
const STALL = 2.5; // parking bay width in metres

const round1 = (v) => Math.round(v * 10) / 10;
const points = (poly) => poly.map((p) => p.join(",")).join(" ");
const centroid = (poly) => {
  const b = bbox(poly);
  return [b.x1 + b.w / 2, b.y1 + b.l / 2];
};

// Pointer capture keeps a drag alive when the pointer leaves the SVG; it can legitimately fail (e.g. the pointer is
// already gone), and a failure there must never break the interaction itself.
function capture(element, pointerId) {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // dragging still works while the pointer stays over the canvas
  }
}

// "unit:2", "lift", "corridor:0" ... -> { kind, index }
const parsePart = (value) => {
  if (!value) return null;
  const [kind, index] = value.split(":");
  return { kind, index: index === undefined ? 0 : Number(index) };
};
const partKey = (part) => (part ? `${part.kind}:${part.index ?? 0}` : "");

/**
 * The 2D site plan. It fills its panel; there is no scrolling.
 *   wheel / pinch            smooth zoom at the pointer          right-click + drag    pan
 *   left button              select, move, rotate, resize        buttons / Fit         zoom in, zoom out, whole site
 * Direct manipulation: drag a building / parking / basement to move it, drag the round handle above the selection to
 * rotate it (Shift = 15° steps, Ctrl/Cmd = 90°, or the "Angle snap" toggle), drag the square corner handle of a parking
 * area / basement to resize it. Click an apartment, the lift or the corridor of a building to select that part.
 * Keyboard: Tab to an item, Enter selects, arrows move, [ and ] rotate, Delete removes, Ctrl+D duplicates, Esc cancels.
 */
const Canvas2D = forwardRef(function Canvas2D(
  {
    site, buildings, elements, templateById, validation, selectedId, selectedFloor, selectedPart, snap, angleSnap, ghost,
    revealRequest, onSelect, onMove, onRotate, onResize, onCancelGesture, onPlacementHover, onPlacementLeave, onDropPayload,
    onDuplicate, onRequestDelete, onOpenProperties,
  },
  ref
) {
  const hostRef = useRef(null);
  const svgRef = useRef(null);
  const drag = useRef(null);
  const [active, setActive] = useState(null); // { id, kind: "move" | "rotate" | "resize", angle? } while manipulating

  const bounds = useMemo(() => ({ x: -PAD, y: -PAD, w: site.width + 2 * PAD, h: site.length + 2 * PAD }), [site.width, site.length]);
  const viewport = useViewport({
    elementRef: hostRef,
    bounds,
    fitKey: "site",
    minZoom: 0.5,
    maxZoom: 16,
    onPanStart: () => {
      // a second finger / the right button takes over: drop whatever the left button was doing
      drag.current = null;
      setActive(null);
    },
  });
  const ppm = viewport.scale; // pixels per metre
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (factor) => viewportRef.current.zoomBy(factor),
      fit: () => viewportRef.current.fit(),
      getZoom: () => viewportRef.current.zoom,
    }),
    []
  );

  const layouts = useMemo(
    () => Object.fromEntries(buildings.map((b) => [b.id, buildLayout(b, templateById)])),
    [buildings, templateById]
  );
  const items = useMemo(() => [...buildings, ...elements], [buildings, elements]);
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);

  // selecting something in the tree brings it into view when it is off-screen
  useEffect(() => {
    if (!revealRequest) return;
    const item = byId[revealRequest.id];
    if (!item) return;
    const v = viewportRef.current.visible;
    const margin = 3;
    const inside = item.x > v.x1 + margin && item.x < v.x2 - margin && item.z > v.y1 + margin && item.z < v.y2 - margin;
    if (!inside) viewportRef.current.focusOn([item.x, item.z]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealRequest]);

  // pointer -> site coordinates in metres (works at any zoom / pan)
  function toSite(event) {
    const svg = svgRef.current;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const p = point.matrixTransform(svg.getScreenCTM().inverse());
    return [p.x, p.y];
  }

  const roundPosition = (v) => (snap ? Math.round(v) : round1(v));

  function handleItemDown(event, item) {
    event.stopPropagation();
    if (event.button !== undefined && event.button !== 0) return;
    const partEl = event.target.closest?.("[data-part]");
    const part = partEl ? parsePart(partEl.getAttribute("data-part")) : null;
    onSelect(item.id, part ? { part } : undefined);
    const p = toSite(event);
    drag.current = {
      kind: "move", id: item.id, dx: p[0] - item.x, dz: p[1] - item.z,
      startClient: [event.clientX, event.clientY], started: false,
    };
    capture(svgRef.current, event.pointerId);
  }

  function handleRotateDown(event, item) {
    event.stopPropagation();
    if (event.button !== undefined && event.button !== 0) return;
    drag.current = { kind: "rotate", id: item.id, started: false };
    capture(svgRef.current, event.pointerId);
  }

  function handleResizeDown(event, item) {
    event.stopPropagation();
    if (event.button !== undefined && event.button !== 0) return;
    drag.current = { kind: "resize", id: item.id, started: false, width: item.width, length: item.length };
    capture(svgRef.current, event.pointerId);
  }

  function handleMove(event) {
    const d = drag.current;
    if (!d) return;
    const p = toSite(event);

    if (d.kind === "move") {
      if (!d.started) {
        if (Math.hypot(event.clientX - d.startClient[0], event.clientY - d.startClient[1]) < DRAG_THRESHOLD) return;
        d.started = true;
        setActive({ id: d.id, kind: "move" });
        onMove(d.id, roundPosition(p[0] - d.dx), roundPosition(p[1] - d.dz), true);
        return;
      }
      onMove(d.id, roundPosition(p[0] - d.dx), roundPosition(p[1] - d.dz), false);
      return;
    }

    const item = byId[d.id];
    if (!item) return;

    if (d.kind === "resize") {
      // The corner opposite to the handle stays where it is: work in the item's own (rotated) frame
      const [lx, ly] = rotatePoint([p[0] - item.x, p[1] - item.z], -item.rotation);
      const w = Math.max(MIN_ELEMENT_SIZE, snap ? Math.round(lx + item.width / 2) : round1(lx + item.width / 2));
      const l = Math.max(MIN_ELEMENT_SIZE, snap ? Math.round(ly + item.length / 2) : round1(ly + item.length / 2));
      const shift = rotatePoint([(w - item.width) / 2, (l - item.length) / 2], item.rotation);
      onResize(d.id, { width: w, length: l, x: round1(item.x + shift[0]), z: round1(item.z + shift[1]) }, !d.started);
      d.started = true;
      setActive({ id: d.id, kind: "resize" });
      return;
    }

    // rotate: the handle sits "above" the item, so 0 degrees = pointing up = -90 degrees in SVG angles
    let angle = angleFrom([item.x, item.z], p) + 90;
    if (event.ctrlKey || event.metaKey) angle = snapAngle(angle, 90);
    else if (event.shiftKey || angleSnap) angle = snapAngle(angle, 15);
    else angle = normalizeAngle(round1(angle));
    onRotate(d.id, angle, !d.started);
    d.started = true;
    setActive({ id: d.id, kind: "rotate", angle });
  }

  function endDrag(event) {
    drag.current = null;
    setActive(null);
    try {
      if (event?.pointerId !== undefined && svgRef.current?.hasPointerCapture?.(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
    } catch {
      // nothing to release
    }
  }

  // Esc during a drag puts the item back where it was (the drag's single undo step is taken back), so nothing is ever
  // left half-moved; the pointer-capture loss and cancel events end the gesture the same way
  function cancelGesture() {
    const d = drag.current;
    if (!d) return false;
    drag.current = null;
    setActive(null);
    if (d.started) onCancelGesture?.();
    return true;
  }

  function handleDragOver(event) {
    const payload = getDrag();
    if (!payload) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    const p = toSite(event);
    onPlacementHover(payload, [roundPosition(p[0]), roundPosition(p[1])]);
  }

  function handleDrop(event) {
    event.preventDefault();
    const payload = getDrag();
    if (!payload) return;
    const p = toSite(event);
    onDropPayload(payload, [roundPosition(p[0]), roundPosition(p[1])]);
  }

  function handleKeyDown(event) {
    const item = byId[selectedId];
    if (event.key === "Escape") {
      if (cancelGesture()) return;
      return onSelect(null);
    }
    if (!item) return;
    const step = event.shiftKey ? 5 : snap ? 1 : 0.1;
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case "ArrowLeft": handled(); return onMove(item.id, round1(item.x - step), item.z, true);
      case "ArrowRight": handled(); return onMove(item.id, round1(item.x + step), item.z, true);
      case "ArrowUp": handled(); return onMove(item.id, item.x, round1(item.z - step), true);
      case "ArrowDown": handled(); return onMove(item.id, item.x, round1(item.z + step), true);
      case "[": handled(); return onRotate(item.id, normalizeAngle(item.rotation - (event.shiftKey ? 1 : 15)), true);
      case "]": handled(); return onRotate(item.id, normalizeAngle(item.rotation + (event.shiftKey ? 1 : 15)), true);
      case "Delete":
      case "Backspace": handled(); return onRequestDelete(item);
      default:
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
          handled();
          onDuplicate(item);
        }
    }
  }

  const selected = byId[selectedId];
  const selectedBox = useMemo(() => {
    if (!selected) return null;
    if (selected.type) return bbox(elementPieces(selected)[0].poly);
    const layout = layouts[selected.id];
    if (!layout) return null;
    const pose = { x: selected.x, z: selected.z, rotation: selected.rotation };
    return bbox(layout.pieces.flatMap((poly) => transformPolygon(poly, pose)));
  }, [selected, layouts]);

  const labelFont = 0.9; // metres

  function renderSelectionFrame(item, w, l, isElement) {
    return (
      <g>
        <rect x={-w / 2} y={-l / 2} width={w} height={l} fill="none" stroke={SELECT} strokeWidth="0.45" strokeDasharray="1.2 0.7" pointerEvents="none" />
        {[[-w / 2, -l / 2], [w / 2, -l / 2], [-w / 2, l / 2]].map(([cx, cz], i) => (
          <rect key={i} x={cx - 0.5} y={cz - 0.5} width="1" height="1" fill="#fff" stroke={SELECT} strokeWidth="0.25" pointerEvents="none" />
        ))}
        {isElement ? (
          <rect
            x={w / 2 - 0.9} y={l / 2 - 0.9} width="1.8" height="1.8" fill={SELECT} stroke="#fff" strokeWidth="0.2"
            style={{ cursor: "nwse-resize" }} onPointerDown={(e) => handleResizeDown(e, item)} data-testid="resize-handle"
          >
            <title>Drag to resize</title>
          </rect>
        ) : (
          <rect x={w / 2 - 0.5} y={l / 2 - 0.5} width="1" height="1" fill="#fff" stroke={SELECT} strokeWidth="0.25" pointerEvents="none" />
        )}
        <line x1="0" y1={-l / 2} x2="0" y2={-l / 2 - HANDLE_DISTANCE} stroke={SELECT} strokeWidth="0.25" pointerEvents="none" />
        <circle
          cx="0" cy={-l / 2 - HANDLE_DISTANCE} r={8 / ppm + 0.4} fill="#fff" stroke={SELECT} strokeWidth="0.35"
          style={{ cursor: "grab" }} onPointerDown={(e) => handleRotateDown(e, item)} data-testid="rotate-handle"
        >
          <title>Drag to rotate. Hold Shift for 15° steps, Ctrl for 90°.</title>
        </circle>
        <path d={`M -0.45 ${-l / 2 - HANDLE_DISTANCE + 0.1} a 0.5 0.5 0 1 1 0.9 0`} fill="none" stroke={SELECT} strokeWidth="0.2" pointerEvents="none" />
      </g>
    );
  }

  // a labelled rectangle of the circulation core / corridor: the text is dropped when the part is too small to read it
  function circulation(rect, key, label, fill, extra, partName) {
    const size = Math.min(1, rect.w / (label.length * 0.62 + 0.4), rect.l / 1.6);
    const isPart = selectedPart && partKey(selectedPart) === partName;
    return (
      <g key={key} data-part={partName} data-testid={`part-${partName.split(":")[0]}`}>
        <title>{label}</title>
        <rect x={rect.x} y={rect.z} width={rect.w} height={rect.l} fill={fill} stroke="#334155" strokeWidth="0.15" />
        {extra}
        {size * ppm >= 6 && (
          <text x={rect.x + rect.w / 2} y={rect.z + rect.l / 2 + size * 0.35} textAnchor="middle" fontSize={size} fill="#0f172a" pointerEvents="none">{label}</text>
        )}
        {isPart && <rect x={rect.x} y={rect.z} width={rect.w} height={rect.l} fill="rgba(37,99,235,0.18)" stroke={SELECT} strokeWidth="0.4" pointerEvents="none" />}
      </g>
    );
  }

  const v = viewport.visible;

  return (
    <div className="canvas2d" ref={hostRef} data-testid="canvas2d" data-zoom={viewport.zoom.toFixed(3)}>
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        viewBox={viewport.viewBox}
        preserveAspectRatio="none"
        role="application"
        aria-label={`Site plan, ${site.width} by ${site.length} metres, ${buildings.length} buildings, ${elements.length} other elements. Tab to an item to select it; arrow keys move it, [ and ] rotate it. Scroll to zoom, right-click and drag to pan.`}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button === undefined || e.button === 0) onSelect(null);
        }}
        onPointerMove={handleMove}
        onPointerUp={endDrag}
        onPointerCancel={cancelGesture}
        onLostPointerCapture={() => {
          if (drag.current && !drag.current.started) drag.current = null;
        }}
        onDragOver={handleDragOver}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && onPlacementLeave()}
        onDrop={handleDrop}
        onKeyDown={handleKeyDown}
        style={{ display: "block", userSelect: "none", touchAction: "none" }}
      >
        <defs>
          <pattern id="grid" width="5" height="5" patternUnits="userSpaceOnUse">
            <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#cbd5e1" strokeWidth="0.08" />
          </pattern>
          <pattern id="invalid-hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="1.2" height="1.2" fill="rgba(220,38,38,0.12)" />
            <line x1="0" y1="0" x2="0" y2="1.2" stroke="rgba(220,38,38,0.55)" strokeWidth="0.35" />
          </pattern>
          <pattern id="basement-hatch" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <rect width="1.6" height="1.6" fill="rgba(120,113,108,0.10)" />
            <line x1="0" y1="0" x2="0" y2="1.6" stroke="rgba(120,113,108,0.45)" strokeWidth="0.2" />
          </pattern>
        </defs>

        {/* the site boundary */}
        <rect x="0" y="0" width={site.width} height={site.length} fill="#fff" />
        <rect x="0" y="0" width={site.width} height={site.length} fill="url(#grid)" stroke="#2563eb" strokeWidth="0.3" strokeDasharray="1.2 0.6" />

        {/* basements first (they are underground), then parking, then the towers on top */}
        {[BASEMENT, PARKING].map((type) =>
          elements.filter((e) => e.type === type).map((e) => {
            const messages = validation[e.id] || [];
            const status = statusOf(messages);
            const isSelected = e.id === selectedId;
            const bays = Math.floor(e.width / STALL);
            return (
              <g
                key={e.id}
                className="building2d element2d"
                data-kind={e.type.toLowerCase()}
                onPointerDown={(ev) => handleItemDown(ev, e)}
                onFocus={() => selectedId !== e.id && onSelect(e.id)}
                onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && (ev.preventDefault(), onSelect(e.id))}
                tabIndex={0}
                role="button"
                aria-label={`${e.name}, ${e.type === PARKING ? "parking area" : "basement"}, ${status === "ok" ? "no problems" : status === "warn" ? "warning" : "error"}${isSelected ? ", selected" : ""}`}
                style={{ cursor: active?.id === e.id && active.kind === "move" ? "grabbing" : "grab" }}
              >
                <g transform={`translate(${e.x} ${e.z}) rotate(${e.rotation})`}>
                  {e.type === PARKING ? (
                    <>
                      <rect x={-e.width / 2} y={-e.length / 2} width={e.width} height={e.length} fill="#e8edf3" />
                      {Array.from({ length: Math.max(0, bays - 1) }, (_, i) => (
                        <line key={i} x1={-e.width / 2 + (i + 1) * STALL} x2={-e.width / 2 + (i + 1) * STALL} y1={-e.length / 2} y2={e.length / 2} stroke="#94a3b8" strokeWidth="0.1" />
                      ))}
                      <text x="0" y="0.9" textAnchor="middle" fontSize="2.6" fontWeight="700" fill="#475569" stroke="#e8edf3" strokeWidth="0.5" paintOrder="stroke" pointerEvents="none">P</text>
                    </>
                  ) : (
                    <rect x={-e.width / 2} y={-e.length / 2} width={e.width} height={e.length} fill="url(#basement-hatch)" />
                  )}
                  <rect
                    x={-e.width / 2} y={-e.length / 2} width={e.width} height={e.length} fill="none" pointerEvents="none"
                    stroke={status === "ok" || isSelected ? (e.type === BASEMENT ? "#78716c" : "#64748b") : COLORS[status]}
                    strokeWidth={status === "ok" ? 0.25 : 0.45} strokeDasharray={e.type === BASEMENT ? "1.4 0.8" : undefined}
                  />
                  {status === "error" && <rect x={-e.width / 2} y={-e.length / 2} width={e.width} height={e.length} fill="url(#invalid-hatch)" pointerEvents="none" />}
                  {isSelected && renderSelectionFrame(e, e.width, e.length, true)}
                </g>
                <text
                  x={e.x} y={e.z + (e.type === PARKING ? 3.6 : 0.5)} textAnchor="middle" fontSize="1.5" fontWeight="600" fill="#334155"
                  stroke="#fff" strokeWidth="0.5" paintOrder="stroke" pointerEvents="none"
                >
                  {e.type === PARKING ? `${e.name} · ≈${parkingBays(e)} bays` : `${e.name} · ${e.levels} level${e.levels === 1 ? "" : "s"} · ${basementDepth(e).toFixed(1)} m deep`}
                </text>
              </g>
            );
          })
        )}

        {buildings.map((b) => {
          const layout = layouts[b.id];
          if (!layout) return null;
          const messages = validation[b.id] || [];
          const status = statusOf(messages);
          const isSelected = b.id === selectedId;
          const { w, l } = layout;
          const manipulating = active?.id === b.id;
          const sel = isSelected ? selectedPart : null;

          return (
            <g
              key={b.id}
              onPointerDown={(e) => handleItemDown(e, b)}
              onFocus={() => selectedId !== b.id && onSelect(b.id)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect(b.id))}
              tabIndex={0}
              role="button"
              aria-label={`${b.name}, ${status === "ok" ? "no problems" : status === "warn" ? "warning" : "error"}${isSelected ? ", selected" : ""}`}
              className="building2d"
              data-testid="building2d"
              data-building={b.id}
              style={{ cursor: manipulating && active.kind === "move" ? "grabbing" : "grab" }}
            >
              <g transform={`translate(${b.x} ${b.z}) rotate(${b.rotation})`}>
                {/* one shared corridor with the lift / stair core in the middle of it */}
                {layout.corridors.map((c, i) => circulation(c, `c${i}`, "Corridor", "#e6ebf3", null, `corridor:${i}`))}
                {layout.lobby && circulation(layout.lobby, "lobby", "Lobby", "#dbe3ee", null, "lobby:0")}
                {layout.service && circulation(layout.service, "service", "Service", "#cbd5e1", null, "service:0")}

                {layout.units.map((u, i) => (
                  <g key={i} data-part={`unit:${i}`} data-testid="part-unit">
                    <title>{`Apartment ${i + 1}: ${u.template.name}`}</title>
                    <polygon
                      points={points(u.polygon)}
                      fill={u.invalid ? "#fee2e2" : u.template.color || "#8fa8e8"} fillOpacity="0.85"
                      stroke={u.invalid ? "#dc2626" : "#334155"} strokeWidth="0.15" strokeLinejoin="round"
                      strokeDasharray={u.invalid ? "0.8 0.5" : undefined}
                    />
                    {u.walls.map(([x1, y1, x2, y2], k) => (
                      <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#334155" strokeWidth="0.12" strokeLinecap="round" />
                    ))}
                    {/* room names: sized to each room, shown whenever they can be read at the current zoom */}
                    {u.rooms.length > 0
                      ? u.rooms.map((r, k) => {
                          const [cx, cy] = centroid(r.polygon);
                          const box = bbox(r.polygon);
                          const name = r.name?.trim() || roomTypeLabel(r.type);
                          const label = isLabelled(r) ? name : "";
                          const dims = `${(r.enteredWidth ?? r.measuredWidth ?? box.w).toFixed(1)} × ${(r.enteredLength ?? r.measuredLength ?? box.l).toFixed(1)}`;
                          // the text is sized to the room so neighbouring labels never run into each other
                          const size = Math.min(labelFont, (box.w * 0.92) / (Math.max(label.length, dims.length * 0.8, 4) * 0.55), box.l / 3.2);
                          if (size * ppm < 5) return null;
                          return (
                            <text key={r.id || k} x={cx} y={cy} textAnchor="middle" fontSize={size} fill="#0f172a" pointerEvents="none" className="room-label">
                              {label && <tspan x={cx} dy="-0.1">{label}</tspan>}
                              <tspan x={cx} dy={label ? size * 1.15 : size * 0.35} fontSize={size * 0.8} fill="#475569">{dims} m</tspan>
                            </text>
                          );
                        })
                      : !u.template.geometry && (
                          <text x={u.x + u.w / 2} y={u.z + u.l / 2} textAnchor="middle" fontSize="1.2" fill="#0f172a" pointerEvents="none">
                            {u.template.type}
                          </text>
                        )}
                    {sel && partKey(sel) === `unit:${i}` && <polygon points={points(u.polygon)} fill="rgba(37,99,235,0.18)" stroke={SELECT} strokeWidth="0.4" pointerEvents="none" />}
                  </g>
                ))}

                {/* lift and stairs of the core */}
                {circulation(layout.lift, "lift", "Lift", "#b8c7d9", (
                  <>
                    <line x1={layout.lift.x} y1={layout.lift.z} x2={layout.lift.x + layout.lift.w} y2={layout.lift.z + layout.lift.l} stroke="#8795ab" strokeWidth="0.1" pointerEvents="none" />
                    <line x1={layout.lift.x + layout.lift.w} y1={layout.lift.z} x2={layout.lift.x} y2={layout.lift.z + layout.lift.l} stroke="#8795ab" strokeWidth="0.1" pointerEvents="none" />
                  </>
                ), "lift:0")}
                {circulation(layout.stairs, "stairs", "Stairs", "#dfe6ef", (
                  <>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <line key={n} x1={layout.stairs.x + (n * layout.stairs.w) / 6} x2={layout.stairs.x + (n * layout.stairs.w) / 6} y1={layout.stairs.z} y2={layout.stairs.z + layout.stairs.l} stroke="#8795ab" strokeWidth="0.1" pointerEvents="none" />
                    ))}
                  </>
                ), "stairs:0")}

                {/* invalid placement = red hatch over the real footprint, not just a coloured outline (text + visual) */}
                {status === "error" && layout.pieces.map((poly, i) => <polygon key={i} points={points(poly)} fill="url(#invalid-hatch)" pointerEvents="none" />)}

                {/* neutral outline normally; the selection outline and handles only exist while selected */}
                <rect
                  x={-w / 2} y={-l / 2} width={w} height={l} fill="none" pointerEvents="none"
                  stroke={isSelected ? SELECT : status === "ok" ? "#64748b" : COLORS[status]}
                  strokeWidth={isSelected ? 0.45 : status === "ok" ? 0.2 : 0.4}
                  strokeDasharray={isSelected ? "1.2 0.7" : undefined}
                />
                {isSelected && renderSelectionFrame(b, w, l, false)}
              </g>

              <text
                x={b.x} y={b.z + 0.5} textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#0f172a"
                stroke="#fff" strokeWidth="0.5" paintOrder="stroke" pointerEvents="none"
              >
                {b.name}
              </text>
              {isSelected && selectedFloor !== null && selectedFloor !== undefined && (
                <text x={b.x} y={b.z + 2.8} textAnchor="middle" fontSize="1.3" fontWeight="600" fill={SELECT} stroke="#fff" strokeWidth="0.45" paintOrder="stroke" pointerEvents="none" data-testid="floor-badge">
                  Floor {selectedFloor + 1} of {b.floors}
                </text>
              )}
            </g>
          );
        })}

        {/* placement preview while dragging from the palette: green = fine, amber = warning, red = not allowed */}
        {ghost && (
          <g pointerEvents="none" data-testid="placement-ghost" data-status={ghost.status}>
            {ghost.pieces.map((poly, i) => (
              <polygon
                key={i} points={points(poly)} strokeWidth="0.35" strokeDasharray="1 0.6" strokeLinejoin="round"
                fill={ghost.status === "error" ? "rgba(220,38,38,0.25)" : ghost.status === "warn" ? "rgba(217,119,6,0.25)" : "rgba(37,99,235,0.2)"}
                stroke={ghost.status === "error" ? "#dc2626" : ghost.status === "warn" ? "#d97706" : "#2563eb"}
              />
            ))}
            {ghost.message && (
              <text x={ghost.at[0]} y={ghost.at[1] - ghost.half - 1} textAnchor="middle" fontSize="1.4" fontWeight="600" fill={ghost.status === "error" ? "#dc2626" : "#b45309"} stroke="#fff" strokeWidth="0.45" paintOrder="stroke">
                {ghost.message}
              </text>
            )}
          </g>
        )}

        {/* live feedback while moving / rotating */}
        {active && selected && selectedBox && (
          <g pointerEvents="none">
            {active.kind === "rotate" && (
              <>
                <line x1={selected.x} y1={selected.z} x2={selected.x + Math.sin((active.angle * Math.PI) / 180) * (selectedBox.l / 2 + HANDLE_DISTANCE)} y2={selected.z - Math.cos((active.angle * Math.PI) / 180) * (selectedBox.l / 2 + HANDLE_DISTANCE)} stroke={SELECT} strokeWidth="0.15" strokeDasharray="0.8 0.5" />
                <g transform={`translate(${selected.x} ${selectedBox.y1 - 2.2})`}>
                  <rect x="-3.2" y="-1.6" width="6.4" height="2.4" rx="0.5" fill={SELECT} />
                  <text x="0" y="0.1" textAnchor="middle" fontSize="1.5" fill="#fff" data-testid="angle-indicator">{Math.round(active.angle * 10) / 10}°</text>
                </g>
              </>
            )}
            {active.kind === "resize" && selected.type && (
              <g transform={`translate(${selected.x} ${selectedBox.y1 - 2.2})`}>
                <rect x="-5" y="-1.6" width="10" height="2.4" rx="0.5" fill={SELECT} />
                <text x="0" y="0.1" textAnchor="middle" fontSize="1.4" fill="#fff" data-testid="size-indicator">{selected.width} × {selected.length} m</text>
              </g>
            )}
          </g>
        )}

        {/* the one message a problem needs: which object, what is wrong, what to do (never colour alone) */}
        {selected && selectedBox && (validation[selected.id] || []).filter((m) => m.level !== "info").length > 0 && (
          <g transform={`translate(${selected.x} ${selectedBox.y2 + 2.4})`} pointerEvents="none" data-testid="canvas-problem">
            <text textAnchor="middle" fontSize="1.4" fontWeight="600" fill={statusOf(validation[selected.id]) === "error" ? "#dc2626" : "#b45309"} stroke="#fff" strokeWidth="0.45" paintOrder="stroke">
              {statusOf(validation[selected.id]) === "error" ? "Error: " : "Warning: "}
              {validation[selected.id].find((m) => m.level !== "info").text}
            </text>
          </g>
        )}
      </svg>

      {/* floating context toolbar: only exists while something is selected and not being dragged */}
      {selected && selectedBox && !active && (
        <div
          className="context-toolbar"
          role="toolbar"
          aria-label={`Actions for ${selected.name}`}
          style={{
            left: Math.min(Math.max((selected.x - v.x1) * ppm, 100), Math.max(100, viewport.size.w - 100)),
            top: Math.max(6, (selectedBox.y1 - HANDLE_DISTANCE - v.y1) * ppm - 62),
          }}
        >
          <IconButton label="Rotate −15° ( [ )" icon={RotateCcw} size="sm" onClick={() => onRotate(selected.id, normalizeAngle(selected.rotation - 15), true)} />
          <IconButton label="Rotate +15° ( ] )" icon={RotateCw} size="sm" onClick={() => onRotate(selected.id, normalizeAngle(selected.rotation + 15), true)} />
          <IconButton label="Properties" icon={SlidersHorizontal} size="sm" onClick={() => onOpenProperties(selected)} />
          <IconButton label="Duplicate (Ctrl+D)" icon={Copy} size="sm" onClick={() => onDuplicate(selected)} />
          <IconButton label="Delete (Del)" icon={Trash2} size="sm" onClick={() => onRequestDelete(selected)} />
        </div>
      )}
    </div>
  );
});

export default Canvas2D;
