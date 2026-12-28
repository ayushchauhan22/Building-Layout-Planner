import { expect } from "@playwright/test";

// ports can be overridden so the tests never have to share a port with a locally running copy of the app
export const API = process.env.E2E_API || "http://localhost:8080/api";
export const ORIGIN = process.env.E2E_ORIGIN || "http://localhost:5173";
export const PASSWORD = "e2e-test-password-1";

let counter = 0;
export const uniqueEmail = (prefix = "user") => `${prefix}-${Date.now()}-${counter++}@example.com`;

/** Signs up through the real signup form and waits for the dashboard. */
export async function signupViaUi(page, { name = "E2E User", email = uniqueEmail(), password = PASSWORD } = {}) {
  await page.goto("/signup");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  return { email, password, name };
}

export async function loginViaUi(page, { email, password = PASSWORD }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

/** Calls the API with the browser context's cookies (as the logged-in user) incl. the CSRF token. */
export async function apiCall(page, method, path, data) {
  const me = await page.request.get(`${API}/auth/me`, { headers: { Origin: ORIGIN } });
  const csrf = (await me.json()).csrfToken;
  return page.request.fetch(`${API}${path}`, {
    method,
    headers: { Origin: ORIGIN, "X-CSRF-Token": csrf, "Content-Type": "application/json" },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
}

export async function createProject(page, name = "E2E Project", siteWidth = 120, siteLength = 90) {
  const response = await apiCall(page, "POST", "/projects", { name, siteWidth, siteLength });
  expect(response.status()).toBe(200);
  return (await response.json()).id;
}

/** The button in the status bar that counts the errors and warnings of the whole plan; it only exists while there are any. */
export const problems = (page) => page.getByTestId("status-problems");

/** Waits until leaving the page would (or would not) bring up the browser's own warning about unsaved changes. */
export async function expectUnsavedChanges(page, expected) {
  await expect.poll(() => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(expected);
}

export async function openPlanner(page, projectId) {
  await page.goto(`/project/${projectId}/site`);
  await expect(page.getByRole("button", { name: /^Save/ })).toBeVisible();
  await expect(page.getByTestId("site-tree")).toBeVisible();
}

/**
 * Adds a Tower with the icon button on the right (it uses the default 2 BHK) and waits for it to be selected.
 * For another apartment template the tower's template is changed afterwards, the way a user does it.
 */
export async function addBuilding(page, templateName = "2 BHK Apartment") {
  const before = await page.locator("g.building2d").count();
  await page.getByRole("button", { name: "Add Tower" }).click();
  await expect(page.locator("g.building2d")).toHaveCount(before + 1);
  if (templateName !== "2 BHK Apartment") {
    await page.getByRole("button", { name: "Change 2 BHK Apartment to another template" }).click();
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(templateName) }).click();
  }
}

export const building = (page, name) => page.locator("g.building2d", { hasText: name }).first();

/** Centre of a building on screen (from its label). */
export async function buildingCentre(page, name) {
  const label = building(page, name).locator("text", { hasText: name }).first();
  const box = await label.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function dragBuildingBy(page, name, dx, dy) {
  const c = await buildingCentre(page, name);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + dx / 2, c.y + dy / 2, { steps: 4 });
  await page.mouse.move(c.x + dx, c.y + dy, { steps: 4 });
  await page.mouse.up();
}

/** Drags the rotation handle so the building points at `angle` degrees (0 = handle straight up, clockwise). */
export async function rotateWithHandle(page, name, angle, { shift = false } = {}) {
  const c = await buildingCentre(page, name);
  const handle = page.getByTestId("rotate-handle");
  const hb = await handle.boundingBox();
  const hx = hb.x + hb.width / 2;
  const hy = hb.y + hb.height / 2;
  const radius = 200;
  const rad = (angle * Math.PI) / 180;
  const tx = c.x + Math.sin(rad) * radius;
  const ty = c.y - Math.cos(rad) * radius;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.move((hx + tx) / 2, (hy + ty) / 2, { steps: 3 });
  await page.mouse.move(tx, ty, { steps: 3 });
  const indicator = await page.getByTestId("angle-indicator").textContent().catch(() => null);
  if (shift) await page.keyboard.up("Shift");
  await page.mouse.up();
  return indicator;
}

export const rotationField = (page) => page.getByLabel("Rotation", { exact: true });

/** A canvas-drawn floor plan as a PNG file buffer (drawn in the page so no extra dependencies are needed). */
export async function makePlanPng(page, shape = "L") {
  const base64 = await page.evaluate((kind) => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 800, 600);
    g.strokeStyle = "#000";
    g.lineWidth = 8;
    g.lineJoin = "miter";
    g.beginPath();
    const outline =
      kind === "L"
        ? [[80, 80], [720, 80], [720, 300], [400, 300], [400, 520], [80, 520]]
        : [[80, 80], [720, 80], [720, 520], [80, 520]];
    outline.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.stroke();
    g.lineWidth = 4;
    g.beginPath(); // internal partition walls
    g.moveTo(80, 300); g.lineTo(400, 300);
    g.moveTo(240, 80); g.lineTo(240, 300);
    g.stroke();
    return canvas.toDataURL("image/png").split(",")[1];
  }, shape);
  return Buffer.from(base64, "base64");
}

// ---- round 2 helpers ------------------------------------------------------------------------------------------------

export const siteSvg = (page) => page.locator('svg[role="application"]');

/** Screen position of a site coordinate (metres) on the 2D plan. */
export async function siteToScreen(page, x, z) {
  const svg = siteSvg(page);
  const box = await svg.boundingBox();
  const vb = (await svg.getAttribute("viewBox")).split(" ").map(Number);
  const ppm = box.width / vb[2];
  return { x: box.x + (x - vb[0]) * ppm, y: box.y + (z - vb[1]) * ppm, ppm };
}

/** Centre of a building on the site in metres (derived from its label, which sits 0.5 m below the centre). */
export async function readCentre(page, name) {
  const c = await buildingCentre(page, name);
  const svg = siteSvg(page);
  const box = await svg.boundingBox();
  const vb = (await svg.getAttribute("viewBox")).split(" ").map(Number);
  const ppm = box.width / vb[2];
  return { x: Math.round(vb[0] + (c.x - box.x) / ppm), z: Math.round(vb[1] + (c.y - box.y) / ppm - 0.5) };
}

/** Moves a building so its centre is at (x, z) metres by dragging it (the only way now: no raw coordinates in the UI). */
export async function moveBuildingTo(page, name, x, z) {
  const now = await readCentre(page, name);
  const { ppm } = await siteToScreen(page, 0, 0);
  await dragBuildingBy(page, name, (x - now.x) * ppm, (z - now.z) * ppm);
}

/** Adds a template to the selected building's apartment mix through the chooser dialog. */
export async function addToMix(page, templateName) {
  await page.locator(".side-panel").getByRole("button", { name: "Add template" }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(templateName) }).click();
}

export const percent = (page, name) => page.getByLabel(`${name} percentage`);
export const mixTotal = (page) => page.getByTestId("mix-status");

// ---- round 3 helpers ------------------------------------------------------------------------------------------------

/** The L-shaped plan of makePlanPng with the room names written on it (for reading names from the picture). */
export async function makeLabelledPlanPng(page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 800, 600);
    g.strokeStyle = "#000";
    g.lineWidth = 8;
    g.beginPath();
    [[80, 80], [720, 80], [720, 300], [400, 300], [400, 520], [80, 520]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.stroke();
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(80, 300); g.lineTo(400, 300);
    g.moveTo(240, 80); g.lineTo(240, 300);
    g.stroke();
    g.fillStyle = "#000";
    g.font = "bold 28px Arial, sans-serif";
    g.textAlign = "center";
    g.fillText("BEDROOM", 160, 200);
    g.fillText("KITCHEN", 480, 200);
    g.fillText("LIVING", 240, 420);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return Buffer.from(base64, "base64");
}

/** Screen position of a point of the review canvas (image pixels): the view is linear, so this is exact. */
export async function imageToScreen(page, x, y) {
  const svg = page.locator("svg.fp-canvas");
  const box = await svg.boundingBox();
  const vb = (await svg.getAttribute("viewBox")).split(" ").map(Number);
  return { x: box.x + ((x - vb[0]) / vb[2]) * box.width, y: box.y + ((y - vb[1]) / vb[3]) * box.height };
}

/** Screen position of the roof of one part ("unit:0", "lift:0" ...) of a building in the 3D view. */
export async function part3d(page, part = "unit:0", buildingIndex = 0) {
  return page.evaluate(({ part, buildingIndex }) => {
    const s = window.__r3f;
    const groups = [];
    s.scene.traverse((o) => {
      if (o.userData && o.userData.buildingId !== undefined) groups.push(o);
    });
    const group = groups[buildingIndex];
    let best = null;
    group.traverse((o) => {
      if (!o.isMesh || o.userData.part !== part) return;
      o.geometry.computeBoundingBox();
      const c = o.geometry.boundingBox.getCenter(o.geometry.boundingBox.min.clone());
      c.y = o.geometry.boundingBox.max.y;
      const world = o.localToWorld(c);
      if (!best || world.y > best.y) best = world;
    });
    best.project(s.camera);
    const r = s.gl.domElement.getBoundingClientRect();
    return { x: r.left + ((best.x + 1) / 2) * r.width, y: r.top + ((1 - best.y) / 2) * r.height };
  }, { part, buildingIndex });
}
