import { useState } from "react";
import { PageHeader } from "../components/AppShell.jsx";
import TemplateBrowser from "../components/templates/TemplateBrowser.jsx";
import TemplateDetailDialog from "../components/templates/TemplateDetailDialog.jsx";
import TemplateWizard from "../components/templates/TemplateWizard.jsx";
import useTemplateSearch from "../hooks/useTemplateSearch";
import { useToast } from "../ui";

export default function Templates() {
  const toast = useToast();
  const search = useTemplateSearch({ size: 24 });
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(null); // null | { template } (template null = new)

  function handleSaved(saved, check) {
    setForm(null);
    setDetail(null);
    if (check && !check.verified) {
      // saved, reopened and compared with the confirmed preview: say so when they differ
      toast.error(`Template "${saved.name}" was saved, but it does not match the confirmed preview: ${check.mismatches.join(" ")}`);
    } else {
      toast.success(`Template "${saved.name}" saved and checked: it reopens exactly as confirmed`);
    }
    search.reload();
  }

  // delete / archive / restore happen inside the dialog (it explains refusals); here the list just catches up
  function handleChanged() {
    setDetail(null);
    search.reload();
  }

  return (
    <div className="page">
      <PageHeader title="Templates" description="Apartment layouts you can place in buildings. Click one to preview it." />
      <TemplateBrowser search={search} onOpen={setDetail} onCreate={() => setForm({ template: null })} />

      {detail && !form && (
        <TemplateDetailDialog template={detail} onClose={() => setDetail(null)} onEdit={(template) => setForm({ template })} onChanged={handleChanged} />
      )}
      {form && <TemplateWizard template={form.template} categories={search.categories} onSaved={handleSaved} onClose={() => setForm(null)} />}
    </div>
  );
}
