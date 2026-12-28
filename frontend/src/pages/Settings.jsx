import { useState } from "react";
import { PageHeader } from "../components/AppShell.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { errorMessage } from "../services/api";
import { Button, Card, ErrorNotice, Field, Input, useToast } from "../ui";

export default function Settings() {
  const { user, updateProfile, changePassword } = useAuth();
  const toast = useToast();

  const [name, setName] = useState(user?.name || "");
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  async function saveProfile(event) {
    event.preventDefault();
    setProfileError("");
    setSavingProfile(true);
    try {
      await updateProfile(name.trim());
      toast.success("Profile updated");
    } catch (err) {
      setProfileError(errorMessage(err, "Could not update your profile"));
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setPasswordError("");
    if (next.length < 8) return setPasswordError("The new password must be at least 8 characters.");
    if (next !== confirm) return setPasswordError("The two new passwords do not match.");
    setSavingPassword(true);
    try {
      await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      toast.success("Password changed. Your other sessions were signed out.");
    } catch (err) {
      setPasswordError(errorMessage(err, "Could not change the password"));
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Settings" description="Your account." />

      <Card className="settings-section">
        <h2>Profile</h2>
        <p className="muted">Signed in as {user?.email}</p>
        <form onSubmit={saveProfile}>
          <ErrorNotice>{profileError}</ErrorNotice>
          <Field label="Name">{(a11y) => <Input {...a11y} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />}</Field>
          <Button type="submit" variant="primary" loading={savingProfile} disabled={!name.trim() || name.trim() === user?.name}>
            Save profile
          </Button>
        </form>
      </Card>

      <Card className="settings-section">
        <h2>Password</h2>
        <p className="muted">Changing your password signs you out everywhere else.</p>
        <form onSubmit={savePassword}>
          <ErrorNotice>{passwordError}</ErrorNotice>
          <Field label="Current password">
            {(a11y) => <Input {...a11y} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />}
          </Field>
          <Field label="New password" hint="At least 8 characters.">
            {(a11y) => <Input {...a11y} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} required />}
          </Field>
          <Field label="Repeat new password">
            {(a11y) => <Input {...a11y} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />}
          </Field>
          <Button type="submit" variant="primary" loading={savingPassword}>
            Change password
          </Button>
        </form>
      </Card>
    </div>
  );
}
