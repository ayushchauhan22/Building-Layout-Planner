import { expect, test } from "@playwright/test";
import {
  addBuilding, apiCall, buildingCentre, createProject, dragBuildingBy, imageToScreen, makeLabelledPlanPng, makePlanPng, openPlanner, part3d, readCentre,
  rotationField, signupViaUi, siteSvg,
} from "./helpers";
import { dialog, fillDetails, openWizard, reachReview, uploadAndContinue, wizardBack, wizardNext, workspace } from "./wizard-helpers";

const templateBody = (name) => ({
  name, type: "2 BHK", bedrooms: 2, bathrooms: 2, width: 9, length: 9, floorHeight: 3, color: "#8fa8e8", maxFloors: 20,
});

async function newPlanner(page, name = "Round 3", width = 120, length = 90) {
  await signupViaUi(page);
  const id = await createProject(page, name, width, length);
  await openPlanner(page, id);
  return id;
}

const zoomOf = async (page) => Number(await page.getByTestId("canvas2d").getAttribute("data-zoom"));
const viewBox = async (page) => (await siteSvg(page).getAttribute("viewBox")).split(" ").map(Number);

// ======================================================================================================================
test.describe("1. template deletion", () => {
  test("T-1 owned, unused: Delete asks first; in use: explained, never deleted, Archive instead; built-in / shared: nothing to press", async ({ page, browser }) => {
    await signupViaUi(page);
    const used = await (await apiCall(page, "POST", "/templates", templateBody("test 1"))).json();
    await apiCall(page, "POST", "/templates", templateBody("disposable"));
    const project = await createProject(page, "Uses test 1");
    const saved = await apiCall(page, "PUT", `/projects/${project}/layout`, {
      siteWidth: 120, siteLength: 90, elements: [],
      buildings: [{ name: "Tower A", templateId: used.id, positionX: 30, positionY: 0, positionZ: 30, rotation: 0, numberOfFloors: 5, floorHeight: 3, unitsPerFloor: 2, distribution: [{ templateId: used.id, percentage: 100 }] }],
    });
    expect(saved.status()).toBe(200);

    await page.goto("/templates");
    // ----- in use
    await page.locator(".template-card", { hasText: "test 1" }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByTestId("template-usage")).toContainText("Used by 1 building");
    await expect(dlg.getByTestId("template-usage")).toContainText("Tower A");
    await expect(dlg.getByTestId("template-delete")).toHaveCount(0); // no dead button
    await expect(dlg.getByTestId("template-archive")).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Edit" })).toBeVisible();

    // the server refuses too, with the reason
    const refused = await apiCall(page, "DELETE", `/templates/${used.id}`);
    expect(refused.status()).toBe(409);
    expect((await refused.json()).message).toContain("Tower A");

    await dlg.getByTestId("template-archive").click();
    await page.getByRole("dialog", { name: "Archive template?" }).getByRole("button", { name: "Archive template" }).click();
    await expect(page.getByText(/Archived "test 1"/)).toBeVisible();
    await expect(page.locator(".template-card", { hasText: "test 1" })).toHaveCount(0);

    // archived templates are still reachable, and restorable
    await page.getByTestId("show-archived").click();
    await page.locator(".template-card", { hasText: "test 1" }).click();
    await page.getByTestId("template-restore").click();
    await expect(page.getByText(/Restored "test 1"/)).toBeVisible();
    await page.getByTestId("show-archived").click();
    await expect(page.locator(".template-card", { hasText: "test 1" })).toHaveCount(1);

    // the project that uses it still opens and shows its tower
    await openPlanner(page, project);
    await expect(page.locator("g.building2d")).toHaveCount(1);
    await page.goto("/templates");

    // ----- unused: Delete with confirmation
    await page.locator(".template-card", { hasText: "disposable" }).click();
    await expect(page.getByTestId("template-usage")).toHaveCount(0);
    await page.getByTestId("template-delete").click();
    const confirm = page.getByRole("dialog", { name: "Delete template?" });
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog", { name: "disposable" })).toBeVisible();
    await page.getByTestId("template-delete").click();
    await page.getByRole("dialog", { name: "Delete template?" }).getByRole("button", { name: "Delete template" }).click();
    await expect(page.getByText('Deleted "disposable"')).toBeVisible();
    await expect(page.locator(".template-card", { hasText: "disposable" })).toHaveCount(0);

    // ----- built-in: read-only, said in words, and the server says no
    await page.locator(".template-card", { hasText: "2 BHK Apartment" }).first().click();
    await expect(page.getByRole("dialog")).toContainText("Built-in template");
    await expect(page.getByTestId("template-delete")).toHaveCount(0);
    await expect(page.getByTestId("template-archive")).toHaveCount(0);
    await expect(page.getByRole("dialog").getByRole("button", { name: "Edit" })).toHaveCount(0);
    const defaults = await (await apiCall(page, "GET", "/templates/defaults")).json();
    expect((await apiCall(page, "DELETE", `/templates/${defaults[0].id}`)).status()).toBe(403);

    // ----- somebody else's template does not even exist for another user
    const other = await browser.newContext();
    const page2 = await other.newPage();
    await signupViaUi(page2);
    expect((await apiCall(page2, "DELETE", `/templates/${used.id}`)).status()).toBe(404);
    expect((await apiCall(page2, "POST", `/templates/${used.id}/archive`)).status()).toBe(404);
    await other.close();
  });

  test("T-2 the planner's template preview says where to manage the template instead of showing a dead Delete", async ({ page }) => {
    await signupViaUi(page);
    await apiCall(page, "POST", "/templates", templateBody("planner preview"));
    const id = await createProject(page, "Preview", 120, 90);
    await openPlanner(page, id);
    await addBuilding(page);
    await page.getByRole("button", { name: "Change 2 BHK Apartment to another template" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /planner preview/ }).click();
    await page.getByRole("button", { name: "planner preview", exact: true }).click(); // preview from the mix row
    const dlg = page.getByRole("dialog");
    await expect(dlg).toContainText("Templates");
    await expect(dlg.getByTestId("template-delete")).toHaveCount(0);
    await expect(dlg.getByTestId("template-archive")).toHaveCount(0);
  });
});

// ======================================================================================================================
test.describe("2. the latest edited geometry is the source of truth", () => {
  test("G-1 detection is the default mode for a new upload; edits stay edits: rooms follow the walls, re-detecting asks, undo survives Back / Next, and the saved template reopens as confirmed", async ({ page }) => {
    test.setTimeout(180_000);
    await signupViaUi(page);
    await page.goto("/templates");
    const png = await makePlanPng(page, "L");
    await openWizard(page);
    await fillDetails(page, { name: "Source of truth", type: "3 BHK" });
    await uploadAndContinue(page, png);

    // detection is already selected and has already produced a draft: nothing was clicked
    const d = dialog(page);
    await expect(page.getByTestId("detect-footprint")).toHaveAttribute("aria-pressed", "true");
    await expect(d.getByText(/Draft detected|Low confidence/)).toBeVisible();
    await expect(page.getByTestId("trace-manually")).toBeEnabled(); // manual tracing stays available

    await wizardNext(page).click();
    await d.getByText("Step 4 of 5").waitFor();
    await expect(page.locator(".rw__room")).toHaveCount(3);

    // delete the partition wall in the middle of the top row: the rooms follow by themselves
    await d.getByRole("button", { name: "Select", exact: true }).click();
    const wallAt = await imageToScreen(page, 240, 190);
    await page.mouse.click(wallAt.x, wallAt.y);
    await page.keyboard.press("Delete");
    await expect.poll(() => page.locator(".rw__room").count(), { timeout: 8000 }).toBe(2);
    const afterEdit = await page.locator("svg.fp-canvas line[stroke='#ea580c']").count();

    // Back to the detect step: pressing "Detect footprint" must ask before replacing the user's version
    await wizardBack(page).click();
    await d.getByText("Step 3 of 5").waitFor();
    await page.getByTestId("detect-footprint").click();
    const ask = page.getByRole("dialog", { name: "Detect again?" });
    await expect(ask).toBeVisible();
    await ask.getByRole("button", { name: "Keep my version" }).click();
    await expect(ask).toHaveCount(0);

    // the edited geometry came back unchanged, with its undo history
    await wizardNext(page).click();
    await d.getByText("Step 4 of 5").waitFor();
    await expect(page.locator(".rw__room")).toHaveCount(2);
    expect(await page.locator("svg.fp-canvas line[stroke='#ea580c']").count()).toBe(afterEdit);
    await expect(d.getByRole("button", { name: /^Undo/ })).toBeEnabled();

    // Confirm: the preview shows exactly the edited rooms, not the original detection
    await wizardNext(page).click();
    await d.getByText("Step 5 of 5").waitFor();
    await expect(page.getByTestId("preview-room")).toHaveCount(2);
    const summary = await page.getByTestId("confirm-summary").innerText();
    const walls = Number(summary.match(/(\d+) internal walls/)[1]);
    expect(walls).toBe(afterEdit);
    await page.getByTestId("wizard-save").click();
    await expect(page.getByText(/saved and checked/)).toBeVisible();

    // reopen: the stored template has the same walls and the same two rooms
    await page.locator(".template-card", { hasText: "Source of truth" }).click();
    await expect(page.getByRole("dialog")).toContainText(`${walls} internal walls`);
    await expect(page.getByRole("dialog").locator(".detail-rooms li")).toHaveCount(2);
    await page.getByRole("button", { name: "Edit" }).click();
    await wizardNext(page).click();
    await wizardNext(page).click();
    await wizardNext(page).click();
    await expect(page.locator(".rw__room")).toHaveCount(2);
    expect(await page.locator("svg.fp-canvas line[stroke='#ea580c']").count()).toBe(walls);
  });

  test("G-2 'Trace / edit manually' keeps the detected geometry instead of wiping it, and replacing a new picture never drops user geometry silently", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    const png = await makePlanPng(page, "L");
    await openWizard(page);
    await fillDetails(page, { name: "Keep it" });
    await uploadAndContinue(page, png);
    await expect(dialog(page).getByText(/Draft detected|Low confidence/)).toBeVisible();
    const corners = async () => (await dialog(page).locator(".wz-preview__info").innerText()).match(/Found (\d+) corners/)?.[1];
    const before = await corners();
    await page.getByTestId("trace-manually").click();
    await expect(dialog(page).getByText(/Your current outline and walls are kept/)).toBeVisible();
    await wizardNext(page).click(); // review still has the outline
    await dialog(page).getByText("Step 4 of 5").waitFor();
    await expect(page.locator("svg.fp-canvas polygon").first()).toBeVisible();
    expect(before).toBeTruthy();
  });
});

// ======================================================================================================================
test.describe("3 + 4. review canvas navigation, room names, confirmation", () => {
  test("N-1 no Pan tool; right-drag pans, the wheel zooms smoothly at the pointer within limits; no page scrolling", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    await reachReview(page, await makePlanPng(page, "L"), { name: "Nav unit" });
    const d = dialog(page);
    await expect(d.getByRole("button", { name: "Pan", exact: true })).toHaveCount(0);
    await expect(d.getByRole("button", { name: "Room labels" })).toHaveCount(0);

    const svg = page.locator("svg.fp-canvas");
    const box = await svg.boundingBox();
    const vb = async () => (await svg.getAttribute("viewBox")).split(" ").map(Number);
    const v0 = await vb();

    // zoom at the pointer: the image point under the cursor stays under the cursor
    const px = box.x + box.width * 0.3;
    const py = box.y + box.height * 0.4;
    const before = await imageToScreen(page, v0[0] + ((px - box.x) / box.width) * v0[2], v0[1] + ((py - box.y) / box.height) * v0[3]);
    await page.mouse.move(px, py);
    await page.mouse.wheel(0, -240);
    const seen = new Set();
    for (let i = 0; i < 6; i++) {
      seen.add((await vb())[2].toFixed(2));
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(500);
    const v1 = await vb();
    expect(v1[2]).toBeLessThan(v0[2] * 0.9);
    expect(seen.size).toBeGreaterThan(1); // it glided through intermediate zoom levels instead of jumping
    const imgPoint = [v0[0] + ((px - box.x) / box.width) * v0[2], v0[1] + ((py - box.y) / box.height) * v0[3]];
    const after = await imageToScreen(page, imgPoint[0], imgPoint[1]);
    expect(Math.abs(after.x - before.x)).toBeLessThan(4);
    expect(Math.abs(after.y - before.y)).toBeLessThan(4);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // limits: zooming far in stops, zooming far out stops at the fitted drawing
    for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -400);
    await page.waitForTimeout(900);
    const deep = await vb();
    expect(deep[2]).toBeGreaterThan(v0[2] / 16);
    for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
    await page.waitForTimeout(900);
    expect((await vb())[2]).toBeGreaterThanOrEqual(v0[2] * 0.98);

    // right-click and drag pans
    await page.mouse.move(px, py);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(600);
    const z = await vb();
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(box.x + 380, box.y + 260, { steps: 6 });
    await page.mouse.up({ button: "right" });
    const p = await vb();
    expect(p[0] !== z[0] || p[1] !== z[1]).toBe(true);
    expect(p[2]).toBeCloseTo(z[2], 3); // panning does not change the zoom
    await expect(page.locator("[role=menu]")).toHaveCount(0); // and no context menu pops up
  });

  test("N-2 names written on the picture are suggested (and correctable); the confirmation shows names with colours, boundaries and walls; it zooms; the saved template matches", async ({ page }) => {
    test.setTimeout(240_000);
    await signupViaUi(page);
    await page.goto("/templates");
    await reachReview(page, await makeLabelledPlanPng(page), { name: "Named unit", type: "3 BHK" });
    const d = dialog(page);
    await expect(page.locator(".rw__room")).toHaveCount(3);

    await page.getByTestId("read-names").click();
    await expect(page.getByTestId("ocr-message")).toContainText(/Suggested a name|No room names|No readable text|not available/, { timeout: 120_000 });
    const message = await page.getByTestId("ocr-message").innerText();
    if (!/Suggested a name/.test(message)) test.info().annotations.push({ type: "ocr", description: message });
    expect(message).toMatch(/Suggested a name/);
    const rooms = await page.locator(".rw__room").allInnerTexts();
    const named = rooms.filter((r) => /Bedroom|Kitchen|Living/i.test(r));
    expect(named.length).toBeGreaterThanOrEqual(2);
    expect(rooms.join(" ")).toContain("from picture");

    // never invented: every suggestion is a word that is written on the picture
    expect(rooms.join(" ")).not.toMatch(/Study|Bathroom|Balcony/);

    // correct one by hand: it becomes the user's own and the "from picture" mark goes away
    await page.locator(".rw__room").first().click();
    await d.getByLabel("Room name").fill("Master suite");
    await d.getByLabel("Room type").selectOption("BEDROOM");
    await expect(page.locator(".rw__room").first()).toContainText("Master suite");
    await expect(page.locator(".rw__room").first()).not.toContainText("from picture");

    // confirm step: names + colours + boundaries + walls, from the edited geometry
    await wizardNext(page).click();
    await d.getByText("Step 5 of 5").waitFor();
    const labels = await page.getByTestId("preview-label").allTextContents();
    expect(labels.join(" ")).toContain("Master suite");
    expect(await page.getByTestId("preview-room").count()).toBe(3);
    expect(await page.locator(".plan-preview__host svg line").count()).toBeGreaterThan(0);
    await expect(page.getByTestId("confirm-room-names")).toContainText("Master suite");
    await expect(page.getByTestId("room-tag-3d").first()).toBeVisible({ timeout: 15_000 });

    // zoom to inspect: the buttons and the wheel
    const vb0 = (await page.locator(".plan-preview__host svg").getAttribute("viewBox")).split(" ").map(Number);
    await page.getByRole("button", { name: "Zoom in" }).last().click();
    await page.waitForTimeout(700);
    const vb1 = (await page.locator(".plan-preview__host svg").getAttribute("viewBox")).split(" ").map(Number);
    expect(vb1[2]).toBeLessThan(vb0[2]);
    await page.getByRole("button", { name: "Fit to plan" }).click();
    await page.waitForTimeout(700);
    expect((await page.locator(".plan-preview__host svg").getAttribute("viewBox")).split(" ").map(Number)[2]).toBeCloseTo(vb0[2], 1);

    await page.getByTestId("wizard-save").click();
    await expect(page.getByText(/saved and checked/)).toBeVisible();
    await page.locator(".template-card", { hasText: "Named unit" }).click();
    await expect(page.getByRole("dialog")).toContainText("Master suite");
  });

  test("N-3 problems are shown only when they exist: an open wall end is a warning on the confirmation step with a way to fix it, a clean plan shows no status at all", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    await reachReview(page, await makePlanPng(page, "R"), { name: "Open end" });
    const d = dialog(page);
    // the partition that stops in mid-air is flagged
    await expect(page.getByTestId("issues")).toContainText("not connected");
    await wizardNext(page).click();
    await d.getByText("Step 5 of 5").waitFor();
    await expect(page.getByTestId("confirm-warning")).toContainText("do not touch");
    await expect(page.getByTestId("preview-open-end").first()).toBeVisible();
    await page.getByTestId("confirm-warning").getByRole("button", { name: /Fix in Review/ }).click();
    await d.getByText("Step 4 of 5").waitFor();
    // a partition that stops in the middle of a room cannot be "closed": the user removes the walls that are wrong
    await d.getByRole("button", { name: "Clear walls" }).click();
    // fixed: the Problems card is gone completely (no "None" / "valid" banner)
    await expect(page.getByTestId("issues")).toHaveCount(0);
    await expect(d.getByText(/closed and the walls are clean|valid/i)).toHaveCount(0);
    await wizardNext(page).click();
    await d.getByText("Step 5 of 5").waitFor();
    await expect(page.getByTestId("confirm-warning")).toHaveCount(0);
    await expect(page.getByTestId("confirm-errors")).toHaveCount(0);
  });
});

// ======================================================================================================================
test.describe("5. navigation of the 2D site plan", () => {
  test("Z-1 +/- and Fit, smooth wheel zoom at the pointer, right-drag pan, no scrollbars, the page never scrolls, the site cannot be lost", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const host = page.getByTestId("canvas2d");

    // no scrollbars anywhere on the planner, and the page itself does not scroll
    const scrollbars = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll("*")) {
        const s = getComputedStyle(el);
        const scrolls = (s.overflowX === "auto" || s.overflowX === "scroll" || s.overflowY === "auto" || s.overflowY === "scroll");
        if (scrolls && (el.offsetWidth - el.clientWidth > 2 || el.offsetHeight - el.clientHeight > 2) && el.offsetParent) bad.push(el.className || el.tagName);
      }
      return { bad, page: document.documentElement.scrollHeight > window.innerHeight + 1 || document.documentElement.scrollWidth > window.innerWidth + 1 };
    });
    expect(scrollbars.bad).toEqual([]);
    expect(scrollbars.page).toBe(false);
    expect(await page.locator(".scene-container").evaluate((el) => getComputedStyle(el).overflow)).toBe("hidden");

    // buttons
    const fit = await zoomOf(page);
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(() => zoomOf(page)).toBeGreaterThan(fit * 1.3);
    await page.getByRole("button", { name: "Zoom out" }).click();
    await expect.poll(() => zoomOf(page)).toBeCloseTo(fit, 1);
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Fit to site (reset view)" }).click();
    await expect.poll(() => zoomOf(page)).toBeCloseTo(fit, 1);

    // wheel: smooth, anchored at the pointer
    const box = await siteSvg(page).boundingBox();
    const px = box.x + box.width * 0.25;
    const py = box.y + box.height * 0.3;
    const vb0 = await viewBox(page);
    const siteX = vb0[0] + ((px - box.x) / box.width) * vb0[2];
    const siteZ = vb0[1] + ((py - box.y) / box.height) * vb0[3];
    await page.mouse.move(px, py);
    await page.mouse.wheel(0, -300);
    const levels = new Set();
    for (let i = 0; i < 10; i++) {
      levels.add((await zoomOf(page)).toFixed(3));
      await page.waitForTimeout(15);
    }
    expect(levels.size).toBeGreaterThan(1); // it glided through intermediate zoom levels instead of jumping
    await page.waitForTimeout(500);
    for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -300);
    await page.waitForTimeout(600);
    expect(await zoomOf(page)).toBeGreaterThan(fit * 1.5);
    const vb1 = await viewBox(page);
    const underX = vb1[0] + ((px - box.x) / box.width) * vb1[2];
    const underZ = vb1[1] + ((py - box.y) / box.height) * vb1[3];
    expect(Math.abs(underX - siteX)).toBeLessThan(0.6);
    expect(Math.abs(underZ - siteZ)).toBeLessThan(0.6);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // limits
    for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -400);
    await page.waitForTimeout(1000);
    const deep = await zoomOf(page);
    expect(deep).toBeLessThanOrEqual(16.5);
    for (let i = 0; i < 60; i++) await page.mouse.wheel(0, 400);
    await page.waitForTimeout(1000);
    expect(await zoomOf(page)).toBeGreaterThanOrEqual(0.49);

    // right-drag pans; flinging it far away can never lose the site: some of it stays in view
    await page.getByRole("button", { name: "Fit to site (reset view)" }).click();
    await page.mouse.move(px, py);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(700);
    const z0 = await viewBox(page);
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(box.x + 420, box.y + 260, { steps: 6 });
    await page.mouse.up({ button: "right" });
    const z1 = await viewBox(page);
    expect(z1[0]).toBeLessThan(z0[0]); // the plan followed the mouse
    for (let i = 0; i < 6; i++) {
      await page.mouse.move(box.x + 100, box.y + 200);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(box.x + box.width - 20, box.y + 300, { steps: 4 });
      await page.mouse.up({ button: "right" });
    }
    const far = await viewBox(page);
    const site = { w: 120, l: 90 };
    expect(far[0] < site.w && far[0] + far[2] > 0 && far[1] < site.l && far[1] + far[3] > 0).toBe(true);
    // the selection was not touched by the right button
    await expect(page.getByLabel("Building name")).toHaveValue("Building 1");
  });
});

// ======================================================================================================================
test.describe("6 + 7. tree on the left, icons on the right, one header row", () => {
  test("TR-1 tree Site > Building > Floors: selection is shared with the canvas and the inspector, expansion survives edits", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await addBuilding(page);
    const tree = page.getByTestId("site-tree");
    await expect(tree.getByTestId("tree-building")).toHaveCount(2);
    await expect(tree.getByTestId("tree-floor")).toHaveCount(0); // collapsed

    // select from the tree: the canvas shows the selection frame and the inspector the building
    await tree.getByRole("treeitem", { name: /Building 1/ }).click();
    await expect(page.getByLabel("Building name")).toHaveValue("Building 1");
    await expect(page.getByRole("toolbar", { name: /Actions for Building 1/ })).toBeVisible();
    await expect(page.getByTestId("rotate-handle")).toBeVisible();

    // expand: floors, top first; select a floor
    await tree.getByRole("button", { name: "Expand Building 1" }).click();
    await expect(tree.getByTestId("tree-floor")).toHaveCount(5);
    await tree.getByRole("treeitem", { name: /Floor 3/ }).click();
    await expect(page.getByTestId("selected-floor")).toContainText("Floor 3 of 5");
    await expect(page.getByTestId("floor-badge")).toContainText("Floor 3 of 5");
    await expect(tree.getByRole("treeitem", { name: /Floor 3/ })).toHaveAttribute("aria-selected", "true");

    // selecting on the canvas highlights the tree row of the other building
    const c = await buildingCentre(page, "Building 2");
    await page.mouse.click(c.x, c.y);
    await expect(tree.getByRole("treeitem", { name: /Building 2/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("Building name")).toHaveValue("Building 2");

    // editing does not collapse the tree: change the floors of Building 1, it stays expanded
    await tree.getByRole("treeitem", { name: /Building 1/ }).click();
    await page.getByLabel("Floors", { exact: true }).fill("7");
    await expect(tree.getByTestId("tree-floor")).toHaveCount(7);
    await page.getByLabel("Rotation", { exact: true }).fill("20");
    await expect(tree.getByTestId("tree-floor")).toHaveCount(7);

    // expand / collapse all, keyboard
    await page.getByTestId("tree-collapse-all").click();
    await expect(tree.getByTestId("tree-floor")).toHaveCount(0);
    await expect(tree.getByTestId("tree-building")).toHaveCount(2); // the site stays open, the buildings fold up
    await page.getByTestId("tree-expand-all").click();
    await expect(tree.getByTestId("tree-building")).toHaveCount(2);
    await expect(tree.getByTestId("tree-floor")).toHaveCount(7 + 5);
    await tree.getByRole("treeitem", { name: /Building 1/ }).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(tree.getByTestId("tree-floor")).toHaveCount(5);
    await page.keyboard.press("ArrowRight");
    await expect(tree.getByTestId("tree-floor")).toHaveCount(12);

    // the site row selects nothing and shows the site properties
    await tree.getByRole("treeitem", { name: /^Site/ }).click();
    await expect(page.getByLabel("Width", { exact: true })).toBeVisible();
    await expect(page.getByRole("toolbar", { name: /Actions for/ })).toHaveCount(0);
  });

  test("TR-2 the header is ONE row; the account menu is small and still reachable; the canvas gets the height", async ({ page }) => {
    await newPlanner(page);
    await expect(page.locator(".topbar")).toHaveCount(0);
    const toolbar = await page.locator(".editor-toolbar").boundingBox();
    expect(toolbar.height).toBeLessThan(56);
    expect(toolbar.y).toBeLessThan(2);
    // project name, save, undo / redo, 2D / 3D, zoom / fit: all on that row
    const row = page.locator(".editor-toolbar");
    for (const name of ["Undo (Ctrl+Z)", "Redo (Ctrl+Y)", "Zoom in", "Zoom out", "Fit to site (reset view)", "Account menu"]) await expect(row.getByRole("button", { name })).toBeVisible();
    await expect(row.getByRole("button", { name: /^Save/ })).toBeVisible();
    await expect(row.getByRole("heading", { name: "Round 3" })).toBeVisible();
    await expect(row.getByRole("button", { name: "2D", exact: true })).toBeVisible();
    const tops = await Promise.all([row.getByRole("button", { name: /^Save/ }), row.getByRole("button", { name: "Account menu" }), row.getByRole("button", { name: "Zoom in" })].map((l) => l.boundingBox()));
    expect(Math.max(...tops.map((b) => b.y)) - Math.min(...tops.map((b) => b.y))).toBeLessThan(14);
    const avatar = await row.getByRole("button", { name: "Account menu" }).boundingBox();
    expect(avatar.width).toBeLessThan(44); // visually secondary

    // the canvas takes everything below the header except the thin status line
    const stage = await page.locator(".scene-container").boundingBox();
    expect(stage.height).toBeGreaterThan(900 - 56 - 40);

    await row.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menuitem", { name: "Log out" })).toBeVisible();
    await page.keyboard.press("Escape");
  });
});

// ======================================================================================================================
test.describe("8. selecting and editing in 2D and 3D", () => {
  test("S-1 3D: click selects with a visible outline, drag moves (snaps, Esc cancels), right-drag only pans, the same selection is there in 2D", async ({ page }) => {
    test.setTimeout(150_000);
    await newPlanner(page);
    await addBuilding(page);
    const start2d = await readCentre(page, "Building 1");
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    await page.waitForTimeout(600);
    await expect(page.getByTestId("scene3d")).toBeVisible();
    // deselect first (the building was selected when it was added)
    const outlineCount = () => page.evaluate(() => { let n = 0; window.__r3f.scene.traverse((o) => { if (o.name === "selection-outline") n++; }); return n; });
    await page.keyboard.press("Escape");
    await page.getByTestId("scene3d").focus();
    await page.keyboard.press("Escape");
    await expect.poll(outlineCount).toBe(0);

    // click selects: outline, tree row, inspector, toolbar
    const roof = await part3d(page, "unit:0");
    await page.mouse.click(roof.x, roof.y);
    await expect.poll(outlineCount).toBe(1);
    await expect(page.getByLabel("Building name")).toHaveValue("Building 1");
    await expect(page.getByTestId("site-tree").getByRole("treeitem", { name: /Building 1/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("toolbar", { name: /Actions for Building 1/ })).toBeVisible();
    await expect(page.getByTestId("part-card")).toContainText("Apartment 1");

    // a tiny wiggle is a click, not a move
    const dirty = page.getByTestId("save-status");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.mouse.move(roof.x, roof.y);
    await page.mouse.down();
    await page.mouse.move(roof.x + 2, roof.y + 1);
    await page.mouse.up();
    await expect(dirty).not.toContainText("Unsaved");

    // drag moves it
    const roof2 = await part3d(page, "unit:0");
    await page.mouse.move(roof2.x, roof2.y);
    await page.mouse.down();
    await page.mouse.move(roof2.x + 60, roof2.y + 20, { steps: 6 });
    await page.mouse.move(roof2.x + 140, roof2.y + 40, { steps: 6 });
    await page.mouse.up();
    await expect(dirty).toContainText("Unsaved");
    const moved = await part3d(page, "unit:0");
    expect(moved.x).toBeGreaterThan(roof2.x + 60);

    // Esc while dragging puts it back
    const before = await part3d(page, "unit:0");
    await page.mouse.move(before.x, before.y);
    await page.mouse.down();
    await page.mouse.move(before.x + 80, before.y + 10, { steps: 5 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    const restored = await part3d(page, "unit:0");
    expect(Math.abs(restored.x - before.x)).toBeLessThan(2);
    expect(Math.abs(restored.y - before.y)).toBeLessThan(2);

    // right-drag on the building pans the camera and neither moves nor selects anything else
    const camBefore = await page.evaluate(() => window.__r3f.camera.position.toArray());
    const here = await part3d(page, "unit:0");
    await page.mouse.move(here.x, here.y);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(here.x + 90, here.y + 40, { steps: 6 });
    await page.mouse.up({ button: "right" });
    const camAfter = await page.evaluate(() => window.__r3f.camera.position.toArray());
    expect(camAfter.some((v, i) => Math.abs(v - camBefore[i]) > 0.1)).toBe(true);
    const sameBuilding = await part3d(page, "unit:0");
    expect(sameBuilding.x).not.toBeCloseTo(here.x, 0); // the whole scene panned: the building itself did not move in the site

    // the same selection is in 2D, and the building was really moved
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.getByRole("toolbar", { name: /Actions for Building 1/ })).toBeVisible();
    const end2d = await readCentre(page, "Building 1");
    expect(end2d.x).toBeGreaterThan(start2d.x + 2);
  });

  test("S-2 3D: shift+click picks a floor, rotate / duplicate / delete / properties work, overlap shows a clear message, parts are pickable", async ({ page }) => {
    test.setTimeout(150_000);
    await newPlanner(page);
    await addBuilding(page);
    await addBuilding(page);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    await page.waitForTimeout(600);

    // pick the lift: the building and the part are selected
    const lift = await part3d(page, "lift:0", 0);
    await page.mouse.click(lift.x, lift.y);
    await expect(page.getByTestId("part-card")).toContainText("Lift");
    // shift+click on a storey selects that floor
    const wall = await part3d(page, "unit:0", 0);
    await page.keyboard.down("Shift");
    await page.mouse.click(wall.x, wall.y + 40);
    await page.keyboard.up("Shift");
    await expect(page.getByTestId("selected-floor")).toBeVisible();
    await expect(page.getByTestId("floor-tag-3d")).toBeVisible();

    // rotation in 3D through the toolbar and the keyboard
    const bar = page.getByRole("toolbar", { name: /Actions for/ });
    await bar.getByRole("button", { name: /Rotate \+15/ }).click();
    await expect(rotationField(page)).toHaveValue("15");
    await page.getByTestId("scene3d").focus();
    await page.keyboard.press("]");
    await expect(rotationField(page)).toHaveValue("30");

    // property edits show up in 3D at once
    await page.getByLabel("Floors", { exact: true }).fill("9");
    await expect.poll(() => page.evaluate(() => { let max = 0; window.__r3f.scene.traverse((o) => { if (o.userData?.part === "lift:0") max = Math.max(max, o.position.y + o.geometry.parameters.height / 2); }); return Math.round(max); })).toBe(9 * 3 + 3);

    // overlap: drag Building 2 onto Building 1: a plain message with the object and what to do, not colour alone
    const first = await part3d(page, "unit:1", 0);
    const second = await part3d(page, "unit:0", 1);
    await page.mouse.move(second.x, second.y);
    await page.mouse.down();
    await page.mouse.move((first.x + second.x) / 2, (first.y + second.y) / 2, { steps: 8 });
    await page.mouse.move(first.x, first.y + 4, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByTestId("scene-problem")).toContainText("Building 2 overlaps Building 1");
    await expect(page.getByTestId("scene-problem")).toContainText("Error");

    // duplicate and delete from the 3D toolbar
    await page.getByRole("toolbar", { name: /Actions for Building 2/ }).getByRole("button", { name: /Duplicate/ }).click();
    await expect(page.getByTestId("site-tree").getByTestId("tree-building")).toHaveCount(3);
    await page.getByRole("toolbar", { name: /Actions for/ }).getByRole("button", { name: /Delete/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByTestId("site-tree").getByTestId("tree-building")).toHaveCount(2);
  });

  test("S-3 2D: apartments, lift and corridor are separate selectable parts; save and reopen keeps the work made in either view", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(700);
    for (const [testId, text] of [["part-lift", "Lift"], ["part-stairs", "Stairs"], ["part-corridor", "Shared corridor"], ["part-unit", "Apartment"]]) {
      await page.locator(`[data-testid="${testId}"]`).first().click({ force: true });
      await expect(page.getByTestId("part-card")).toContainText(text);
    }
    // they are visibly different and labelled
    await expect(page.locator('[data-testid="part-lift"] text')).toHaveText("Lift");
    await expect(page.locator('[data-testid="part-corridor"] text').first()).toHaveText("Corridor");
    await expect(page.getByTestId("circulation-note")).toContainText("both sides of one shared corridor");

    // the part card goes away with its X; the building stays selected
    await page.getByTestId("part-card").getByRole("button", { name: "Back to the whole building" }).click();
    await expect(page.getByTestId("part-card")).toHaveCount(0);
    await expect(page.getByLabel("Building name")).toBeVisible();

    // work in 3D (move) and 2D (rotate, floors), save, reload
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    await page.waitForTimeout(500);
    const roof = await part3d(page, "unit:0");
    await page.mouse.move(roof.x, roof.y);
    await page.mouse.down();
    await page.mouse.move(roof.x + 50, roof.y + 20, { steps: 5 });
    await page.mouse.move(roof.x + 110, roof.y + 30, { steps: 5 });
    await page.mouse.up();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await rotationField(page).fill("40");
    await page.getByLabel("Floors", { exact: true }).fill("6");
    const placed = await readCentre(page, "Building 1");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.reload();
    await expect(page.locator("g.building2d")).toHaveCount(1);
    expect(await readCentre(page, "Building 1")).toEqual(placed);
    await page.getByTestId("site-tree").getByRole("treeitem", { name: /Building 1/ }).click();
    await expect(rotationField(page)).toHaveValue("40");
    await expect(page.getByLabel("Floors", { exact: true })).toHaveValue("6");
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    await expect(page.getByTestId("scene3d")).toBeVisible();
  });
});

// ======================================================================================================================
test.describe("9 + 10. circulation and validation messages", () => {
  test("C-1 the layout puts apartments on both sides of one corridor with the lift core in the middle (2D and 3D agree)", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const rect = (testId, i = 0) => page.locator(`[data-testid="${testId}"] rect`).nth(i).boundingBox();
    const lift = await rect("part-lift");
    const stairs = await rect("part-stairs");
    const corridorL = await rect("part-corridor", 0);
    const units = await page.locator('[data-testid="part-unit"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    expect(units).toHaveLength(4);
    // the corridor sits between the two rows of apartments
    const above = units.filter((u) => u.bottom <= corridorL.y + 2);
    const below = units.filter((u) => u.top >= corridorL.y + corridorL.height - 2);
    expect(above).toHaveLength(2);
    expect(below).toHaveLength(2);
    // the lift core is in the middle: apartments on its left and on its right, and next to the corridor
    expect(units.some((u) => u.right <= lift.x + 2)).toBe(true);
    expect(units.some((u) => u.left >= stairs.x + stairs.width - 2)).toBe(true);
    expect(Math.abs(lift.x + lift.width - stairs.x)).toBeLessThan(2);
    // nothing overlaps: lift / stairs never cover an apartment
    for (const u of units) {
      for (const p of [lift, stairs]) {
        const overlapX = Math.min(u.right, p.x + p.width) - Math.max(u.left, p.x);
        const overlapY = Math.min(u.bottom, p.y + p.height) - Math.max(u.top, p.y);
        expect(overlapX > 1 && overlapY > 1).toBe(false);
      }
    }

    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    const parts = await page.evaluate(() => {
      const found = new Set();
      window.__r3f.scene.traverse((o) => o.userData?.part && found.add(o.userData.part));
      return [...found];
    });
    for (const expected of ["unit:0", "unit:3", "lift:0", "stairs:0", "corridor:0", "corridor:1", "lobby:0", "service:0"]) expect(parts).toContain(expected);
  });

  test("V-1 no banner when everything is fine; a real problem names the object and the next step; fixing it removes the message", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await addBuilding(page);
    await expect(page.getByText(/Design is valid|Placement is valid|valid placement/i)).toHaveCount(0);
    await expect(page.locator(".status-bar")).not.toContainText("valid");
    await expect(page.getByTestId("status-problems")).toHaveCount(0);
    await expect(page.getByTestId("canvas-problem")).toHaveCount(0);
    await expect(page.getByTestId("status-chip")).toHaveCount(0);

    // overlap them
    const one = await readCentre(page, "Building 1");
    const { ppm } = await (async () => { const b = await siteSvg(page).boundingBox(); const vb = await viewBox(page); return { ppm: b.width / vb[2] }; })();
    const two = await readCentre(page, "Building 2");
    await dragBuildingBy(page, "Building 2", (one.x + 4 - two.x) * ppm, (one.z - two.z) * ppm);
    await expect(page.getByTestId("canvas-problem")).toContainText("Building 2 overlaps Building 1");
    await expect(page.getByTestId("canvas-problem")).toContainText("Error");
    await expect(page.getByTestId("placement-notes")).toContainText("Move one of them away");
    await expect(page.getByTestId("status-problems")).toContainText("error");
    // the problem list of the site names the object too (not colour alone)
    await page.getByTestId("site-tree").getByRole("treeitem", { name: /^Site/ }).click();
    await expect(page.getByTestId("site-problems")).toContainText("Building 2 overlaps Building 1");

    // fix it: everything disappears again
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect(page.getByTestId("status-problems")).toHaveCount(0);
    await expect(page.getByTestId("site-problems")).toHaveCount(0);

    // an edited template is a warning with the way to fix it
    const created = await (await apiCall(page, "POST", "/templates", templateBody("Evolving"))).json();
    await page.getByTestId("site-tree").getByRole("treeitem", { name: /Building 1/ }).click();
    await page.getByRole("button", { name: "Change 2 BHK Apartment to another template" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Evolving/ }).click();
    await apiCall(page, "PUT", `/templates/${created.id}`, { ...templateBody("Evolving"), description: "edited" });
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.reload();
    await page.getByTestId("site-tree").getByRole("treeitem", { name: /Building 1/ }).click();
    await expect(page.getByTestId("template-stale")).toBeVisible();
    await expect(page.getByTestId("placement-notes")).toContainText("older version");
    await expect(page.getByTestId("placement-notes")).toContainText("Update building");
    await page.getByRole("button", { name: "Update building" }).click();
    await expect(page.getByTestId("template-stale")).toHaveCount(0);
    await expect(page.getByTestId("placement-notes")).toHaveCount(0);
  });
});

// ======================================================================================================================
test.describe("11. scrollbars", () => {
  test("SB-1 canvases never show scrollbars; panels scroll only when they need to; nothing needed is unreachable", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    // a very tall inspector still scrolls inside its own panel (reachable), the page does not
    await page.getByLabel("Floors", { exact: true }).fill("30");
    await page.getByTestId("tree-expand-all").click();
    const info = await page.evaluate(() => {
      const panel = document.querySelector(".library-panel");
      return {
        treeScrolls: panel.scrollHeight > panel.clientHeight,
        treeReachable: getComputedStyle(panel).overflowY === "auto",
        pageScrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
        canvasOverflow: getComputedStyle(document.querySelector(".scene-container")).overflow,
      };
    });
    expect(info.pageScrolls).toBe(false);
    expect(info.canvasOverflow).toBe("hidden");
    expect(info.treeScrolls).toBe(true);
    expect(info.treeReachable).toBe(true);
    // the last floor row can be reached
    await page.getByTestId("site-tree").getByRole("treeitem", { name: /Floor 1\b/ }).scrollIntoViewIfNeeded();
    await expect(page.getByTestId("site-tree").getByRole("treeitem", { name: /Floor 1\b/ })).toBeInViewport();

    // the review canvas of the wizard has none either
    await page.goto("/templates");
    await reachReview(page, await makePlanPng(page, "L"), { name: "No bars" });
    const bars = await page.evaluate(() => ["svg.fp-canvas", ".rw__canvas", ".wz-body"].map((s) => {
      const el = document.querySelector(s);
      return { s, bar: el.offsetWidth - el.clientWidth > 2 || (s !== "svg.fp-canvas" && el.scrollHeight > el.clientHeight + 2) };
    }));
    expect(bars.filter((b) => b.bar)).toEqual([]);
    expect(await workspace(page).count()).toBe(1);
  });
});
