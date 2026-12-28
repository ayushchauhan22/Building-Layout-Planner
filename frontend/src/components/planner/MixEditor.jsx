import { useEffect, useState } from "react";
import { ArrowLeftRight, Info, Plus, RefreshCw, X } from "lucide-react";
import { effectiveTemplate, isTemplateStale } from "../../planner/layout";
import { mixStatus, removeTemplate, setPercentage } from "../../planner/mix";
import { Button, IconButton, Tooltip } from "../../ui";

// One numeric input. Keeps its own text while typing (so an empty box or "1" on the way to "15" is allowed)
// and pushes a clamped whole number up as soon as the text is a valid number.
function PercentInput({ id, value, label, onCommit }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  function change(event) {
    const raw = event.target.value;
    setText(raw);
    if (raw.trim() !== "" && Number.isFinite(Number(raw))) onCommit(Number(raw));
  }

  return (
    <div className="percent-input">
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min="0"
        max="100"
        step="1"
        className="input input--sm"
        aria-label={`${label} percentage`}
        value={text}
        onChange={change}
        onBlur={() => setText(String(value))} // snap the text back to the stored, clamped value
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <span aria-hidden="true">%</span>
    </div>
  );
}

/** The one-line total under the inputs: "Total 100%", "Total 85% · 15% remaining", "Total 105% · exceeds by 5%". */
export function MixTotal({ distribution }) {
  const status = mixStatus(distribution);
  const detail = status.kind === "under" ? status.message : status.kind === "over" ? status.message.replace("Total exceeds 100% by", "Exceeds 100% by") : status.kind === "empty" ? status.message : "";
  return (
    <p className={`mix__total mix__total--${status.valid ? "ok" : "bad"}`} role="status" data-testid="mix-status">
      <strong>Total {status.total}%</strong>
      {detail && <span> · {detail}</span>}
    </p>
  );
}

/**
 * Apartment mix as number inputs (no slider).
 * Meaning of the numbers: share of the apartments on EACH FLOOR (same on every floor) - shown in the (i) tooltip.
 * Order of the block: rows -> "+ Add template" -> one compact total.
 */
export default function MixEditor({ building, templateById, onChange, onPreview, onRequestAdd, onRequestReplace, onUpdateSnapshot }) {
  const distribution = building.distribution;
  const twoWay = distribution.length === 2;

  return (
    <div>
      <ul className="mix__list" aria-label="Apartment mix">
        {distribution.map((d) => {
          const template = effectiveTemplate(d, templateById);
          const name = template?.name ?? `Template ${d.templateId}`;
          const stale = isTemplateStale(d, templateById);
          return (
            <li key={d.templateId} className="mix__item">
              <div className="mix__row">
                <button type="button" className="mix__name" onClick={() => onPreview(templateById[d.templateId] || template)} title="Preview this template">
                  {name}
                </button>
                <PercentInput id={`mix-${d.templateId}`} value={d.percentage} label={name} onCommit={(value) => onChange(setPercentage(distribution, d.templateId, value))} />
                <span className="mix__actions">
                  <IconButton label={`Change ${name} to another template`} icon={ArrowLeftRight} size="sm" onClick={() => onRequestReplace(d.templateId)} data-testid="mix-change" />
                  {distribution.length > 1 && (
                    <IconButton label={`Remove ${name} from the mix`} icon={X} size="sm" onClick={() => onChange(removeTemplate(distribution, d.templateId))} />
                  )}
                </span>
              </div>
              {stale && (
                <div className="mix__stale" data-testid="template-stale">
                  <span>Template edited since this building was placed.</span>
                  <Button size="sm" onClick={() => onUpdateSnapshot(d.templateId)}>
                    <RefreshCw size={12} aria-hidden="true" /> Update building
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Button size="sm" className="mix__add" onClick={onRequestAdd}>
        <Plus size={14} aria-hidden="true" /> Add template
      </Button>

      <MixTotal distribution={distribution} />
      {/* kept out of the visible text (no repeated explanations); available to assistive technology */}
      <span className="sr-only">{twoWay ? "With two templates the other one adjusts automatically." : ""}</span>
    </div>
  );
}

export function MixInfo() {
  return (
    <Tooltip label="Share of the apartments on each floor. Every floor uses the same mix." side="left">
      <span className="mix__info" tabIndex={0} role="img" aria-label="Share of the apartments on each floor. Every floor uses the same mix.">
        <Info size={14} aria-hidden="true" />
      </span>
    </Tooltip>
  );
}
