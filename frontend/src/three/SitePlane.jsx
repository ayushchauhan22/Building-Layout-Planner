// Ground of the site: origin is the corner (0, 0), same as the 2D view
export default function SitePlane({ site }) {
  const size = Math.max(site.width, site.length);
  return (
    <group position={[site.width / 2, 0, site.length / 2]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[site.width, site.length]} />
        {/* unlit so the ground stays a clean light colour whatever the lights do */}
        <meshBasicMaterial color="#eef2f8" />
      </mesh>
      <gridHelper args={[size, size / 5, "#2563eb", "#c9d6ea"]} position={[0, 0.02, 0]} />
    </group>
  );
}
