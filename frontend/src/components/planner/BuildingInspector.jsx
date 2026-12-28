import { useMemo } from "react";
import { Building2, ChevronDown, ChevronUp, Layers, Percent, Ruler, X } from "lucide-react";
import MixEditor, { MixInfo } from "./MixEditor.jsx";
import NumberField from "./NumberField.jsx";
import { PlacementNotes, Section, StatusChip } from "./InspectorParts.jsx";
import { buildLayout, footprintArea } from "../../planner/layout";
import { footprint } from "../../planner/validation";
import { normalizeAngle } from "../../planner/geometry";
import { Button, IconButton } from "../../ui";

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

// what a selected part of the building is, in words
function describePart(part, layout, building) {
  const n = layout.units.length;
  switch (part.kind) {
    case "unit": {
      const u = layout.units[part.index];
      if (!u) return null;
      return {
        title: `Apartment ${part.index + 1} of ${n}`,
        lines: [
          `${u.template.name} (${u.template.type}), ${round(u.w)} × ${round(u.l)} m`,
          `${u.row === 0 ? "First" : "Second"} row, ${u.side === "left" ? "left" : "right"} of the lift core`,
          u.rooms.length ? `${u.rooms.length} rooms from the confirmed plan` : "No room plan: drawn from the template outline",
          `Repeated on all ${building.floors} floors`,
        ],
      };
    }
    case "lift":
      return { title: "Lift", lines: [`Serves floors 1 to ${building.floors}`, "In the central core, next to the stairs; reaches the shared corridor at the lobby", `Rises ${round(3)} m above the roof`] };
    case "stairs":
      return { title: "Stairs", lines: [`Serves floors 1 to ${building.floors}`, "In the central core, next to the lift"] };
    case "corridor": {
      const c = layout.corridors[part.index];
      return { title: "Shared corridor", lines: [c ? `${round(c.w)} m long, ${round(c.l)} m wide` : "", "Apartments open onto it from both sides; it reaches the lift lobby in the middle"].filter(Boolean) };
    }
    case "lobby":
      return { title: "Lift lobby", lines: ["Where the corridor meets the lift and stairs"] };
    case "service":
      return { title: "Service area", lines: ["Risers and shafts behind the lift core"] };
    default:
      return null;
  }
}

/**
 * Properties of the selected building: small cards (Floors / Footprint / Apartment mix). A selected apartment, lift or
 * corridor and a selected floor each get a short card of their own. No permanent "valid" banner (a status chip appears
 * next to the name only when there is something to report), no raw X / Y / Z, no Advanced section.
 */
export default function BuildingInspector({
  building, templateById, messages, selectedFloor, selectedPart, onSelectFloor, onClearPart, onChange, onPreviewTemplate,
  onRequestAddTemplate, onRequestReplaceTemplate, onUpdateSnapshot,
}) {
  const layout = useMemo(() => buildLayout(building, templateById), [building, templateById]);
  const world = useMemo(() => footprint(building, templateById), [building, templateById]);
  const part = selectedPart ? describePart(selectedPart, layout, building) : null;
  const floor = selectedFloor !== null && selectedFloor !== undefined && selectedFloor < building.floors ? selectedFloor : null;

  return (
    <div className="inspector">
      <div className="inspector__head">
        <span className="inspector__icon" aria-hidden="true">
          <Building2 size={16} />
        </span>
        <input
          className="inspector__name"
          aria-label="Building name"
          value={building.name}
          maxLength={100}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <StatusChip messages={messages} />
      </div>

      <PlacementNotes messages={messages} skip={["MIX"]} />

      {part && (
        <section className="isection isection--part" aria-label="Selected part" data-testid="part-card">
          <header className="isection__head">
            <Layers size={15} aria-hidden="true" />
            <h3>{part.title}</h3>
            <IconButton label="Back to the whole building" icon={X} size="sm" onClick={onClearPart} />
          </header>
          <ul className="part-lines">
            {part.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>
      )}

      <Section icon={Layers} title="Floors">
        <div className="igrid">
          <NumberField label="Apartments per floor" value={building.unitsPerFloor} min={1} max={30} integer onCommit={(v) => onChange({ unitsPerFloor: v })} />
          <NumberField label="Floors" value={building.floors} min={1} max={100} integer onCommit={(v) => onChange({ floors: v })} />
          <NumberField label="Floor height" value={building.floorHeight} min={1} max={20} step={0.1} suffix="m" onCommit={(v) => onChange({ floorHeight: v })} />
          <div className="field">
            <span className="field__label">Total height</span>
            <div className="inspector__value" data-testid="total-height">{round(building.floors * building.floorHeight)} m</div>
          </div>
        </div>
        <div className="floor-picker" data-testid="floor-picker">
          {floor === null ? (
            <Button size="sm" onClick={() => onSelectFloor(0)} data-testid="select-floor">Select a floor</Button>
          ) : (
            <>
              <IconButton label="Floor below" icon={ChevronDown} size="sm" onClick={() => onSelectFloor(Math.max(0, floor - 1))} disabled={floor === 0} />
              <span className="floor-picker__label" data-testid="selected-floor">
                Floor {floor + 1} of {building.floors}
                <span className="muted"> · {round(floor * building.floorHeight)}–{round((floor + 1) * building.floorHeight)} m</span>
              </span>
              <IconButton label="Floor above" icon={ChevronUp} size="sm" onClick={() => onSelectFloor(Math.min(building.floors - 1, floor + 1))} disabled={floor >= building.floors - 1} />
              <IconButton label="Clear floor selection" icon={X} size="sm" onClick={() => onSelectFloor(null)} />
            </>
          )}
        </div>
      </Section>

      <Section icon={Ruler} title="Footprint">
        <div className="igrid">
          <div className="field">
            <span className="field__label">Size</span>
            <div className="inspector__value" data-testid="footprint-size">{round(layout.w)} × {round(layout.l)} m</div>
          </div>
          <div className="field">
            <span className="field__label">Built area</span>
            <div className="inspector__value" data-testid="footprint-area">{round(footprintArea(layout))} m²</div>
          </div>
          <NumberField label="Rotation" value={round(building.rotation)} min={0} max={360} step={1} suffix="°" onCommit={(v) => onChange({ rotation: normalizeAngle(v) })} />
        </div>
        {building.rotation % 90 !== 0 && <p className="muted inspector__note">Rotated, it spans {round(world.w)} × {round(world.l)} m.</p>}
        <p className="muted inspector__note" data-testid="circulation-note">
          {layout.circulation.sharedCorridor
            ? `${layout.circulation.apartments} apartments on both sides of one shared corridor, lift and stairs in the middle.`
            : "One apartment per floor: the lift and stairs stand beside it, no corridor needed."}
        </p>
      </Section>

      <Section icon={Percent} title="Apartment template" aside={<MixInfo />}>
        <MixEditor
          building={building}
          templateById={templateById}
          onChange={(distribution) => onChange({ distribution })}
          onPreview={onPreviewTemplate}
          onRequestAdd={onRequestAddTemplate}
          onRequestReplace={onRequestReplaceTemplate}
          onUpdateSnapshot={onUpdateSnapshot}
        />
      </Section>
    </div>
  );
}
