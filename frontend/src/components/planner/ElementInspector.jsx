import { ArrowDownToLine, Layers, ParkingSquare, Ruler } from "lucide-react";
import NumberField from "./NumberField.jsx";
import { PlacementNotes, Section, StatusChip } from "./InspectorParts.jsx";
import { normalizeAngle } from "../../planner/geometry";
import { BASEMENT, MIN_ELEMENT_SIZE, basementDepth, parkingBays } from "../../planner/elements";

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/** Inspector for a parking area or a basement: a simple editable rectangle, never treated as an apartment tower. */
export default function ElementInspector({ element, messages, onChange }) {
  const basement = element.type === BASEMENT;
  const Icon = basement ? ArrowDownToLine : ParkingSquare;

  return (
    <div className="inspector">
      <div className="inspector__head">
        <span className="inspector__icon" aria-hidden="true">
          <Icon size={16} />
        </span>
        <input className="inspector__name" aria-label={basement ? "Basement name" : "Parking name"} value={element.name} maxLength={100} onChange={(e) => onChange({ name: e.target.value })} />
        <StatusChip messages={messages} />
      </div>
      <PlacementNotes messages={messages} />

      <Section icon={Ruler} title={basement ? "Footprint" : "Parking area"}>
        <div className="igrid">
          <NumberField label="Width" value={round(element.width)} min={MIN_ELEMENT_SIZE} max={500} step={0.5} suffix="m" onCommit={(v) => onChange({ width: v })} />
          <NumberField label="Length" value={round(element.length)} min={MIN_ELEMENT_SIZE} max={500} step={0.5} suffix="m" onCommit={(v) => onChange({ length: v })} />
          <NumberField label="Rotation" value={round(element.rotation)} min={0} max={360} step={1} suffix="°" onCommit={(v) => onChange({ rotation: normalizeAngle(v) })} />
          <div className="field">
            <span className="field__label">Area</span>
            <div className="inspector__value" data-testid="element-area">{round(element.width * element.length)} m²</div>
          </div>
        </div>
        {!basement && <p className="muted inspector__note" data-testid="parking-bays">About {parkingBays(element)} car bays. Drag the square corner handle on the plan to resize.</p>}
      </Section>

      {basement && (
        <Section icon={Layers} title="Levels">
          <div className="igrid">
            <NumberField label="Basement floors" value={element.levels} min={1} max={10} integer onCommit={(v) => onChange({ levels: v })} />
            <NumberField label="Floor height" value={element.levelHeight} min={2} max={8} step={0.1} suffix="m" onCommit={(v) => onChange({ levelHeight: v })} />
            <div className="field">
              <span className="field__label">Total depth</span>
              <div className="inspector__value" data-testid="basement-depth">{round(basementDepth(element))} m</div>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}
