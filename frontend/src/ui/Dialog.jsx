import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button, IconButton } from "./Button.jsx";

// Dialogs can stack (a confirmation on top of the template wizard). The page behind the FIRST dialog is made inert,
// and every dialog underneath a newer one is made inert as well, so only the top-most dialog can be used.
let openDialogs = 0;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal dialog: focus moves in, Tab is trapped, Escape closes, focus returns to the opener,
 * background scroll is locked. `initialFocus` (a ref) overrides the default first-field focus.
 */
export function Dialog({ title, description, onClose, children, footer, size = "sm", dismissible = true, initialFocus, bodyClassName = "", header, closeOnOverlay = true }) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef(null);
  const overlayRef = useRef(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    const dialog = dialogRef.current;
    const target = initialFocus?.current || dialog.querySelector("[data-autofocus]") || dialog.querySelector(`.dialog__body ${FOCUSABLE}`) || dialog;
    target.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Everything behind the dialog becomes inert: no clicks, no focus, hidden from screen readers (truly blocking)
    const root = document.getElementById("root");
    openDialogs++;
    root?.setAttribute("inert", "");
    const below = [...document.querySelectorAll(".dialog-overlay")].filter((el) => el !== overlayRef.current);
    below.forEach((el) => el.setAttribute("inert", ""));
    return () => {
      openDialogs--;
      if (openDialogs === 0) root?.removeAttribute("inert");
      below.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = overflow;
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape must still close the dialog when focus was lost (for example the focused button disappeared after "Load more")
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!dismissible) return undefined;
    const onDocumentKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const overlays = document.querySelectorAll(".dialog-overlay");
      if (overlays[overlays.length - 1] !== overlayRef.current) return; // only the top-most dialog
      if (dialogRef.current?.contains(document.activeElement)) return; // the dialog's own handler takes it
      closeRef.current();
    };
    document.addEventListener("keydown", onDocumentKey);
    return () => document.removeEventListener("keydown", onDocumentKey);
  }, [dismissible]);

  function handleKeyDown(event) {
    if (event.key === "Escape" && dismissible) {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...dialogRef.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div ref={overlayRef} className="dialog-overlay" onMouseDown={(e) => e.target === e.currentTarget && dismissible && closeOnOverlay && onClose()}>
      <div
        ref={dialogRef}
        className={`dialog dialog--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <div className="dialog__header">
          <div>
            <h2 id={titleId} className="dialog__title">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="dialog__description">
                {description}
              </p>
            )}
          </div>
          {dismissible && <IconButton label="Close" icon={X} size="sm" onClick={onClose} />}
        </div>
        {header}
        <div className={`dialog__body ${bodyClassName}`}>{children}</div>
        {footer && <div className="dialog__footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/** "Are you sure?" dialog. Enter confirms, Escape cancels. */
export function ConfirmDialog({ title, message, confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false, onConfirm, onCancel }) {
  const confirmRef = useRef(null);
  return (
    <Dialog
      title={title}
      description={message}
      onClose={onCancel}
      initialFocus={confirmRef}
      footer={
        <>
          <Button onClick={onCancel}>{cancelLabel}</Button>
          <Button ref={confirmRef} variant={danger ? "danger" : "primary"} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
