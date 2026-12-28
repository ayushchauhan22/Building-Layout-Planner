import { useMemo, useRef } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import useViewport from "../../hooks/useViewport";
import { IconButton } from "../../ui";
import { bbox } from "../../planner/geometry";
import { isLabelled, roomColor, roomTypeLabel } from "../../planner/rooms";

const round1 = (v) => Math.round(v * 10) / 10;

/**
 * The confirmed plan in metres: room colours, room names, boundaries and wall lines, all from the SAME geometry that gets
 * saved. Zoom with the wheel or the buttons, pan with right-click and drag, Fit to see everything again.
 * `problemRoomIds` / `openEnds` highlight only what is actually wrong.
 */
export default function PlanPreview({ geometry, color = "#8fa8e8", problemRoomIds = [], openEnds = [], label = "Plan preview" }) {
  const hostRef = useRef(null);
  const box = useMemo(() => bbox(geometry.outline), [geometry.outline]);
  const pad = Math.max(box.w, box.l) * 0.06 + 0.3;
  const bounds = useMemo(() => ({ x: box.x1 - pad, y: box.y1 - pad, w: box.w + 2 * pad, h: box.l + 2 * pad }), [box, pad]);
  const viewport = useViewport({ elementRef: hostRef, bounds, fitKey: `${round1(box.w)}x${round1(box.l)}`, minZoom: 1, maxZoom: 14 });
  const unit = 1 / viewport.scale; // metres per screen pixel
  const problems = new Set(problemRoomIds);

  return (
    <div className="plan-preview" data-testid="plan-preview">
      <div ref={hostRef} className="plan-preview__host">
        <svg width="100%" height="100%" viewBox={viewport.viewBox} preserveAspectRatio="none" role="img" aria-label={label}>
          <polygon points={geometry.outline.map((p) => p.join(",")).join(" ")} fill={color} fillOpacity="0.28" />
          {(geometry.rooms || []).filter((r) => r.polygon && r.polygon.length >= 3).map((r, i) => {
            const labelled = isLabelled(r);
            return (
              <polygon
                key={r.id || i}
                points={r.polygon.map((p) => p.join(",")).join(" ")}
                fill={labelled ? roomColor(r.type) : "#f8fafc"}
                fillOpacity={labelled ? 0.8 : 0.45}
                stroke={problems.has(r.id) ? "#dc2626" : "#94a3b8"}
                strokeWidth={problems.has(r.id) ? 2.5 : 1}
                strokeDasharray={problems.has(r.id) ? "6 4" : undefined}
                vectorEffect="non-scaling-stroke"
                data-testid="preview-room"
                data-name={r.name || ""}
              />
            );
          })}
          <polygon points={geometry.outline.map((p) => p.join(",")).join(" ")} fill="none" stroke="#1e293b" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {geometry.walls.map(([x1, y1, x2, y2], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#334155" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
          {openEnds.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={9 * unit} fill="rgba(220,38,38,0.15)" stroke="#dc2626" strokeWidth="2" vectorEffect="non-scaling-stroke" data-testid="preview-open-end" />
          ))}
          {(geometry.rooms || []).filter((r) => r.polygon && r.polygon.length >= 3 && isLabelled(r)).map((r, i) => {
            const b = bbox(r.polygon);
            const name = r.name?.trim() || roomTypeLabel(r.type);
            const dims = `${(r.enteredWidth ?? b.w).toFixed(1)} × ${(r.enteredLength ?? b.l).toFixed(1)} m`;
            // text sized to the room (never bigger than ~13 px on screen), hidden until zooming makes it readable
            const size = Math.min(13 * unit, (b.w * 0.92) / (Math.max(name.length, dims.length * 0.8, 4) * 0.55), b.l / 3.2);
            if (size * viewport.scale < 6) return null;
            const cx = b.x1 + b.w / 2;
            const cy = b.y1 + b.l / 2;
            return (
              <text key={r.id || i} x={cx} y={cy} textAnchor="middle" fontSize={size} fill="#0f172a" stroke="#fff" strokeWidth={size * 0.22} paintOrder="stroke" pointerEvents="none" data-testid="preview-label">
                <tspan x={cx} dy={-size * 0.1}>{name}</tspan>
                <tspan x={cx} dy={size * 1.15} fontSize={size * 0.8} fill="#475569">{dims}</tspan>
              </text>
            );
          })}
        </svg>
      </div>
      <div className="plan-preview__tools" role="toolbar" aria-label="Plan zoom">
        <IconButton label="Zoom in" icon={Plus} size="sm" onClick={() => viewport.zoomBy(1.4)} disabled={!viewport.canZoomIn} />
        <IconButton label="Zoom out" icon={Minus} size="sm" onClick={() => viewport.zoomBy(1 / 1.4)} disabled={!viewport.canZoomOut} />
        <IconButton label="Fit to plan" icon={Maximize} size="sm" onClick={viewport.fit} />
      </div>
      <p className="plan-preview__hint muted">Scroll to zoom · right-click and drag to pan</p>
    </div>
  );
}
