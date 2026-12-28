import api from "./api";

export async function getProjects() {
  const response = await api.get("/projects");
  return response.data;
}

// Converts the server's building into the shape the planner works with
function toPlannerBuilding(b) {
  return {
    id: b.id,
    name: b.name,
    x: b.positionX,
    y: b.positionY,
    z: b.positionZ,
    rotation: b.rotation,
    floors: b.numberOfFloors,
    floorHeight: b.floorHeight,
    unitsPerFloor: b.unitsPerFloor,
    // snapshot = the template as it was when this building was placed (see planner/layout.js)
    distribution: b.distribution.map((d) => ({ templateId: d.templateId, percentage: d.percentage, snapshot: d.snapshot || null })),
  };
}

// site elements get an "el-" id so they can never collide with a building id
function toPlannerElement(e) {
  return {
    id: `el-${e.id}`, type: e.type, name: e.name, x: e.positionX, z: e.positionZ, rotation: e.rotation,
    width: e.width, length: e.length,
    ...(e.type === "BASEMENT" ? { levels: e.levels ?? 1, levelHeight: e.levelHeight ?? 3.2 } : {}),
  };
}

function toPlannerProject(data) {
  return {
    name: data.name,
    updatedAt: data.updatedAt,
    site: { width: data.siteWidth, length: data.siteLength },
    buildings: data.buildings.map(toPlannerBuilding),
    elements: (data.elements || []).map(toPlannerElement),
  };
}

export async function getProject(projectId) {
  const response = await api.get(`/projects/${projectId}`);
  return toPlannerProject(response.data);
}

export async function createProject(name, siteWidth, siteLength) {
  const response = await api.post("/projects", { name, siteWidth, siteLength });
  return response.data;
}

export async function saveLayout(projectId, site, buildings, elements = []) {
  const response = await api.put(`/projects/${projectId}/layout`, {
    siteWidth: site.width,
    siteLength: site.length,
    buildings: buildings.map((b) => ({
      name: b.name,
      templateId: b.distribution[0].templateId,
      positionX: b.x,
      positionY: b.y,
      positionZ: b.z,
      rotation: b.rotation,
      numberOfFloors: b.floors,
      floorHeight: b.floorHeight,
      unitsPerFloor: b.unitsPerFloor,
      distribution: b.distribution,
    })),
    elements: elements.map((e) => ({
      type: e.type, name: e.name, positionX: e.x, positionZ: e.z, rotation: e.rotation,
      width: e.width, length: e.length,
      levels: e.type === "BASEMENT" ? e.levels : null, levelHeight: e.type === "BASEMENT" ? e.levelHeight : null,
    })),
  });
  return toPlannerProject(response.data);
}

export async function deleteProject(projectId) {
  await api.delete(`/projects/${projectId}`);
}
