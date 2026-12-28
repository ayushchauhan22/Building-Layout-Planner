/**
 * Facts about the design in one thin line. It never says "valid": a design without problems shows nothing but the
 * numbers. Only real problems add a button that jumps to the first affected object.
 */
export default function StatusBar({ buildings, elements = [], site, validation, onSelectProblem }) {
  const all = Object.entries(validation).flatMap(([id, list]) => list.filter((m) => m.level !== "info").map((m) => ({ id, ...m })));
  const errors = all.filter((m) => m.level === "error").length;
  const warnings = all.filter((m) => m.level === "warn").length;
  const first = all.find((m) => m.level === "error") || all[0];

  return (
    <div className="status-bar">
      <span>Buildings: {buildings.length}</span>
      <span>Floors: {buildings.reduce((sum, b) => sum + b.floors, 0)}</span>
      {elements.length > 0 && <span>Parking / basements: {elements.length}</span>}
      <span>
        Site: {site.width} × {site.length} m
      </span>
      {first && (
        <button type="button" className={`status-bar__problems ${errors ? "text-error" : "text-warn"}`} onClick={() => onSelectProblem?.(first.id)} data-testid="status-problems" title={first.text}>
          ⚠ {errors > 0 && `${errors} error${errors === 1 ? "" : "s"}`}
          {errors > 0 && warnings > 0 && ", "}
          {warnings > 0 && `${warnings} warning${warnings === 1 ? "" : "s"}`}
          {" "}— show
        </button>
      )}
    </div>
  );
}
