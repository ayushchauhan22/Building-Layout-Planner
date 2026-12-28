import * as THREE from "three";

// Shared by the building scene and the floor-plan preview, so 2D and 3D always show the same footprint.
// 2D points are [x, z] in metres on the ground; the extrusion goes up (+y).

export function outlineShape(outline) {
  const shape = new THREE.Shape();
  // shape y is negated: rotating the extrusion by -90 degrees about X then lands shape-y on ground z
  outline.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  return shape;
}

/** A prism of `height` metres standing on the outline (ground at y = 0). */
export function extrudeOutline(outline, height) {
  const geometry = new THREE.ExtrudeGeometry(outlineShape(outline), { depth: height, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** Internal walls as line segments floating at height `y` (cheap: one draw call for any number of walls). */
export function wallLines(walls, y) {
  const positions = new Float32Array(walls.length * 6);
  walls.forEach(([x1, z1, x2, z2], i) => positions.set([x1, y, z1, x2, y, z2], i * 6));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return geometry;
}

/** A flat shape lying on the ground plane (y = 0) from a 2D outline: used to tint rooms on a roof. */
export function flatOutline(outline) {
  const geometry = new THREE.ShapeGeometry(outlineShape(outline));
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
