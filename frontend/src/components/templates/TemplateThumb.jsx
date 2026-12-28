import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { templateImageUrl } from "../../services/templateService";
import { isLabelled, roomColor } from "../../planner/rooms";

/** Floor-plan geometry drawn as SVG (outline + internal walls); used when a template has no picture. */
export function GeometryPreview({ geometry, width, length, color = "#cbd5e1" }) {
  const pad = Math.max(width, length) * 0.06;
  return (
    <svg viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${length + 2 * pad}`} role="img" aria-label="Floor plan outline" width="100%" height="100%">
      <polygon points={geometry.outline.map((p) => p.join(",")).join(" ")} fill={color} fillOpacity="0.35" stroke="#334155" strokeWidth={pad * 0.25} strokeLinejoin="round" />
      {(geometry.rooms || []).filter((r) => r.polygon && isLabelled(r)).map((r, i) => (
        <polygon key={r.id || i} points={r.polygon.map((p) => p.join(",")).join(" ")} fill={roomColor(r.type)} fillOpacity="0.7" stroke="none" />
      ))}
      {geometry.walls.map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#334155" strokeWidth={pad * 0.18} strokeLinecap="round" />
      ))}
    </svg>
  );
}

/**
 * Readable thumbnail in a fixed 4:3 box. Order of preference: uploaded/static image, drawn geometry, colour block.
 * Shows a clear "image failed" state instead of a broken-image icon.
 */
export default function TemplateThumb({ template, className = "" }) {
  const url = templateImageUrl(template);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);

  let content;
  if (url && !failed) {
    content = <img src={url} alt={`${template.name} floor plan`} loading="lazy" draggable={false} onError={() => setFailed(true)} />;
  } else if (template.geometry) {
    content = <GeometryPreview geometry={template.geometry} width={template.width} length={template.length} color={template.color} />;
  } else if (failed) {
    content = (
      <span className="template-card__placeholder" title="The image could not be loaded">
        <ImageOff size={22} aria-hidden="true" />
        <span className="sr-only">Image failed to load</span>
      </span>
    );
  } else {
    content = (
      <span className="template-card__placeholder" style={{ color: "#0f172a" }}>
        {template.type}
      </span>
    );
  }
  return (
    <div className={`template-card__image ${className}`} style={!url && !template.geometry ? { background: template.color } : undefined}>
      {content}
    </div>
  );
}
