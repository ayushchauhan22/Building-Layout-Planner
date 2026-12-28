import { cloneElement, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Tooltip for icon-only controls. Shows on hover and on keyboard focus, positioned with fixed coordinates
 * so it is never clipped by a scrolling or overflow-hidden parent (e.g. the collapsed sidebar rail).
 */
export default function Tooltip({ label, side = "top", children }) {
  const id = useId();
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  if (!label) return children;

  function show() {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const gap = 8;
    const place = {
      top: { left: rect.left + rect.width / 2, top: rect.top - gap, transform: "translate(-50%, -100%)" },
      bottom: { left: rect.left + rect.width / 2, top: rect.bottom + gap, transform: "translate(-50%, 0)" },
      right: { left: rect.right + gap, top: rect.top + rect.height / 2, transform: "translate(0, -50%)" },
      left: { left: rect.left - gap, top: rect.top + rect.height / 2, transform: "translate(-100%, -50%)" },
    };
    setPos(place[side]);
  }

  const hide = () => setPos(null);

  return (
    <span
      ref={ref}
      style={{ display: "inline-flex" }}
      onMouseEnter={show}
      onMouseLeave={hide}
      // only for keyboard focus: a button focused by code (e.g. a dialog's first control) must not pop a tooltip
      onFocus={(e) => e.target.matches?.(":focus-visible") && show()}
      onBlur={hide}
      onKeyDown={(e) => e.key === "Escape" && hide()}
    >
      {cloneElement(children, { "aria-describedby": pos ? id : undefined })}
      {pos &&
        createPortal(
          <span id={id} role="tooltip" className="tooltip" style={pos}>
            {label}
          </span>,
          document.body
        )}
    </span>
  );
}
