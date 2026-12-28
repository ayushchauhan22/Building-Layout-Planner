import { cloneElement, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * items: [{ label, icon, onSelect, danger, disabled } | { separator: true } | { heading: "text" }]
 * The trigger is cloned so it keeps its own look; arrow keys, Home/End, Enter and Escape work.
 */
export default function DropdownMenu({ trigger, items, align = "end" }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const id = useId();

  function toggle() {
    if (open) return setOpen(false);
    const rect = triggerRef.current.getBoundingClientRect();
    setPos({ top: rect.bottom + 6, ...(align === "end" ? { right: window.innerWidth - rect.right } : { left: rect.left }) });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
    function close(event) {
      if (!menuRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function handleKeyDown(event) {
    const buttons = [...menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === "Escape") {
      setOpen(false);
      triggerRef.current.querySelector("button")?.focus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[(index + 1) % buttons.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      buttons[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      buttons.at(-1)?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <>
      <span ref={triggerRef} style={{ display: "inline-flex" }}>
        {cloneElement(trigger, { onClick: toggle, "aria-haspopup": "menu", "aria-expanded": open, "aria-controls": open ? id : undefined })}
      </span>
      {open &&
        createPortal(
          <div id={id} ref={menuRef} className="menu" role="menu" style={pos} onKeyDown={handleKeyDown}>
            {items.map((item, i) => {
              if (item.separator) return <div key={i} className="menu__separator" role="separator" />;
              if (item.heading) return <div key={i} className="menu__label">{item.heading}</div>;
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={`menu__item ${item.danger ? "menu__item--danger" : ""}`}
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect?.();
                  }}
                >
                  {Icon && <Icon size={16} aria-hidden="true" />}
                  {item.label}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
