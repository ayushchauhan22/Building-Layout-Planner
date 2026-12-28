import { useEffect, useId, useState } from "react";

/**
 * Numeric input that lets you type freely (empty box, "1" on the way to "15") and commits a clamped number.
 * On blur the text snaps back to the stored value, so the box never shows something the model does not hold.
 */
export default function NumberField({ label, value, min, max, step = 1, integer = false, suffix, onCommit, className = "" }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);

  function change(event) {
    const raw = event.target.value;
    setText(raw);
    if (raw.trim() === "" || !Number.isFinite(Number(raw))) return;
    let number = Number(raw);
    if (integer) number = Math.round(number);
    if (min !== undefined) number = Math.max(min, number);
    if (max !== undefined) number = Math.min(max, number);
    onCommit(number);
  }

  return (
    <div className={`field ${className}`}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="number-field">
        <input
          id={id}
          type="number"
          className="input input--sm"
          min={min}
          max={max}
          step={step}
          value={text}
          onChange={change}
          onBlur={() => setText(String(value))}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        {suffix && <span className="muted" aria-hidden="true">{suffix}</span>}
      </div>
    </div>
  );
}
