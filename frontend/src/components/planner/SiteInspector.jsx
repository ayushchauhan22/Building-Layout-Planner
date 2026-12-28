import { AlertTriangle, MapPin, XCircle } from "lucide-react";
import NumberField from "./NumberField.jsx";
import { Section } from "./InspectorParts.jsx";

/**
 * Properties of the site itself (nothing selected). The list of buildings lives in the tree on the left, so this panel
 * only holds the site size and, when something is really wrong, the problems with the way to fix each one.
 * A design without problems shows no status here at all.
 */
export default function SiteInspector({ site, onChange, buildings, elements, validation, onSelect }) {
  const named = [...buildings, ...elements];
  const problems = named.flatMap((item) =>
    (validation[item.id] || []).filter((m) => m.level !== "info").map((m) => ({ id: item.id, name: item.name, ...m }))
  );

  return (
    <div className="inspector">
      <div className="inspector__head">
        <span className="inspector__icon" aria-hidden="true">
          <MapPin size={16} />
        </span>
        <h2 className="inspector__title">Site</h2>
      </div>

      <Section icon={MapPin} title="Size">
        <div className="igrid">
          <NumberField label="Width" value={site.width} min={10} max={5000} step={1} suffix="m" onCommit={(v) => onChange({ ...site, width: v })} />
          <NumberField label="Length" value={site.length} min={10} max={5000} step={1} suffix="m" onCommit={(v) => onChange({ ...site, length: v })} />
        </div>
      </Section>

      {problems.length > 0 && (
        <section className="isection" aria-label="Problems" data-testid="site-problems">
          <header className="isection__head">
            <AlertTriangle size={15} aria-hidden="true" />
            <h3>Problems ({problems.length})</h3>
          </header>
          <ul className="problem-list">
            {problems.map((p) => (
              <li key={`${p.id}-${p.code}-${p.text}`}>
                <button type="button" className={`problem-list__item problem-list__item--${p.level}`} onClick={() => onSelect(p.id, { fromTree: true })}>
                  {p.level === "error" ? <XCircle size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
                  <span>
                    <strong>{p.level === "error" ? "Error" : "Warning"}:</strong> {p.text}.{p.fix ? ` ${p.fix}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
