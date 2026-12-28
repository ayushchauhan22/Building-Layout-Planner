import { Link, isRouteErrorResponse, useNavigate, useRouteError } from "react-router-dom";
import { Button } from "../ui";

function ErrorLayout({ code, title, children, actions }) {
  return (
    <main className="error-page">
      <div>
        <div className="error-page__code" aria-hidden="true">{code}</div>
        <h1>{title}</h1>
        <p>{children}</p>
        <div className="error-page__actions">{actions}</div>
      </div>
    </main>
  );
}

export function NotFound() {
  return (
    <ErrorLayout code="404" title="Page not found" actions={<Link to="/dashboard" className="btn btn--primary">Back to projects</Link>}>
      The page you are looking for does not exist or has moved.
    </ErrorLayout>
  );
}

export function Unauthorized() {
  return (
    <ErrorLayout code="403" title="You don't have access" actions={<Link to="/dashboard" className="btn btn--primary">Back to projects</Link>}>
      This item belongs to another account, or you are not allowed to open it.
    </ErrorLayout>
  );
}

// Router-level error boundary: a crash in any page shows this instead of a blank screen
export function ServerError() {
  const error = useRouteError();
  const navigate = useNavigate();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  return (
    <ErrorLayout
      code="500"
      title="Something went wrong"
      actions={
        <>
          <Button onClick={() => navigate(0)}>Reload page</Button>
          <Link to="/dashboard" className="btn btn--primary">Back to projects</Link>
        </>
      }
    >
      An unexpected error happened. Your saved work is safe. Reloading usually fixes it.
    </ErrorLayout>
  );
}
