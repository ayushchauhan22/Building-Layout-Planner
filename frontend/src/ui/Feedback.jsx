export function Spinner({ large = false, label }) {
  return (
    <span
      className={`spinner ${large ? "spinner--lg" : ""}`}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : "true"}
    />
  );
}

export function PageLoader({ label = "Loading..." }) {
  return (
    <div className="empty-state" role="status">
      <Spinner large />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="empty-state">
      {Icon && <Icon size={32} aria-hidden="true" />}
      <div className="empty-state__title">{title}</div>
      {children && <div>{children}</div>}
      {action}
    </div>
  );
}

export function Skeleton({ height = 16, width = "100%", style }) {
  return <div className="skeleton" style={{ height, width, ...style }} aria-hidden="true" />;
}

export function Badge({ tone, children }) {
  return <span className={`badge ${tone ? `badge--${tone}` : ""}`}>{children}</span>;
}

export function Card({ className = "", interactive = false, children, ...props }) {
  return (
    <div className={`card ${interactive ? "card--interactive" : ""} ${className}`} {...props}>
      {children}
    </div>
  );
}

export function ErrorNotice({ children }) {
  if (!children) return null;
  return (
    <div className="form-error" role="alert">
      {children}
    </div>
  );
}
