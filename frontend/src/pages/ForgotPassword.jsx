import { useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import * as authService from "../services/authService";
import { errorMessage } from "../services/api";
import { Button, ErrorNotice, Field, Input } from "../ui";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await authService.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(errorMessage(err, "Could not send the reset link"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Forgot your password?" subtitle="Enter your email and we will send you a link to choose a new one.">
      {sent ? (
        <div className="notice" role="status">
          If an account exists for <strong>{email}</strong>, a reset link is on its way. It works once and expires in 30 minutes.
        </div>
      ) : (
        <>
          <ErrorNotice>{error}</ErrorNotice>
          <form onSubmit={handleSubmit}>
            <Field label="Email">
              {(a11y) => <Input {...a11y} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />}
            </Field>
            <Button type="submit" variant="primary" block loading={busy}>
              Send reset link
            </Button>
          </form>
        </>
      )}
      <p className="muted auth-alt">
        <Link to="/login">Back to log in</Link>
      </p>
    </AuthLayout>
  );
}
