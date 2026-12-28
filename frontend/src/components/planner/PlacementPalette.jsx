import { ArrowDownToLine, Building2, ParkingSquare } from "lucide-react";
import { endDrag, startDrag } from "../../planner/dragStore";
import { Tooltip } from "../../ui";

const PALETTE = [
  { kind: "tower", label: "Tower", icon: Building2, hint: "Apartment tower with the default 2 BHK template" },
  { kind: "parking", label: "Parking", icon: ParkingSquare, hint: "Resizable parking area" },
  { kind: "basement", label: "Basement", icon: ArrowDownToLine, hint: "Basement levels under the site" },
];

/**
 * Tower / Parking / Basement as three icon buttons at the top of the right panel. Each one is a drag source (drop it on
 * the site) and a click target (the accessible way to add it: it lands on a free spot). The label is a tooltip and the
 * accessible name; there are no big buttons.
 */
export default function PlacementPalette({ onAdd }) {
  return (
    <div className="place-bar" role="group" aria-label="Add to the site">
      <span className="place-bar__label">Add</span>
      {PALETTE.map(({ kind, label, icon: Icon, hint }) => (
        <Tooltip key={kind} label={`${label}: ${hint}. Drag onto the site or click.`} side="bottom">
          <button
            type="button"
            className="place-bar__btn palette__item"
            draggable
            aria-label={`Add ${label}`}
            data-kind={kind}
            onDragStart={(e) => startDrag(e, { kind })}
            onDragEnd={endDrag}
            onClick={() => onAdd(kind)}
          >
            <Icon size={20} aria-hidden="true" />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
