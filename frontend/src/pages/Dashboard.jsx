import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building, FolderOpen, Layers, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react";
import { PageHeader } from "../components/AppShell.jsx";
import CreateProjectDialog from "../components/CreateProjectDialog.jsx";
import * as projectService from "../services/projectService";
import { errorMessage } from "../services/api";
import { formatDateTime, parseTimestamp } from "../utils/dates";
import { Button, Card, ConfirmDialog, DropdownMenu, EmptyState, ErrorNotice, Input, Select, Skeleton, useToast } from "../ui";

const SORTS = {
  updated: { label: "Recently updated", compare: (a, b) => time(b) - time(a) },
  name: { label: "Name (A–Z)", compare: (a, b) => a.name.localeCompare(b.name) },
  buildings: { label: "Most buildings", compare: (a, b) => b.buildingCount - a.buildingCount },
};

// projects without a usable timestamp sort last, never "first of 1970"
const time = (p) => parseTimestamp(p.updatedAt)?.getTime() ?? 0;

export default function Dashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const [projects, setProjects] = useState([]);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("updated");
  const [showCreate, setShowCreate] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      setProjects(await projectService.getProjects());
      setStatus("ready");
    } catch (err) {
      setError(errorMessage(err, "Could not load your projects"));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(name, width, length) {
    const created = await projectService.createProject(name, width, length);
    setShowCreate(false);
    toast.success(`Project "${created.name}" created`);
    navigate(`/project/${created.id}/site`);
  }

  async function handleDelete() {
    const project = pendingDelete;
    setPendingDelete(null);
    try {
      await projectService.deleteProject(project.id);
      setProjects((list) => list.filter((p) => p.id !== project.id));
      toast.success(`Deleted "${project.name}"`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not delete the project"));
    }
  }

  const visible = useMemo(
    () =>
      projects
        .filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
        .sort(SORTS[sort].compare),
    [projects, search, sort]
  );

  const totalBuildings = projects.reduce((sum, p) => sum + p.buildingCount, 0);
  const totalFloors = projects.reduce((sum, p) => sum + p.floorCount, 0);

  return (
    <div className="page">
      <PageHeader
        title="Projects"
        description="Open a project to place buildings on its site."
        actions={
          <Button variant="primary" onClick={() => setShowCreate(true)}>
            <Plus size={16} aria-hidden="true" /> New project
          </Button>
        }
      />

      <div className="stat-row" aria-label="Totals">
        <Stat icon={FolderOpen} label="Projects" value={projects.length} />
        <Stat icon={Building} label="Buildings" value={totalBuildings} />
        <Stat icon={Layers} label="Floors" value={totalFloors} />
      </div>

      <div className="list-toolbar">
        <div className="input-group list-toolbar__search">
          <Search size={16} aria-hidden="true" />
          <Input type="search" placeholder="Search projects" aria-label="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select aria-label="Sort projects" value={sort} onChange={(e) => setSort(e.target.value)} className="list-toolbar__sort">
          {Object.entries(SORTS).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </div>

      {status === "error" && (
        <>
          <ErrorNotice>{error}</ErrorNotice>
          <Button onClick={load}>Try again</Button>
        </>
      )}

      {status === "loading" && (
        <div className="project-grid" aria-busy="true" aria-label="Loading projects">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="project-card">
              <Skeleton height={20} width="60%" />
              <Skeleton height={14} width="80%" style={{ marginTop: 12 }} />
              <Skeleton height={14} width="50%" style={{ marginTop: 8 }} />
            </Card>
          ))}
        </div>
      )}

      {status === "ready" && projects.length === 0 && (
        <EmptyState
          icon={FolderOpen}
          title="No projects yet"
          action={
            <Button variant="primary" onClick={() => setShowCreate(true)}>
              Create your first project
            </Button>
          }
        >
          A project is one site with its buildings.
        </EmptyState>
      )}

      {status === "ready" && projects.length > 0 && visible.length === 0 && (
        <EmptyState icon={Search} title="No projects match your search">
          Try a different name.
        </EmptyState>
      )}

      {status === "ready" && visible.length > 0 && (
        <div className="project-grid">
          {visible.map((project) => (
            <ProjectCard key={project.id} project={project} onOpen={() => navigate(`/project/${project.id}/site`)} onDelete={() => setPendingDelete(project)} />
          ))}
        </div>
      )}

      {showCreate && <CreateProjectDialog onCreate={handleCreate} onClose={() => setShowCreate(false)} />}
      {pendingDelete && (
        <ConfirmDialog
          danger
          title="Delete project?"
          message={`"${pendingDelete.name}" and all of its buildings will be permanently deleted. This cannot be undone.`}
          confirmLabel="Delete project"
          onConfirm={handleDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value }) {
  return (
    <Card className="stat">
      <Icon size={18} aria-hidden="true" />
      <div>
        <div className="stat__value">{value}</div>
        <div className="muted">{label}</div>
      </div>
    </Card>
  );
}

function ProjectCard({ project, onOpen, onDelete }) {
  return (
    <Card className="project-card">
      <div className="project-card__head">
        <h2 className="project-card__title">
          <button type="button" className="project-card__open" onClick={onOpen}>
            {project.name}
          </button>
        </h2>
        <DropdownMenu
          trigger={
            <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label={`Actions for ${project.name}`}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
          }
          items={[
            { label: "Open", icon: FolderOpen, onSelect: onOpen },
            { separator: true },
            { label: "Delete", icon: Trash2, danger: true, onSelect: onDelete },
          ]}
        />
      </div>
      <dl className="project-card__meta">
        <div>
          <dt>Updated</dt>
          <dd data-testid="project-updated">{formatDateTime(project.updatedAt)}</dd>
        </div>
        <div>
          <dt>Buildings</dt>
          <dd>
            {project.buildingCount} · {project.floorCount} floor{project.floorCount === 1 ? "" : "s"}
          </dd>
        </div>
        <div>
          <dt>Site</dt>
          <dd>
            {project.siteWidth} × {project.siteLength} m
          </dd>
        </div>
      </dl>
    </Card>
  );
}
