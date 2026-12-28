import { useEffect, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { EdgesGeometry } from "three";
import { extrudeOutline, flatOutline, wallLines } from "./footprint";
import { bbox } from "../planner/geometry";
import { isLabelled, roomColor, roomTypeLabel } from "../planner/rooms";

// one room tinted on the roof of the preview
function RoomTint({ room, y }) {
  const geometry = useMemo(() => flatOutline(room.polygon), [room.polygon]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={[0, y, 0]}>
      <meshBasicMaterial color={roomColor(room.type)} transparent opacity={0.85} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  );
}

/**
 * Small orbitable 3D view of one apartment extruded from its confirmed outline (floor-plan confirm step).
 * Rooms are tinted on the roof and carry their names, so the 3D view agrees with the 2D plan.
 * Left drag = orbit, right drag = pan, wheel = zoom.
 */
export default function UnitPreview3D({ outline, walls = [], rooms = [], height = 3, color = "#8fa8e8" }) {
  const box = useMemo(() => bbox(outline), [outline]);
  const body = useMemo(() => extrudeOutline(outline, height), [outline, height]);
  const edges = useMemo(() => new EdgesGeometry(body), [body]);
  const wallGeometry = useMemo(() => wallLines(walls, height + 0.04), [walls, height]);
  const centre = [box.x1 + box.w / 2, 0, box.y1 + box.l / 2];
  const reach = Math.max(box.w, box.l, height);
  const labelled = rooms.filter((r) => r.polygon && r.polygon.length >= 3 && isLabelled(r));

  return (
    <Canvas camera={{ position: [centre[0] + reach, reach * 0.9, centre[2] + reach * 1.1], fov: 45 }} data-testid="unit-preview-3d">
      <ambientLight intensity={0.8} />
      <directionalLight position={[centre[0] + 20, 40, centre[2] + 15]} intensity={0.9} />
      <mesh geometry={body}>
        <meshStandardMaterial color={color} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#334155" />
      </lineSegments>
      {labelled.map((r, i) => <RoomTint key={r.id || i} room={r} y={height + 0.02} />)}
      <lineSegments geometry={wallGeometry}>
        <lineBasicMaterial color="#1e293b" />
      </lineSegments>
      {labelled.map((r, i) => {
        const b = bbox(r.polygon);
        return (
          <Html key={`l${r.id || i}`} position={[b.x1 + b.w / 2, height + 0.1, b.y1 + b.l / 2]} center distanceFactor={reach * 0.9} zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
            <span className="room-tag" data-testid="room-tag-3d">{r.name?.trim() || roomTypeLabel(r.type)}</span>
          </Html>
        );
      })}
      <gridHelper args={[Math.ceil(reach * 2), Math.ceil(reach * 2), "#94a3b8", "#e2e8f0"]} position={[centre[0], -0.01, centre[2]]} />
      <OrbitControls makeDefault target={[centre[0], height / 2, centre[2]]} />
    </Canvas>
  );
}
