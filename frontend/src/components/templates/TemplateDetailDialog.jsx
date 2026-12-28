import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, ArchiveRestore, Info, Pencil, Trash2 } from "lucide-react";
import TemplateThumb from "./TemplateThumb.jsx";
import { Badge, Button, ConfirmDialog, Dialog } from "../../ui";
import { useToast } from "../../ui";
import { formatDate } from "../../utils/dates";
import { describeRoom, isLabelled } from "../../planner/rooms";
import * as templateService from "../../services/templateService";
import { errorMessage } from "../../services/api";

const round = (n) => Math.round(n * 10) / 10;

/**
 * Preview of one template, with the actions its owner may use:
 *   Edit; Delete (only while no saved building uses it); Archive (hides it from the library and the pickers while the
 *   buildings that use it keep working); Restore.
 * A template that cannot be deleted says why, and which buildings use it: there is never a dead or silent button.
 * `manage` = false (the planner) shows the facts and a pointer to the Templates page instead of the actions, because
 * the planner holds unsaved buildings the server does not know about.
 * The server enforces the same rules whatever this dialog shows.
 */
export default function TemplateDetailDialog({ template, onClose, onEdit, onChanged, manage = true }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(null); // "delete" | "archive"
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState(null);
  const geometry = template.geometry;
  const builtIn = Boolean(template.systemKey);
  const shared = !template.editable && !builtIn;
  const inUse = template.usageCount > 0;

  // the names of the buildings that use it (only worth a request when there are some)
  useEffect(() => {
    setUsage(null);
    if (!template.editable || !template.usageCount) return;
    let cancelled = false;
    templateService.getTemplateUsage(template.id).then((u) => !cancelled && setUsage(u)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [template.id, template.editable, template.usageCount]);

  async function run(kind) {
    setBusy(true);
    try {
      if (kind === "delete") {
        await templateService.deleteTemplate(template.id);
        toast.success(`Deleted "${template.name}"`);
        onChanged?.("deleted", template);
      } else if (kind === "archive") {
        const saved = await templateService.archiveTemplate(template.id);
        toast.success(`Archived "${template.name}". Buildings that use it are unchanged.`);
        onChanged?.("archived", saved);
      } else {
        const saved = await templateService.restoreTemplate(template.id);
        toast.success(`Restored "${template.name}"`);
        onChanged?.("restored", saved);
      }
    } catch (err) {
      // the server's own words ("... is used by 1 building (...)") are the explanation
      toast.error(errorMessage(err, `Could not ${kind} the template`));
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  }

  const actions = manage && template.editable && !builtIn && (
    <>
      {template.deletable && (
        <Button variant="danger" onClick={() => setConfirming("delete")} disabled={busy} data-testid="template-delete">
          <Trash2 size={16} aria-hidden="true" /> Delete
        </Button>
      )}
      {template.archivable && !template.archived && inUse && (
        <Button onClick={() => setConfirming("archive")} disabled={busy} data-testid="template-archive">
          <Archive size={16} aria-hidden="true" /> Archive
        </Button>
      )}
      {template.archived && (
        <Button onClick={() => run("restore")} disabled={busy} data-testid="template-restore">
          <ArchiveRestore size={16} aria-hidden="true" /> Restore
        </Button>
      )}
    </>
  );

  return (
    <>
      <Dialog
        size="lg"
        title={template.name}
        description={template.description || undefined}
        onClose={onClose}
        footer={
          <>
            <span style={{ marginRight: "auto", display: "inline-flex", gap: 8 }}>{actions}</span>
            {manage && template.editable && onEdit && (
              <Button onClick={() => onEdit(template)}>
                <Pencil size={16} aria-hidden="true" /> Edit
              </Button>
            )}
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          </>
        }
      >
        <div className="template-detail">
          <div className="template-detail__image">
            <TemplateThumb template={template} />
          </div>
          <div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Badge tone="primary">{template.type}</Badge>
              {builtIn && <Badge>Built-in template</Badge>}
              {shared && <Badge>Shared template</Badge>}
              {template.archived && <Badge tone="warn">Archived</Badge>}
              {geometry && <Badge tone="ok">Editable footprint</Badge>}
            </div>

            {/* why a template cannot be deleted / edited, in words, with the way forward */}
            {template.editable && !builtIn && inUse && (
              <div className="notice" role="status" style={{ marginTop: 12 }} data-testid="template-usage">
                <Info size={14} aria-hidden="true" style={{ verticalAlign: "-2px" }} />{" "}
                <strong>Used by {template.usageCount} building{template.usageCount === 1 ? "" : "s"}</strong>, so it cannot be deleted.
                {usage && (
                  <ul className="usage-list">
                    {usage.projects.map((p) => (
                      <li key={p.projectId}>
                        <Link to={`/project/${p.projectId}/site`}>{p.projectName}</Link>: {p.buildings.join(", ")}
                      </li>
                    ))}
                  </ul>
                )}
                {!template.archived && manage && <span> Archive it to hide it from the library; those buildings keep their copy.</span>}
              </div>
            )}
            {builtIn && <p className="muted" style={{ marginTop: 12 }}>Built-in templates are part of the application: they cannot be edited, archived or deleted.</p>}
            {shared && <p className="muted" style={{ marginTop: 12 }}>This is a shared template. Only its owner can edit, archive or delete it.</p>}
            {!manage && template.editable && !builtIn && (
              <p className="muted" style={{ marginTop: 12 }}>
                To edit, archive or delete this template, open the <Link to="/templates">Templates</Link> page.
              </p>
            )}

            <dl className="detail-list">
              <dt>Bedrooms</dt>
              <dd>{template.bedrooms}</dd>
              <dt>Bathrooms</dt>
              <dd>{template.bathrooms}</dd>
              <dt>Area</dt>
              <dd>{round(template.area)} m²</dd>
              <dt>Dimensions</dt>
              <dd>
                {round(template.width)} × {round(template.length)} m
              </dd>
              <dt>Floor height</dt>
              <dd>{template.floorHeight} m</dd>
              <dt>Max floors</dt>
              <dd>{template.maxFloors}</dd>
              <dt>Added</dt>
              <dd>{formatDate(template.createdAt, "—")}</dd>
              {geometry && (
                <>
                  <dt>Footprint</dt>
                  <dd>
                    {geometry.outline.length} corners, {geometry.walls.length} internal walls
                  </dd>
                  <dt>Source</dt>
                  <dd>{geometry.extractionStatus === "MANUAL" ? "Traced by hand" : geometry.extractionStatus === "BUILT_IN" ? "Built-in layout" : "Detected, then confirmed"}</dd>
                  <dt>Measurements</dt>
                  <dd>{geometry.dimensionsStatus === "ESTIMATED" ? "Estimated" : "Confirmed"}</dd>
                </>
              )}
            </dl>
            {geometry?.rooms?.length > 0 && (
              <>
                <h3 className="detail-heading">Rooms ({geometry.rooms.filter((r) => !isLabelled(r)).length} unlabelled)</h3>
                <ul className="detail-rooms">
                  {geometry.rooms.map((r) => (
                    <li key={r.id}>{isLabelled(r) ? describeRoom(r) : `Unassigned — ${r.area.toFixed(1)} m²`}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </Dialog>
      {confirming === "delete" && (
        <ConfirmDialog
          danger
          title="Delete template?"
          message={`"${template.name}" will be permanently removed from the library. No building uses it. This cannot be undone.`}
          confirmLabel="Delete template"
          onConfirm={() => run("delete")}
          onCancel={() => setConfirming(null)}
        />
      )}
      {confirming === "archive" && (
        <ConfirmDialog
          title="Archive template?"
          message={`"${template.name}" will disappear from the library and the pickers. The ${template.usageCount} building${template.usageCount === 1 ? "" : "s"} that use it keep their copy and nothing changes in them. You can restore it later.`}
          confirmLabel="Archive template"
          onConfirm={() => run("archive")}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}
