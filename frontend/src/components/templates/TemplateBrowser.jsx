import { Archive, LayoutTemplate, Plus, Search } from "lucide-react";
import useTemplateSearch from "../../hooks/useTemplateSearch";
import TemplateCard from "./TemplateCard.jsx";
import { Button, EmptyState, ErrorNotice, Input, Select, Skeleton } from "../../ui";

const PREFERRED_ORDER = ["2 BHK", "3 BHK", "4 BHK"];

export function orderCategories(categories) {
  const known = PREFERRED_ORDER.filter((c) => categories.includes(c));
  const others = categories.filter((c) => !PREFERRED_ORDER.includes(c)).sort();
  return [...known, ...others];
}

/**
 * Library toolbar + filters + results for the Templates page.
 * Toolbar is ONE row: search ~80 %, "New template" ~20 % (CSS grid in pages.css).
 */
export default function TemplateBrowser({ onOpen, onCreate, search }) {
  const s = search;
  const filters = ["All", ...orderCategories(s.categories)];

  return (
    <div>
      <div className="template-toolbar">
        <div className="input-group">
          <Search size={16} aria-hidden="true" />
          <Input type="search" placeholder="Search templates" aria-label="Search templates" value={s.query} onChange={(e) => s.setQuery(e.target.value)} />
        </div>
        <Button variant="primary" onClick={onCreate}>
          <Plus size={16} aria-hidden="true" /> New template
        </Button>
      </div>

      <div className="template-filters" role="group" aria-label="Filter by category">
        {filters.map((c) => (
          <button key={c} type="button" className="chip" aria-pressed={s.category === c} onClick={() => s.setCategory(c)}>
            {c}
          </button>
        ))}
        <button type="button" className="chip" aria-pressed={s.archived} onClick={() => s.setArchived(!s.archived)} data-testid="show-archived" title="Archived templates are hidden from the library and the pickers">
          <Archive size={13} aria-hidden="true" /> Archived
        </button>
        <Select aria-label="Sort templates" className="template-filters__sort" value={s.sort} onChange={(e) => s.setSort(e.target.value)}>
          <option value="name">Name (A–Z)</option>
          <option value="newest">Newest first</option>
          <option value="area">Smallest area</option>
        </Select>
      </div>

      {s.status === "error" && (
        <>
          <ErrorNotice>{s.error}</ErrorNotice>
          <Button onClick={s.reload}>Try again</Button>
        </>
      )}

      {s.status === "loading" && s.items.length === 0 && (
        <div className="template-grid" aria-busy="true" aria-label="Loading templates">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="card">
              <Skeleton height={150} style={{ borderRadius: 0 }} />
              <div style={{ padding: 16 }}>
                <Skeleton height={14} width="70%" />
                <Skeleton height={12} width="50%" style={{ marginTop: 8 }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {s.status === "ready" && s.items.length === 0 && (
        <EmptyState
          icon={LayoutTemplate}
          title={s.archived ? "No archived templates" : s.query || s.category !== "All" ? "No templates match" : "No templates yet"}
          action={
            !s.query && s.category === "All" && !s.archived ? (
              <Button variant="primary" onClick={onCreate}>
                Create the first template
              </Button>
            ) : undefined
          }
        >
          {s.archived ? "Templates you archive appear here. You can restore them at any time." : s.query || s.category !== "All" ? "Try a different search or category." : "Templates are the apartment layouts you place in buildings."}
        </EmptyState>
      )}

      {s.items.length > 0 && (
        <div className="template-grid" style={{ opacity: s.status === "loading" ? 0.6 : 1 }}>
          {s.items.map((template) => (
            <TemplateCard key={template.id} template={template} onOpen={onOpen} />
          ))}
        </div>
      )}

      {s.totalPages > 1 && (
        <nav className="template-pager" aria-label="Template pages">
          <Button size="sm" disabled={s.page === 0} onClick={() => s.setPage(s.page - 1)}>
            Previous
          </Button>
          <span className="muted" aria-live="polite">
            Page {s.page + 1} of {s.totalPages} · {s.totalElements} templates
          </span>
          <Button size="sm" disabled={!s.hasMore} onClick={() => s.setPage(s.page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
