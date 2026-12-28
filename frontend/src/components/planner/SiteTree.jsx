import { useEffect, useMemo, useRef } from "react";
import { AlertTriangle, ArrowDownToLine, Building2, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, Layers, MapPin, ParkingSquare, XCircle } from "lucide-react";
import { statusOf } from "../../planner/validation";
import { BASEMENT, PARKING } from "../../planner/elements";
import { IconButton } from "../../ui";

const ELEMENT_ICONS = { [PARKING]: ParkingSquare, [BASEMENT]: ArrowDownToLine };

/**
 * The left panel: a collapsible tree  Site → Buildings (towers) / parking / basements → Floors.
 * Selecting a row selects the same object on the canvas (2D and 3D) and opens its properties on the right; selecting on
 * the canvas highlights the row. The expansion state belongs to the editor, so editing never collapses the tree.
 * Keyboard: ↑ ↓ move, → expands (or goes to the first child), ← collapses (or goes to the parent), Enter selects.
 */
export default function SiteTree({ site, buildings, elements, validation, selectedId, selectedFloor, expanded, onToggle, onExpandAll, onCollapseAll, onSelect }) {
  const listRef = useRef(null);

  // flat list of the visible rows
  const rows = useMemo(() => {
    const out = [{ key: "site", kind: "site", level: 1, label: "Site", detail: `${site.width} × ${site.length} m`, expandable: true, open: expanded.has("site") }];
    if (!expanded.has("site")) return out;
    for (const b of buildings) {
      const open = expanded.has(b.id);
      out.push({ key: b.id, kind: "building", id: b.id, level: 2, label: b.name, detail: `${b.floors} floors`, expandable: b.floors > 0, open, status: statusOf(validation[b.id]) });
      if (open) {
        for (let f = b.floors - 1; f >= 0; f--) {
          out.push({ key: `${b.id}#${f}`, kind: "floor", id: b.id, floor: f, level: 3, label: `Floor ${f + 1}`, detail: f === 0 ? "ground" : f === b.floors - 1 ? "top" : "" });
        }
      }
    }
    for (const e of elements) out.push({ key: e.id, kind: "element", id: e.id, level: 2, label: e.name, detail: e.type === PARKING ? "parking" : "basement", elementType: e.type, status: statusOf(validation[e.id]) });
    return out;
  }, [site.width, site.length, buildings, elements, validation, expanded]);

  const isSelected = (row) => {
    if (row.kind === "site") return selectedId === null || selectedId === undefined;
    if (row.kind === "floor") return selectedId === row.id && selectedFloor === row.floor;
    return selectedId === row.id && (row.kind !== "building" || selectedFloor === null || selectedFloor === undefined);
  };

  // keep the selected row in view when it changes on the canvas
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [selectedId, selectedFloor]);

  function select(row) {
    if (row.kind === "site") onSelect(null);
    else if (row.kind === "floor") onSelect(row.id, { floor: row.floor, fromTree: true });
    else onSelect(row.id, { fromTree: true });
  }

  function focusRow(delta, from) {
    const items = [...listRef.current.querySelectorAll('[role="treeitem"]')];
    const index = items.indexOf(from);
    items[Math.max(0, Math.min(items.length - 1, index + delta))]?.focus();
  }

  function onKeyDown(event, row, index) {
    const el = event.currentTarget;
    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case "ArrowDown": stop(); focusRow(1, el); break;
      case "ArrowUp": stop(); focusRow(-1, el); break;
      case "ArrowRight":
        stop();
        if (row.expandable && !row.open) onToggle(row.kind === "site" ? "site" : row.id);
        else focusRow(1, el);
        break;
      case "ArrowLeft":
        stop();
        if (row.expandable && row.open) onToggle(row.kind === "site" ? "site" : row.id);
        else if (row.kind === "floor") focusRow(-(rows.slice(0, index).reverse().findIndex((r) => r.kind === "building") + 1), el);
        else if (row.kind !== "site") listRef.current.querySelector('[data-row="site"]')?.focus();
        break;
      case "Enter":
      case " ":
        stop();
        select(row);
        break;
      default:
    }
  }

  return (
    <div className="tree">
      <div className="tree__head">
        <h2 className="panel-heading">Site</h2>
        <span className="tree__tools">
          <IconButton label="Expand all" icon={ChevronsDown} size="sm" tooltipSide="bottom" onClick={onExpandAll} data-testid="tree-expand-all" />
          <IconButton label="Collapse all" icon={ChevronsUp} size="sm" tooltipSide="bottom" onClick={onCollapseAll} data-testid="tree-collapse-all" />
        </span>
      </div>
      <ul className="tree__list" role="tree" aria-label="Site, buildings and floors" ref={listRef} data-testid="site-tree">
        {rows.map((row, index) => {
          const selected = isSelected(row);
          const Icon = row.kind === "site" ? MapPin : row.kind === "building" ? Building2 : row.kind === "floor" ? Layers : ELEMENT_ICONS[row.elementType];
          return (
            <li key={row.key} role="none">
              <div
                role="treeitem"
                tabIndex={selected || (index === 0 && !rows.some(isSelected)) ? 0 : -1}
                aria-label={row.label}
                aria-level={row.level}
                aria-selected={selected}
                aria-expanded={row.expandable ? row.open : undefined}
                data-row={row.kind === "site" ? "site" : row.key}
                data-kind={row.kind}
                data-testid={`tree-${row.kind}`}
                className={`tree__row ${selected ? "tree__row--on" : ""}`}
                style={{ paddingLeft: 6 + (row.level - 1) * 16 }}
                onClick={() => select(row)}
                onKeyDown={(e) => onKeyDown(e, row, index)}
              >
                {row.expandable ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="tree__chevron"
                    aria-label={`${row.open ? "Collapse" : "Expand"} ${row.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggle(row.kind === "site" ? "site" : row.id);
                    }}
                  >
                    {row.open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                  </button>
                ) : (
                  <span className="tree__chevron" aria-hidden="true" />
                )}
                <Icon size={14} aria-hidden="true" className="tree__icon" />
                <span className="tree__label">{row.label}</span>
                {row.detail && <span className="tree__detail">{row.detail}</span>}
                {/* only real problems get a marker, and it says so in words as well as colour */}
                {row.status === "warn" && <AlertTriangle size={14} className="text-warn" aria-label="Has a warning" />}
                {row.status === "error" && <XCircle size={14} className="text-error" aria-label="Has an error" />}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
