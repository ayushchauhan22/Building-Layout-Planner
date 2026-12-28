import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker, useParams } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from "lucide-react";
import EditorToolbar from "../components/planner/EditorToolbar.jsx";
import SiteTree from "../components/planner/SiteTree.jsx";
import PlacementPalette from "../components/planner/PlacementPalette.jsx";
import Canvas2D from "../components/planner/Canvas2D.jsx";
import BuildingInspector from "../components/planner/BuildingInspector.jsx";
import ElementInspector from "../components/planner/ElementInspector.jsx";
import SiteInspector from "../components/planner/SiteInspector.jsx";
import StatusBar from "../components/planner/StatusBar.jsx";
import TemplateChooserDialog from "../components/planner/TemplateChooserDialog.jsx";
import TemplateDetailDialog from "../components/templates/TemplateDetailDialog.jsx";
import { NotFound } from "./ErrorPages.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { MIN_GAP, footprint, footprintPieces, hasMixError, statusOf, validateAll } from "../planner/validation";
import { addTemplate, replaceTemplate } from "../planner/mix";
import { makeSnapshot } from "../planner/layout";
import { BASEMENT, PARKING, elementPieces, newElement } from "../planner/elements";
import { bbox } from "../planner/geometry";
import { subscribeDrag } from "../planner/dragStore";
import * as projectService from "../services/projectService";
import * as templateService from "../services/templateService";
import { errorMessage } from "../services/api";
import { Button, ConfirmDialog, ErrorNotice, IconButton, PageLoader, useToast } from "../ui";

// The 3D engine is only downloaded when the 3D view is opened
const SiteScene = lazy(() => import("../three/SiteScene.jsx"));

// Hotkeys must not fire while the user is typing in a field
const isTyping = (el) => el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable);
const isElementId = (id) => typeof id === "string" && id.startsWith("el-");

export default function SiteEditor() {
  const { projectId } = useParams();
  const toast = useToast();
  const { status: authStatus } = useAuth();

  const [loadState, setLoadState] = useState("loading"); // loading | ready | error | notfound
  const [loadError, setLoadError] = useState("");
  const [projectName, setProjectName] = useState("");
  const [site, setSite] = useState({ width: 100, length: 80 });
  const [templateById, setTemplateById] = useState({});
  const [defaultTemplates, setDefaultTemplates] = useState([]);
  // Undo/redo covers buildings AND parking / basements: every recorded change pushes the previous state onto `past`
  const [history, setHistory] = useState({ past: [], present: { buildings: [], elements: [] }, future: [] });
  // ONE selection for both views, the tree and the inspector: a building / element, optionally one floor or one part
  // (an apartment, the lift, the corridor ...)
  const [sel, setSel] = useState({ id: null, floor: null, part: null });
  const selectedId = sel.id;
  const [revealRequest, setRevealRequest] = useState(null); // asks the canvas to bring the selected item into view
  const [expanded, setExpanded] = useState(() => new Set(["site"])); // tree expansion survives every edit
  const [view, setView] = useState("2d");
  const [snap, setSnap] = useState(false);
  const [angleSnap, setAngleSnap] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [saveState, setSaveState] = useState("idle"); // idle | saving | error
  const [savedAt, setSavedAt] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [confirmSave, setConfirmSave] = useState(null); // { count } when saving with placement errors
  const [previewTemplate, setPreviewTemplate] = useState(null);
  const [choosing, setChoosing] = useState(null); // null | { mode: "add" } | { mode: "replace", templateId }
  const [ghost, setGhost] = useState(null);
  const newId = useRef(0);
  const lastHover = useRef("");

  const { buildings, elements } = history.present;

  // ---- templates cache: the planner only needs the templates its buildings use, plus what the list loaded ----
  const registerTemplates = useCallback((list) => {
    setTemplateById((current) => {
      let changed = false;
      const next = { ...current };
      for (const t of list) {
        if (!current[t.id] || current[t.id].updatedAt !== t.updatedAt || current[t.id].revision !== t.revision) {
          next[t.id] = t;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, []);

  const templates = useMemo(() => Object.values(templateById), [templateById]);
  const validation = useMemo(
    () => (loadState === "ready" ? validateAll(buildings, site, templates, elements) : {}),
    [buildings, elements, site, templates, loadState]
  );

  const snapshotOf = (siteValue, list, extra) => JSON.stringify({ site: siteValue, buildings: list, elements: extra });
  const dirty = loadState === "ready" && snapshotOf(site, buildings, elements) !== savedSnapshot;

  const select = useCallback((id, extra = {}) => {
    setSel({ id: id ?? null, floor: extra.floor ?? null, part: extra.part ?? null });
    if (id && extra.fromTree) setRevealRequest((r) => ({ id, n: (r?.n || 0) + 1 }));
    if (id && extra.floor !== undefined && extra.floor !== null) setExpanded((e) => new Set([...e, "site", id]));
  }, []);

  const toggleNode = useCallback((id) => {
    setExpanded((e) => {
      const next = new Set(e);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // ---- loading ---------------------------------------------------------------------------------------------
  const applyProject = useCallback((project, keepSelectionIndex = null) => {
    setProjectName(project.name);
    setSite(project.site);
    setHistory({ past: [], present: { buildings: project.buildings, elements: project.elements }, future: [] });
    setSavedSnapshot(JSON.stringify({ site: project.site, buildings: project.buildings, elements: project.elements }));
    setSel({ id: keepSelectionIndex !== null ? project.buildings[keepSelectionIndex]?.id ?? null : null, floor: null, part: null });
  }, []);

  const load = useCallback(async () => {
    setLoadState("loading");
    try {
      const project = await projectService.getProject(projectId);
      const ids = [...new Set(project.buildings.flatMap((b) => b.distribution.map((d) => d.templateId)))];
      const [used, defaults] = await Promise.all([templateService.getTemplatesByIds(ids), templateService.getDefaultTemplates().catch(() => [])]);
      registerTemplates([...used, ...defaults]);
      setDefaultTemplates(defaults);

      // Buildings render from their snapshot, so even a deleted template does not break them. Only an entry with
      // neither a snapshot nor a live template cannot be drawn, and is dropped with a message.
      const known = new Set(used.map((t) => t.id));
      let dropped = 0;
      const loaded = project.buildings
        .map((b) => ({
          ...b,
          distribution: b.distribution
            .filter((d) => d.snapshot || known.has(d.templateId))
            .map((d) => (d.snapshot ? d : { ...d, snapshot: makeSnapshot(used.find((t) => t.id === d.templateId)) })),
        }))
        .filter((b) => {
          if (b.distribution.length === 0) dropped++;
          return b.distribution.length > 0;
        });
      applyProject({ ...project, buildings: loaded });
      if (dropped) toast.error(`${dropped} building(s) used templates that are no longer available and were removed from the view.`);
      setLoadState("ready");
    } catch (err) {
      if (err.response?.status === 404 || err.response?.status === 403) setLoadState("notfound");
      else {
        setLoadError(errorMessage(err, "Could not open the project"));
        setLoadState("error");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, applyProject, registerTemplates]);

  useEffect(() => {
    load();
  }, [load]);

  // ---- history ---------------------------------------------------------------------------------------------
  // `record` = false is used while dragging so one drag is a single undo step
  function change(update, record = true) {
    setHistory((h) => ({
      past: record ? [...h.past, h.present] : h.past,
      present: update(h.present),
      future: record ? [] : h.future,
    }));
    setSaveState((s) => (s === "error" ? "idle" : s));
  }

  const undo = useCallback(() => setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past.at(-1), future: [h.present, ...h.future] } : h)), []);
  const redo = useCallback(() => setHistory((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h)), []);

  useEffect(() => {
    function onKey(event) {
      if (isTyping(document.activeElement) || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        event.shiftKey ? redo() : undo();
      } else if (key === "y") {
        event.preventDefault();
        redo();
      } else if (key === "s") {
        event.preventDefault();
        document.querySelector('[data-testid="save-button"]')?.click();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // ---- editing buildings and elements ------------------------------------------------------------------------
  // new entries in a mix get a snapshot of the template as it is now
  function withSnapshots(distribution) {
    return distribution.map((d) => (d.snapshot || !templateById[d.templateId] ? d : { ...d, snapshot: makeSnapshot(templateById[d.templateId]) }));
  }

  function updateItem(id, patch, record = true) {
    const next = patch.distribution ? { ...patch, distribution: withSnapshots(patch.distribution) } : patch;
    if (isElementId(id)) change((p) => ({ ...p, elements: p.elements.map((e) => (e.id === id ? { ...e, ...next } : e)) }), record);
    else change((p) => ({ ...p, buildings: p.buildings.map((b) => (b.id === id ? { ...b, ...next } : b)) }), record);
  }

  const defaultTemplate = useMemo(
    () => defaultTemplates.find((t) => t.systemKey === "default-2bhk") || templates.find((t) => t.type === "2 BHK") || null,
    [defaultTemplates, templates]
  );

  function nextName(base, list) {
    const taken = new Set(list.map((i) => i.name));
    if (!taken.has(base)) return base;
    let n = 2;
    while (taken.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  function buildingFor(template, x, z, id) {
    return {
      id, name: nextName(`Building ${buildings.length + 1}`, buildings), x, y: 0, z, rotation: 0,
      floors: 5, floorHeight: template.floorHeight, unitsPerFloor: 4,
      distribution: [{ templateId: template.id, percentage: 100, snapshot: makeSnapshot(template) }],
    };
  }

  // The thing a palette item / template would create, at a given centre. null = cannot be created right now.
  function candidateFor(payload, x, z, id) {
    if (payload.kind === "tower" || payload.kind === "template") {
      const template = payload.kind === "tower" ? defaultTemplate : templateById[payload.templateId];
      return template ? { kind: "building", item: buildingFor(template, x, z, id) } : null;
    }
    const type = payload.kind === "parking" ? PARKING : BASEMENT;
    const count = elements.filter((e) => e.type === type).length + 1;
    const el = newElement(type, id, x, z, count);
    el.name = nextName(el.name, elements);
    return { kind: "element", item: el };
  }

  function validateCandidate(candidate) {
    const b = candidate.kind === "building" ? [...buildings, candidate.item] : buildings;
    const e = candidate.kind === "element" ? [...elements, candidate.item] : elements;
    return validateAll(b, site, templates, e)[candidate.item.id] || [];
  }

  // Click-to-add (the accessible alternative to dragging): the first spot near the middle that is free of errors
  function findFreeSpot(payload) {
    const cx = Math.round(site.width / 2);
    const cz = Math.round(site.length / 2);
    const step = 6;
    for (let ring = 0; ring <= 12; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dz = -ring; dz <= ring; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cand = candidateFor(payload, cx + dx * step, cz + dz * step, "probe");
          if (!cand) return null;
          const found = validateCandidate(cand);
          if (!found.some((m) => m.level === "error" || m.level === "warn")) return [cx + dx * step, cz + dz * step];
        }
      }
    }
    // no completely clean spot: at least avoid an error
    for (let ring = 0; ring <= 12; ring++) {
      for (let dx = -ring; dx <= ring; dx++) {
        for (let dz = -ring; dz <= ring; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cand = candidateFor(payload, cx + dx * step, cz + dz * step, "probe");
          if (cand && !validateCandidate(cand).some((m) => m.level === "error")) return [cx + dx * step, cz + dz * step];
        }
      }
    }
    return [cx, cz];
  }

  function addPayload(payload, point) {
    const spot = point || findFreeSpot(payload);
    if (!spot) {
      toast.error("There is no default 2 BHK template yet. Add an apartment template first.");
      return;
    }
    const isEl = payload.kind === "parking" || payload.kind === "basement";
    const id = isEl ? `el-new-${newId.current++}` : `new-${newId.current++}`;
    const cand = candidateFor(payload, spot[0], spot[1], id);
    if (!cand) {
      toast.error("That template is not available any more.");
      return;
    }
    if (cand.kind === "building") change((p) => ({ ...p, buildings: [...p.buildings, cand.item] }));
    else change((p) => ({ ...p, elements: [...p.elements, cand.item] }));
    select(id);
    lastHover.current = "";
    setGhost(null);
  }

  // placement preview while dragging over the canvas
  function handleHover(payload, point) {
    const key = `${payload.kind}:${payload.templateId ?? ""}:${point[0]}:${point[1]}`;
    if (key === lastHover.current) return;
    lastHover.current = key;
    const cand = candidateFor(payload, point[0], point[1], "ghost");
    if (!cand) return setGhost(null);
    const messages = validateCandidate(cand);
    const status = statusOf(messages);
    const pieces = cand.kind === "building" ? footprintPieces(cand.item, templateById) : elementPieces(cand.item);
    const box = bbox(pieces.flatMap((p) => p.poly));
    setGhost({
      pieces: pieces.map((p) => p.poly), status, at: point, half: Math.max(box.w, box.l) / 2,
      message: messages.find((m) => m.level !== "info")?.text || null,
    });
  }

  useEffect(
    () => subscribeDrag((payload) => {
      if (!payload) {
        lastHover.current = "";
        setGhost(null);
      }
    }),
    []
  );

  function duplicateItem(item) {
    const id = isElementId(item.id) ? `el-new-${newId.current++}` : `new-${newId.current++}`;
    if (isElementId(item.id)) {
      change((p) => ({ ...p, elements: [...p.elements, { ...item, id, name: nextName(`${item.name} copy`, p.elements), x: item.x + item.width + 2 }] }));
    } else {
      const { w } = footprint(item, templateById);
      change((p) => ({ ...p, buildings: [...p.buildings, { ...item, id, name: nextName(`${item.name} copy`, p.buildings), x: item.x + w + MIN_GAP }] }));
    }
    select(id);
  }

  function deleteItem(id) {
    if (isElementId(id)) change((p) => ({ ...p, elements: p.elements.filter((e) => e.id !== id) }));
    else change((p) => ({ ...p, buildings: p.buildings.filter((b) => b.id !== id) }));
    select(null);
  }

  // explicit action: bring one building up to the template's latest version
  function updateSnapshot(buildingId, templateId) {
    const live = templateById[templateId];
    if (!live) return;
    change((p) => ({
      ...p,
      buildings: p.buildings.map((b) => (b.id !== buildingId ? b : {
        ...b,
        distribution: b.distribution.map((d) => (d.templateId === templateId ? { ...d, snapshot: makeSnapshot(live) } : d)),
      })),
    }));
    toast.info(`"${live.name}" updated in this building.`);
  }

  function openProperties() {
    setRightOpen(true);
    setTimeout(() => document.querySelector(".inspector__name")?.focus(), 50);
  }

  // ---- saving ----------------------------------------------------------------------------------------------
  async function performSave() {
    const index = buildings.findIndex((b) => b.id === selectedId);
    setSaveState("saving");
    try {
      const saved = await projectService.saveLayout(projectId, site, buildings, elements);
      applyProject(saved, index >= 0 ? index : null);
      setSavedAt(new Date());
      setSaveState("idle");
      toast.success("Project saved");
    } catch (err) {
      setSaveState("error");
      toast.error(errorMessage(err, "Could not save the project. Your changes are still here, try again."));
    }
  }

  function handleSave() {
    if (saveState === "saving") return;
    // an apartment mix that is not exactly 100% can never be saved (the server refuses it too)
    const badMix = buildings.find((b) => hasMixError(validation[b.id]));
    if (badMix) {
      select(badMix.id);
      return toast.error(`Fix the apartment mix of "${badMix.name}" first: it must total exactly 100%.`);
    }
    const errors = Object.values(validation).flat().filter((m) => m.level === "error").length;
    if (errors) return setConfirmSave({ count: errors });
    performSave();
  }

  // ---- leaving with unsaved changes -----------------------------------------------------------------------
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && authStatus === "authed" && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = ""; // the browser shows its own "Leave site?" text
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- render ----------------------------------------------------------------------------------------------
  if (loadState === "notfound") return <NotFound />;
  if (loadState === "loading") return <PageLoader label="Opening project..." />;
  if (loadState === "error") {
    return (
      <div className="page">
        <ErrorNotice>{loadError}</ErrorNotice>
        <Button onClick={load}>Try again</Button>
      </div>
    );
  }

  const selectedBuilding = buildings.find((b) => b.id === selectedId);
  const selectedElement = elements.find((e) => e.id === selectedId);
  const selectedFloor = selectedBuilding && sel.floor !== null ? Math.min(sel.floor, selectedBuilding.floors - 1) : null;
  const viewApi = () => (view === "2d" ? canvasRef.current : sceneRef.current);

  return (
    <div className="editor">
      <EditorToolbar
        projectName={projectName}
        view={view}
        onViewChange={setView}
        snap={snap}
        onSnapChange={setSnap}
        angleSnap={angleSnap}
        onAngleSnapChange={setAngleSnap}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        onUndo={undo}
        onRedo={redo}
        onZoom={(factor) => viewApi()?.zoomBy(factor)}
        onFit={() => viewApi()?.fit()}
        onSave={handleSave}
        saveState={saveState}
        savedAt={savedAt}
        dirty={dirty}
      />

      <div className="editor-main">
        {leftOpen ? (
          <aside className="library-panel" aria-label="Site tree">
            <div className="panel-collapse">
              <IconButton label="Collapse left panel" icon={PanelLeftClose} size="sm" tooltipSide="right" onClick={() => setLeftOpen(false)} />
            </div>
            <SiteTree
              site={site}
              buildings={buildings}
              elements={elements}
              validation={validation}
              selectedId={selectedId}
              selectedFloor={selectedBuilding ? selectedFloor : null}
              expanded={expanded}
              onToggle={toggleNode}
              onExpandAll={() => setExpanded(new Set(["site", ...buildings.map((b) => b.id)]))}
              onCollapseAll={() => setExpanded(new Set(["site"]))}
              onSelect={select}
            />
          </aside>
        ) : (
          <div className="panel-rail panel-rail--left">
            <IconButton label="Open site tree" icon={PanelLeftOpen} size="sm" tooltipSide="right" onClick={() => setLeftOpen(true)} />
          </div>
        )}

        <div className="scene-container">
          {view === "2d" && (
            <Canvas2D
              ref={canvasRef}
              site={site}
              buildings={buildings}
              elements={elements}
              templateById={templateById}
              validation={validation}
              selectedId={selectedId}
              selectedFloor={selectedBuilding ? selectedFloor : null}
              selectedPart={selectedBuilding ? sel.part : null}
              revealRequest={revealRequest}
              snap={snap}
              angleSnap={angleSnap}
              ghost={ghost}
              onSelect={select}
              onMove={(id, x, z, first) => updateItem(id, { x, z }, first)}
              onRotate={(id, rotation, first) => updateItem(id, { rotation }, first)}
              onResize={(id, patch, first) => updateItem(id, patch, first)}
              onCancelGesture={undo}
              onPlacementHover={handleHover}
              onPlacementLeave={() => {
                lastHover.current = "";
                setGhost(null);
              }}
              onDropPayload={(payload, point) => addPayload(payload, point)}
              onDuplicate={duplicateItem}
              onRequestDelete={setPendingDelete}
              onOpenProperties={openProperties}
            />
          )}
          {view === "3d" && (
            <Suspense fallback={<PageLoader label="Loading 3D view..." />}>
              <SiteScene
                ref={sceneRef}
                site={site}
                buildings={buildings}
                elements={elements}
                templateById={templateById}
                validation={validation}
                selectedId={selectedId}
                selectedFloor={selectedBuilding ? selectedFloor : null}
                selectedPart={selectedBuilding ? sel.part : null}
                revealRequest={revealRequest}
                snap={snap}
                onSelect={select}
                onMove={(id, x, z, first) => updateItem(id, { x, z }, first)}
                onRotate={(id, rotation, first) => updateItem(id, { rotation }, first)}
                onCancelGesture={undo}
                onDuplicate={duplicateItem}
                onRequestDelete={setPendingDelete}
                onOpenProperties={openProperties}
              />
            </Suspense>
          )}
        </div>

        {rightOpen ? (
          <aside className="side-panel" aria-label="Properties">
            <div className="panel-collapse panel-collapse--right">
              <IconButton label="Collapse properties" icon={PanelRightClose} size="sm" tooltipSide="left" onClick={() => setRightOpen(false)} />
            </div>
            <PlacementPalette onAdd={(kind) => addPayload({ kind })} />
            {selectedBuilding ? (
              <BuildingInspector
                building={selectedBuilding}
                templateById={templateById}
                messages={validation[selectedBuilding.id] || []}
                selectedFloor={selectedFloor}
                selectedPart={sel.part}
                onSelectFloor={(floor) => {
                  if (floor === null) setSel((x) => ({ ...x, floor: null }));
                  else select(selectedBuilding.id, { floor });
                }}
                onClearPart={() => setSel((x) => ({ ...x, part: null }))}
                onChange={(patch) => updateItem(selectedBuilding.id, patch)}
                onPreviewTemplate={setPreviewTemplate}
                onRequestAddTemplate={() => setChoosing({ mode: "add" })}
                onRequestReplaceTemplate={(templateId) => setChoosing({ mode: "replace", templateId })}
                onUpdateSnapshot={(templateId) => updateSnapshot(selectedBuilding.id, templateId)}
              />
            ) : selectedElement ? (
              <ElementInspector element={selectedElement} messages={validation[selectedElement.id] || []} onChange={(patch) => updateItem(selectedElement.id, patch)} />
            ) : (
              <SiteInspector site={site} onChange={setSite} buildings={buildings} elements={elements} validation={validation} onSelect={select} />
            )}
          </aside>
        ) : (
          <div className="panel-rail panel-rail--right">
            <IconButton label="Open properties" icon={PanelRightOpen} size="sm" tooltipSide="left" onClick={() => setRightOpen(true)} />
          </div>
        )}
      </div>

      <StatusBar buildings={buildings} elements={elements} site={site} validation={validation} onSelectProblem={(id) => select(id, { fromTree: true })} />

      {pendingDelete && (
        <ConfirmDialog
          danger
          title={`Delete ${pendingDelete.name}?`}
          message="It is removed from the plan. You can bring it back with Undo until you save."
          confirmLabel="Delete"
          onConfirm={() => {
            deleteItem(pendingDelete.id);
            setPendingDelete(null);
          }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
      {confirmSave && (
        <ConfirmDialog
          title="Save with placement errors?"
          message={`The design still has ${confirmSave.count} placement error${confirmSave.count === 1 ? "" : "s"} (overlaps, items outside the site or invalid footprints). You can save it anyway and fix it later.`}
          confirmLabel="Save anyway"
          onConfirm={() => {
            setConfirmSave(null);
            performSave();
          }}
          onCancel={() => setConfirmSave(null)}
        />
      )}
      {blocker.state === "blocked" && (
        <ConfirmDialog
          danger
          title="Leave without saving?"
          message="You have changes that are not saved. If you leave now they will be lost."
          confirmLabel="Leave and discard"
          cancelLabel="Stay"
          onConfirm={() => blocker.proceed()}
          onCancel={() => blocker.reset()}
        />
      )}
      {previewTemplate && <TemplateDetailDialog template={previewTemplate} manage={false} onClose={() => setPreviewTemplate(null)} />}
      {choosing && selectedBuilding && (
        <TemplateChooserDialog
          title={choosing.mode === "replace" ? "Change the apartment template" : "Add a template to the mix"}
          description={choosing.mode === "replace" ? "The building keeps its percentage; only the apartments change." : "Search the library and choose an apartment template."}
          excludeIds={selectedBuilding.distribution.map((d) => d.templateId)}
          onLoaded={registerTemplates}
          onClose={() => setChoosing(null)}
          onChoose={(template) => {
            registerTemplates([template]);
            const base = choosing.mode === "replace" ? replaceTemplate(selectedBuilding.distribution, choosing.templateId, template.id) : addTemplate(selectedBuilding.distribution, template.id);
            const next = base.map((d) => (d.templateId === template.id && !d.snapshot ? { ...d, snapshot: makeSnapshot(template) } : d));
            updateItem(selectedBuilding.id, { distribution: next });
            setChoosing(null);
          }}
        />
      )}
    </div>
  );
}
