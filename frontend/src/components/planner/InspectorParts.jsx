import { AlertTriangle, Info, XCircle } from "lucide-react";
import { statusOf } from "../../planner/validation";

/** A subtle card with an icon + title: gives the inspector its hierarchy without rows of horizontal rules. */
export function Section({ icon: Icon, title, aside, children }) {
  return (
    <section className="isection">
      <header className="isection__head">
        {Icon && <Icon size={15} aria-hidden="true" />}
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** Shown next to the name ONLY when there is something to say: a valid placement shows nothing at all. */
export function StatusChip({ messages }) {
  const status = statusOf(messages);
  if (status === "ok" || true) return null; // chip hidden on request; the error box below still explains the problem
  return (
    <span className={`status-chip status-chip--${status}`} role="status" data-testid="status-chip">
      {status === "error" ? <XCircle size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}
      {status === "error" ? "Invalid" : "Warning"}
    </span>
  );
}

/** The warnings / errors behind the chip, each said once. `skip` hides codes that are shown elsewhere (the mix total). */
export function PlacementNotes({ messages, skip = [] }) {
  const shown = messages.filter((m) => !skip.includes(m.code));
  const problems = shown.filter((m) => m.level !== "info");
  const infos = shown.filter((m) => m.level === "info");
  if (!problems.length && !infos.length) return null;
  return (
    <div className="placement-notes" data-testid="placement-notes">
      {problems.map((m) => (
        <div key={m.text} className={`placement-note placement-note--${m.level}`}>
          {m.level === "error" ? <XCircle size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
          <span>
            {m.text}.{m.fix && <> <strong className="placement-note__fix">{m.fix}</strong></>}
          </span>
        </div>
      ))}
      {infos.map((m) => (
        <div key={m.text} className="placement-note placement-note--info">
          <Info size={14} aria-hidden="true" />
          <span>{m.text}</span>
        </div>
      ))}
    </div>
  );
}
