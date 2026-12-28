import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import * as authService from "../services/authService";
import { errorMessage } from "../services/api";
import { Button, ErrorNotice, Field, Input } from "../ui";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    if (password.length < 8) return setError("The password must be at least 8 characters.");
    if (password !== confirm) return setError("The two passwords do not match.");
    setBusy(true);
    try {
      await authService.resetPassword(token, password);
      navigate("/login?reset=1", { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Could not reset the password"));
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthLayout title="Reset link needed" subtitle="This page needs the link from your reset email.">
        <p className="auth-alt">
          <Link to="/forgot-password">Ask for a new reset link</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" subtitle="Pick something you have not used before.">
      <ErrorNotice>{error}</ErrorNotice>
      <form onSubmit={handleSubmit}>
        <Field label="New password" hint="At least 8 characters.">
          {(a11y) => <Input {...a11y} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoFocus />}
        </Field>
        <Field label="Repeat new password">
          {(a11y) => <Input {...a11y} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />}
        </Field>
        <Button type="submit" variant="primary" block loading={busy}>
          Set new password
        </Button>
      </form>
      <p className="muted auth-alt">
        <Link to="/forgot-password">Need a new link?</Link>
      </p>
    </AuthLayout>
  );
}
