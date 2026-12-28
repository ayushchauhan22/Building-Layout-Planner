import { useState } from "react";
import { Plus, Search } from "lucide-react";
import TemplateThumb from "../templates/TemplateThumb.jsx";
import TemplateWizard from "../templates/TemplateWizard.jsx";
import { orderCategories } from "../templates/TemplateBrowser.jsx";
import useTemplateSearch from "../../hooks/useTemplateSearch";
import { Button, Dialog, EmptyState, ErrorNotice, Input } from "../../ui";

const round = (n) => Math.round(n * 10) / 10;

/**
 * Search-and-pick dialog (scales to any library size) for the right-hand properties panel: it adds a template to a
 * building's apartment mix, or replaces one ("Change template"). A new template can be created from here as well.
 */
export default function TemplateChooserDialog({ title = "Choose an apartment template", description = "Search the library and choose an apartment template.", excludeIds = [], onChoose, onClose, onLoaded }) {
  const search = useTemplateSearch({ size: 20, accumulate: true, onLoaded });
  const [creating, setCreating] = useState(false);
  const rows = search.items.filter((t) => !excludeIds.includes(t.id));
  const filters = ["All", ...orderCategories(search.categories)];

  return (
    <>
      <Dialog
        title={title}
        description={description}
        size="md"
        onClose={onClose}
        footer={
          <>
            <Button onClick={() => setCreating(true)} style={{ marginRight: "auto" }} data-testid="chooser-new-template">
              <Plus size={16} aria-hidden="true" /> New template
            </Button>
            <Button onClick={onClose}>Cancel</Button>
          </>
        }
      >
        <div className="input-group" style={{ marginBottom: 12 }}>
          <Search size={16} aria-hidden="true" />
          <Input data-autofocus type="search" placeholder="Search templates" aria-label="Search templates" value={search.query} onChange={(e) => search.setQuery(e.target.value)} />
        </div>
        <div className="template-filters" role="group" aria-label="Filter by category" style={{ marginBottom: 12 }}>
          {filters.map((c) => (
            <button key={c} type="button" className="chip" aria-pressed={search.category === c} onClick={() => search.setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
        {search.status === "error" && <ErrorNotice>{search.error}</ErrorNotice>}
        {search.status === "ready" && rows.length === 0 && <EmptyState title="No matching templates" />}
        <ul className="picker__list" style={{ maxHeight: 360, overflowY: "auto" }}>
          {rows.map((t) => (
            <li key={t.id} className="picker__row" style={{ cursor: "pointer" }}>
              <button type="button" className="picker__main" onClick={() => onChoose(t)} data-testid="chooser-row">
                <span className="picker__thumb">
                  <TemplateThumb template={t} />
                </span>
                <span className="picker__text">
                  <span className="picker__name">{t.name}</span>
                  <span className="picker__meta">
                    {t.type} · {t.bedrooms} bed · {round(t.area)} m²
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {search.hasMore && (
          <Button size="sm" block onClick={search.loadMore} loading={search.status === "loading"} style={{ marginTop: 8 }}>
            Load more
          </Button>
        )}
      </Dialog>
      {creating && (
        <TemplateWizard
          template={null}
          categories={search.categories}
          onSaved={(saved) => {
            setCreating(false);
            onChoose(saved);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}
