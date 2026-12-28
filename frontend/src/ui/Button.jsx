import { forwardRef } from "react";
import Tooltip from "./Tooltip.jsx";
import { Spinner } from "./Feedback.jsx";

export const Button = forwardRef(function Button(
  { variant = "secondary", size = "md", block = false, loading = false, className = "", children, disabled, type = "button", ...props },
  ref
) {
  const classes = ["btn", `btn--${variant}`, size === "sm" && "btn--sm", block && "btn--block", className]
    .filter(Boolean)
    .join(" ");
  return (
    <button ref={ref} type={type} className={classes} disabled={disabled || loading} {...props}>
      {loading && <Spinner />}
      {children}
    </button>
  );
});

/** Icon-only button. `label` is mandatory: it is the accessible name AND the tooltip text. */
export const IconButton = forwardRef(function IconButton(
  { label, icon: Icon, variant = "ghost", size = "md", tooltipSide = "bottom", className = "", ...props },
  ref
) {
  return (
    <Tooltip label={label} side={tooltipSide}>
      <Button ref={ref} variant={variant} size={size} className={`btn--icon ${className}`} aria-label={label} {...props}>
        <Icon size={size === "sm" ? 16 : 18} aria-hidden="true" />
      </Button>
    </Tooltip>
  );
});
