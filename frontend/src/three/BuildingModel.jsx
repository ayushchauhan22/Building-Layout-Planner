import { useEffect, useMemo } from "react";
import { BoxGeometry, EdgesGeometry, Matrix4, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Edges, Html } from "@react-three/drei";
import { buildLayout } from "../planner/layout";
import { extrudeOutline, flatOutline, wallLines } from "./footprint";
import { bbox } from "../planner/geometry";
import { isLabelled, roomColor, roomTypeLabel } from "../planner/rooms";

const GLOW = { error: "#dc2626", warn: "#d97706" };
const SELECT = "#2563eb";

// 3D rules (documented in the README):
//  * the outer body is the extrusion of the SAME polygon the 2D plan draws (no rectangle when geometry exists)
//  * every storey has a thin slab band so floors are easy to count
//  * internal walls: a line on top of every storey + a low raised wall on the roof (not full height on every floor:
//    a floor-plan line is not assumed to be a full-height wall)
//  * the shared corridor is a floor slab on every storey; the lift and stair core rise above the roof
const SLAB = 0.14; // thickness of the storey separator, metres
const ROOF_WALL_HEIGHT = 0.45;
const ROOF_WALL_THICKNESS = 0.11;

// A box with dark outline, positioned from a 2D rectangle (x, z = top-left corner) and a height range.
// `part` makes it a pick target that knows what it is ("lift:0", "corridor:1" ...).
function Block({ rect, y, height, color, emissive, intensity = 0.35, part }) {
  return (
    <mesh position={[rect.x + rect.w / 2, y + height / 2, rect.z + rect.l / 2]} userData={{ part }}>
      <boxGeometry args={[rect.w, height, rect.l]} />
      <meshStandardMaterial color={color} emissive={emissive || "#000000"} emissiveIntensity={emissive ? intensity : 0} />
      <Edges color="#3b4a6b" raycast={() => null} />
    </mesh>
  );
}

// All the raised roof walls of one apartment as ONE geometry (one draw call)
function roofWalls(walls) {
  const parts = walls.map(([x1, z1, x2, z2]) => {
    const length = Math.hypot(x2 - x1, z2 - z1);
    const box = new BoxGeometry(length + ROOF_WALL_THICKNESS, ROOF_WALL_HEIGHT, ROOF_WALL_THICKNESS);
    const matrix = new Matrix4().compose(
      new Vector3((x1 + x2) / 2, ROOF_WALL_HEIGHT / 2, (z1 + z2) / 2),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.atan2(z2 - z1, x2 - x1)),
      new Vector3(1, 1, 1)
    );
    box.applyMatrix4(matrix);
    return box;
  });
  return parts.length ? mergeGeometries(parts) : null;
}

// slightly larger than the body so the band shows around it
function slabOutline(polygon) {
  const box = bbox(polygon);
  const cx = box.x1 + box.w / 2;
  const cz = box.y1 + box.l / 2;
  const sx = (box.w + 0.2) / box.w;
  const sz = (box.l + 0.2) / box.l;
  return polygon.map(([x, z]) => [cx + (x - cx) * sx, cz + (z - cz) * sz]);
}

// one room tinted on the roof of an apartment
function RoomTint({ room, y }) {
  const geometry = useMemo(() => flatOutline(room.polygon), [room.polygon]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={[0, y, 0]} raycast={() => null}>
      <meshBasicMaterial color={roomColor(room.type)} transparent opacity={0.85} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

// One apartment: the SAME polygon the 2D plan draws, extruded one storey; geometries are shared by every floor
function Unit({ unit, index, floors, floorHeight, glow, highlight, selectedFloor }) {
  const body = useMemo(() => extrudeOutline(unit.polygon, floorHeight - SLAB), [unit, floorHeight]);
  const slab = useMemo(() => extrudeOutline(slabOutline(unit.polygon), SLAB), [unit]);
  const edges = useMemo(() => new EdgesGeometry(body), [body]);
  const walls = useMemo(() => (unit.walls.length ? wallLines(unit.walls, floorHeight - SLAB + 0.015) : null), [unit, floorHeight]);
  const roof = useMemo(() => roofWalls(unit.walls), [unit]);
  useEffect(() => () => {
    body.dispose();
    slab.dispose();
    edges.dispose();
    walls?.dispose();
    roof?.dispose();
  }, [body, slab, edges, walls, roof]);

  const part = `unit:${index}`;

  // a clear marker for the selected apartment: a blue plate on the roof + its outline (the roof is what you see from above)
  const marker = useMemo(() => (highlight ? flatOutline(unit.polygon) : null), [highlight, unit]);
  const markerEdges = useMemo(() => (marker ? new EdgesGeometry(marker) : null), [marker]);
  useEffect(() => () => {
    marker?.dispose();
    markerEdges?.dispose();
  }, [marker, markerEdges]);

  if (unit.invalid) {
    // broken geometry is never turned into a convincing building: a translucent red box says "fix the footprint"
    return (
      <mesh position={[unit.x + unit.w / 2, (floors * floorHeight) / 2, unit.z + unit.l / 2]} userData={{ part }}>
        <boxGeometry args={[unit.w, floors * floorHeight, unit.l]} />
        <meshStandardMaterial color="#dc2626" transparent opacity={0.25} />
        <Edges color="#dc2626" raycast={() => null} />
      </mesh>
    );
  }

  const items = [];
  for (let floor = 0; floor < floors; floor++) {
    // Ground floor is lighter, like the shops/lobby level in typical towers
    const color = floor === 0 ? "#e3efe9" : unit.template.color || "#8fa8e8";
    const marked = highlight || floor === selectedFloor;
    const emissive = marked ? SELECT : glow;
    items.push(
      <group key={floor} position={[0, floor * floorHeight, 0]}>
        <mesh geometry={slab} position={[0, 0, 0]} userData={{ part }}>
          <meshStandardMaterial color="#e2e8f0" />
        </mesh>
        <mesh geometry={body} position={[0, SLAB, 0]} userData={{ part }}>
          <meshStandardMaterial color={color} emissive={emissive || "#000000"} emissiveIntensity={marked ? 0.4 : emissive ? 0.3 : 0} />
        </mesh>
        <lineSegments geometry={edges} position={[0, SLAB, 0]} raycast={() => null}>
          <lineBasicMaterial color="#3b4a6b" />
        </lineSegments>
        {walls && (
          <lineSegments geometry={walls} position={[0, SLAB, 0]} raycast={() => null}>
            <lineBasicMaterial color="#1e293b" />
          </lineSegments>
        )}
      </group>
    );
  }
  return (
    <>
      {items}
      {/* roof cap + the internal walls standing on it, so the apartment layout reads from above */}
      <mesh geometry={slab} position={[0, floors * floorHeight, 0]} userData={{ part }}>
        <meshStandardMaterial color="#cbd5e1" />
      </mesh>
      {roof && (
        <mesh geometry={roof} position={[0, floors * floorHeight + SLAB, 0]} raycast={() => null}>
          <meshStandardMaterial color="#64748b" />
        </mesh>
      )}
      {/* rooms tinted on the roof, so the colours of the confirmed plan are visible from above */}
      {unit.rooms.filter((r) => isLabelled(r)).map((r, i) => <RoomTint key={r.id || i} room={r} y={floors * floorHeight + SLAB + 0.02} />)}
      {marker && (
        <>
          <mesh geometry={marker} position={[0, floors * floorHeight + SLAB + 0.08, 0]} raycast={() => null}>
            <meshBasicMaterial color={SELECT} transparent opacity={0.45} polygonOffset polygonOffsetFactor={-2} depthWrite={false} />
          </mesh>
          <lineSegments geometry={markerEdges} position={[0, floors * floorHeight + SLAB + 0.1, 0]} raycast={() => null}>
            <lineBasicMaterial color="#1d4ed8" />
          </lineSegments>
        </>
      )}
    </>
  );
}

/**
 * One building: apartments on both sides of a shared corridor, the lift / stair core in the middle of it.
 * Every part is a pick target (`userData.part`), and the building has a clear selection outline.
 * `onItemDown(event, building)` starts a drag (the scene owns dragging, so orbiting never fights it).
 */
export default function BuildingModel({ building, templateById, status, isSelected, selectedFloor, selectedPart, onItemDown, onHover }) {
  const layout = useMemo(() => buildLayout(building, templateById), [building, templateById]);
  const glow = GLOW[status] || null;
  const fh = building.floorHeight;
  const totalHeight = building.floors * fh;
  const part = isSelected ? selectedPart : null;
  const isPart = (kind, index = 0) => Boolean(part && part.kind === kind && (part.index ?? 0) === index);
  const outline = useMemo(() => new EdgesGeometry(new BoxGeometry(layout.w + 0.4, totalHeight + 0.4, layout.l + 0.4)), [layout.w, layout.l, totalHeight]);
  const floorOutline = useMemo(() => new EdgesGeometry(new BoxGeometry(layout.w + 0.6, fh, layout.l + 0.6)), [layout.w, layout.l, fh]);
  useEffect(() => () => {
    outline.dispose();
    floorOutline.dispose();
  }, [outline, floorOutline]);

  return (
    // 3D rotation about Y runs opposite to the clockwise rotation used in the 2D view
    <group
      position={[building.x, building.y, building.z]}
      rotation={[0, (-building.rotation * Math.PI) / 180, 0]}
      userData={{ buildingId: building.id }}
      onPointerDown={(e) => onItemDown(e, building)}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover?.(building.id);
      }}
      onPointerOut={() => onHover?.(null)}
    >
      {layout.units.map((unit, i) => (
        <Unit key={i} unit={unit} index={i} floors={building.floors} floorHeight={fh} glow={glow} highlight={isPart("unit", i)} selectedFloor={isSelected ? selectedFloor : null} />
      ))}
      {layout.corridors.map((c, i) =>
        Array.from({ length: building.floors }, (_, floor) => (
          <Block key={`c${i}-${floor}`} rect={c} y={floor * fh} height={0.3} color="#cdd6e4" emissive={isPart("corridor", i) ? SELECT : null} part={`corridor:${i}`} />
        ))
      )}
      {layout.lobby &&
        Array.from({ length: building.floors }, (_, floor) => (
          <Block key={`l${floor}`} rect={layout.lobby} y={floor * fh} height={0.3} color="#bcc8da" emissive={isPart("lobby") ? SELECT : null} part="lobby:0" />
        ))}
      {layout.service && <Block rect={layout.service} y={0} height={totalHeight} color="#a9b4c4" emissive={isPart("service") ? SELECT : glow} part="service:0" />}
      {/* lift and stair core rise above the roof; the lift is the taller, darker shaft */}
      <Block rect={layout.lift} y={0} height={totalHeight + 3} color="#8398b4" emissive={isPart("lift") ? SELECT : glow} part="lift:0" />
      <Block rect={layout.stairs} y={0} height={totalHeight + 2.2} color="#b9c4d4" emissive={isPart("stairs") ? SELECT : glow} part="stairs:0" />

      {isSelected && (
        <>
          <lineSegments geometry={outline} position={[0, totalHeight / 2, 0]} raycast={() => null} name="selection-outline">
            <lineBasicMaterial color={SELECT} />
          </lineSegments>
          {selectedFloor !== null && selectedFloor !== undefined && selectedFloor < building.floors && (
            <>
              <lineSegments geometry={floorOutline} position={[0, selectedFloor * fh + fh / 2, 0]} raycast={() => null}>
                <lineBasicMaterial color="#f59e0b" />
              </lineSegments>
              <Html position={[layout.w / 2 + 0.5, selectedFloor * fh + fh / 2, 0]} center={false} zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
                <span className="room-tag floor-tag" data-testid="floor-tag-3d">Floor {selectedFloor + 1}</span>
              </Html>
            </>
          )}
          {/* room names only for the SELECTED apartment: a whole tower of labels is unreadable */}
          {layout.units.flatMap((u, ui) => (isPart("unit", ui) ? u.rooms.filter((r) => isLabelled(r)).map((r) => ({ ...r, key: `${ui}-${r.id}` })) : [])).map((r) => {
            const b = bbox(r.polygon);
            return (
              <Html key={r.key} position={[b.x1 + b.w / 2, totalHeight + 0.5, b.y1 + b.l / 2]} center distanceFactor={Math.max(layout.w, layout.l) * 0.9} zIndexRange={[4, 0]} style={{ pointerEvents: "none" }}>
                <span className="room-tag" data-testid="room-tag-3d">{r.name?.trim() || roomTypeLabel(r.type)}</span>
              </Html>
            );
          })}
        </>
      )}
    </group>
  );
}
