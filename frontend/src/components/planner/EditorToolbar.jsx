import { Link } from "react-router-dom";
import { ArrowLeft, Check, CloudOff, Loader2, Magnet, Maximize, Minus, Plus, Redo2, RotateCw, Save, Undo2 } from "lucide-react";
import { AccountMenu, ShellMenuButton } from "../AppShell.jsx";
import { Button, IconButton } from "../../ui";

/**
 * The planner's single header row. It replaces the profile row + navigation row the page used to have, so the canvas
 * gets the height back: project name, undo / redo, 2D / 3D, zoom + fit, snapping, save status + Save, and the account
 * menu (small and last: secondary).
 */
export default function EditorToolbar({
  projectName, view, onViewChange, snap, onSnapChange, angleSnap, onAngleSnapChange,
  canUndo, canRedo, onUndo, onRedo, onZoom, onFit, onSave, saveState, savedAt, dirty,
}) {
  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Planner toolbar">
      <ShellMenuButton />
      <Link to="/dashboard" className="editor-toolbar__back" aria-label="Back to projects">
        <ArrowLeft size={16} aria-hidden="true" />
      </Link>
      <h1 className="editor-toolbar__title" title={projectName}>{projectName || "Project"}</h1>

      <div className="editor-toolbar__group">
        <IconButton label="Undo (Ctrl+Z)" icon={Undo2} onClick={onUndo} disabled={!canUndo} />
        <IconButton label="Redo (Ctrl+Y)" icon={Redo2} onClick={onRedo} disabled={!canRedo} />
      </div>

      <div className="segmented" role="group" aria-label="View mode">
        <button type="button" className="segmented__item" aria-pressed={view === "2d"} onClick={() => onViewChange("2d")}>2D</button>
        <button type="button" className="segmented__item" aria-pressed={view === "3d"} onClick={() => onViewChange("3d")}>3D</button>
      </div>

      <div className="editor-toolbar__group" role="group" aria-label="Zoom">
        <IconButton label="Zoom out" icon={Minus} onClick={() => onZoom(1 / 1.4)} />
        <IconButton label="Zoom in" icon={Plus} onClick={() => onZoom(1.4)} />
        <IconButton label="Fit to site (reset view)" icon={Maximize} onClick={onFit} />
      </div>

      <div className="editor-toolbar__group" role="group" aria-label="Snapping">
        {/* Snap button hidden on request: dragging is smooth (snap is off by default) */}
        {view === "2d" && (
          <Button size="sm" aria-label="Angle snap 15°" aria-pressed={angleSnap} onClick={() => onAngleSnapChange(!angleSnap)} title="Rotate in 15° steps (or hold Shift while rotating)" data-testid="angle-snap-toggle">
            <RotateCw size={14} aria-hidden="true" /> 15°
          </Button>
        )}
      </div>

      <div className="editor-toolbar__spacer" />

      <SaveStatus state={saveState} savedAt={savedAt} dirty={dirty} />
      <Button variant="primary" onClick={onSave} loading={saveState === "saving"} data-testid="save-button" title="Save (Ctrl+S)">
        <Save size={16} aria-hidden="true" /> Save
      </Button>
      <AccountMenu compact />
    </div>
  );
}

function SaveStatus({ state, savedAt, dirty }) {
  const time = savedAt ? savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  let content = null;
  if (state === "saving") content = <><Loader2 size={14} className="spin" aria-hidden="true" /> Saving…</>;
  else if (state === "error") content = <span className="text-error"><CloudOff size={14} aria-hidden="true" /> Save failed</span>;
  else if (savedAt) content = <span className="text-ok"><Check size={14} aria-hidden="true" /> Saved {time}</span>;
  return (
    <span className="save-status" role="status" aria-live="polite" data-testid="save-status">
      {content}
    </span>
  );
}
