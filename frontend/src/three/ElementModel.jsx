import { useMemo } from "react";
import { BufferGeometry, BufferAttribute, BoxGeometry, EdgesGeometry } from "three";
import { Edges } from "@react-three/drei";
import { BASEMENT, basementDepth } from "../planner/elements";

const GLOW = { error: "#dc2626", warn: "#d97706" };
const STALL = 2.5;

// white bay lines of a parking slab: one draw call
function stallLines(width, length) {
  const bays = Math.floor(width / STALL);
  const positions = [];
  for (let i = 1; i < bays; i++) {
    const x = -width / 2 + i * STALL;
    positions.push(x, 0.27, -length / 2, x, 0.27, length / 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  return geometry;
}

/**
 * Parking: a low grey slab with bay lines. Basement: a translucent block UNDER the ground (distinct "underground"
 * look) with its footprint tinted on the surface. Simple on purpose: no underground engineering.
 */
export default function ElementModel({ element, status, isSelected, onItemDown, onHover }) {
  const glow = GLOW[status] || null;
  const lines = useMemo(() => (element.type === BASEMENT ? null : stallLines(element.width, element.length)), [element.type, element.width, element.length]);
  const depth = basementDepth(element);
  const isBasement = element.type === BASEMENT;
  const outlineHeight = isBasement ? depth : 0.6;
  const outline = useMemo(
    () => new EdgesGeometry(new BoxGeometry(element.width + 0.4, outlineHeight + 0.2, element.length + 0.4)),
    [element.width, element.length, outlineHeight]
  );

  return (
    <group
      position={[element.x, 0, element.z]}
      rotation={[0, (-element.rotation * Math.PI) / 180, 0]}
      onPointerDown={(e) => onItemDown(e, element)}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover?.(element.id);
      }}
      onPointerOut={() => onHover?.(null)}
    >
      {isSelected && (
        <lineSegments geometry={outline} position={[0, isBasement ? -depth / 2 : 0.2, 0]} raycast={() => null} name="selection-outline">
          <lineBasicMaterial color="#2563eb" />
        </lineSegments>
      )}
      {element.type === BASEMENT ? (
        <>
          <mesh position={[0, -depth / 2, 0]} raycast={() => null}>
            <boxGeometry args={[element.width, depth, element.length]} />
            <meshStandardMaterial color={glow || "#a8a29e"} transparent opacity={0.35} />
            <Edges color="#78716c" raycast={() => null} />
          </mesh>
          {/* footprint on the surface so it is visible from above */}
          <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[element.width, element.length]} />
            <meshBasicMaterial color={glow || "#78716c"} transparent opacity={0.22} />
          </mesh>
        </>
      ) : (
        <>
          <mesh position={[0, 0.125, 0]}>
            <boxGeometry args={[element.width, 0.25, element.length]} />
            <meshStandardMaterial color={glow || "#cbd5e1"} emissive={glow || "#000000"} emissiveIntensity={glow ? 0.25 : 0} />
            <Edges color="#64748b" raycast={() => null} />
          </mesh>
          <lineSegments geometry={lines}>
            <lineBasicMaterial color="#ffffff" />
          </lineSegments>
        </>
      )}
    </group>
  );
}
