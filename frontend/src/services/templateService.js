import api, { API_URL } from "./api";

/** Page of templates, searched / filtered / sorted on the server. */
export async function searchTemplates({ page = 0, size = 24, q = "", category = "All", sort = "name", archived = false } = {}, signal) {
  const response = await api.get("/templates", { params: { page, size, q, category, sort, archived }, signal });
  return response.data; // { content, page, size, totalElements, totalPages }
}

/** The built-in 2 / 3 / 4 BHK templates (the Tower in the planner palette uses the 2 BHK). */
export async function getDefaultTemplates() {
  return (await api.get("/templates/defaults")).data;
}

export async function getCategories() {
  return (await api.get("/templates/categories")).data;
}

export async function getTemplatesByIds(ids) {
  if (!ids.length) return [];
  return (await api.get("/templates/by-ids", { params: { ids: ids.join(",") } })).data;
}

export async function getTemplate(id) {
  return (await api.get(`/templates/${id}`)).data;
}

export async function createTemplate(template) {
  return (await api.post("/templates", template)).data;
}

export async function updateTemplate(id, template) {
  return (await api.put(`/templates/${id}`, template)).data;
}

export async function deleteTemplate(id) {
  await api.delete(`/templates/${id}`);
}

/** Hides a template from the library and the pickers; buildings that already use it keep working. */
export async function archiveTemplate(id) {
  return (await api.post(`/templates/${id}/archive`)).data;
}

export async function restoreTemplate(id) {
  return (await api.post(`/templates/${id}/restore`)).data;
}

/** Which buildings / projects use the template: { count, projects: [{ projectId, projectName, buildings }] } */
export async function getTemplateUsage(id) {
  return (await api.get(`/templates/${id}/usage`)).data;
}

/** Uploads the original floor-plan image to file storage; resolves to { key, contentType, size }. */
export async function uploadFloorPlan(file, onProgress) {
  const form = new FormData();
  form.append("file", file);
  const response = await api.post("/files/floor-plans", form, {
    onUploadProgress: (event) => event.total && onProgress?.(Math.round((event.loaded / event.total) * 100)),
  });
  return response.data;
}

/** Image address for a template: an uploaded file (by key) or a static path shipped with the frontend. */
export function templateImageUrl(template) {
  if (template?.imageKey) return `${API_URL}/files/${template.imageKey}`;
  return template?.floorPlanImage || null;
}
