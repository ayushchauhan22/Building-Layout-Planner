import { useState } from "react";
import { errorMessage } from "../services/api";
import { Button, Dialog, ErrorNotice, Field, Input } from "../ui";

export default function CreateProjectDialog({ onCreate, onClose }) {
  const [name, setName] = useState("");
  const [width, setWidth] = useState(100);
  const [length, setLength] = useState(80);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const widthError = Number(width) < 10 ? "Must be at least 10 m" : "";
  const lengthError = Number(length) < 10 ? "Must be at least 10 m" : "";

  async function handleSubmit(event) {
    event.preventDefault();
    if (widthError || lengthError || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onCreate(name.trim(), Number(width), Number(length));
    } catch (err) {
      setError(errorMessage(err, "Could not create the project"));
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Create project"
      description="Give the project a name and the size of its site."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="create-project-form" loading={busy}>
            Create
          </Button>
        </>
      }
    >
      <form id="create-project-form" onSubmit={handleSubmit}>
        <ErrorNotice>{error}</ErrorNotice>
        <Field label="Project name">
          {(a11y) => <Input {...a11y} data-autofocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />}
        </Field>
        <div className="form-row">
          <Field label="Site width (m)" error={widthError}>
            {(a11y) => <Input {...a11y} type="number" min="10" max="5000" value={width} onChange={(e) => setWidth(e.target.value)} required />}
          </Field>
          <Field label="Site length (m)" error={lengthError}>
            {(a11y) => <Input {...a11y} type="number" min="10" max="5000" value={length} onChange={(e) => setLength(e.target.value)} required />}
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
