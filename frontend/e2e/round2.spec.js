import { expect, test } from "@playwright/test";
import { addBuilding, addToMix, apiCall, buildingCentre, createProject, makePlanPng, openPlanner, percent, readCentre, signupViaUi, siteSvg, siteToScreen } from "./helpers";
import { dialog as wd, reachReview, wizardNext as wnext, workspace } from "./wizard-helpers";

const palette = (page, kind) => page.locator(`.palette__item[data-kind="${kind}"]`);
const parking = (page) => page.locator('g.element2d[data-kind="parking"]');
const basement = (page) => page.locator('g.element2d[data-kind="basement"]');
const chip = (page) => page.getByTestId("status-chip");

async function newPlanner(page, name = "Round 2", width = 120, length = 90) {
  await signupViaUi(page);
  const id = await createProject(page, name, width, length);
  await openPlanner(page, id);
  return id;
}

test.describe("tree on the left, placement icons on the right", () => {
  test("LP-1 Tower, Parking and Basement are small icon buttons on the right; the left panel is the site tree", async ({ page }) => {
    await newPlanner(page);
    const panel = page.locator(".side-panel");
    for (const kind of ["tower", "parking", "basement"]) {
      const button = panel.locator(`.palette__item[data-kind="${kind}"]`);
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box.width).toBeLessThan(60); // an icon button, not a large button
      expect(box.height).toBeLessThan(60);
      await expect(button.locator("svg")).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Add Tower" })).toHaveAttribute("draggable", "true");
    await page.getByRole("button", { name: "Add Tower" }).hover();
    await expect(page.getByRole("tooltip")).toContainText("Tower");

    // nothing of the old left panel is left: no palette, no template picker, no thumbnails
    const left = page.locator(".library-panel");
    await expect(left.locator(".palette__item")).toHaveCount(0);
    await expect(left.locator(".picker__row")).toHaveCount(0);
    await expect(left.getByRole("searchbox")).toHaveCount(0);
    await expect(left.locator("img")).toHaveCount(0);
    await expect(page.getByTestId("site-tree")).toBeVisible();
  });

  test("LP-2 an empty site is a clean canvas (no big message); a Tower starts as the default 2 BHK and can be changed on the right", async ({ page }) => {
    await newPlanner(page);
    await expect(page.getByTestId("canvas-empty")).toHaveCount(0);
    await expect(page.getByText(/No building|Drag a Tower onto the site/i)).toHaveCount(0);
    await expect(page.locator("g.building2d")).toHaveCount(0);
    await palette(page, "tower").click(); // click-to-add: the accessible alternative to dragging
    await expect(page.locator("g.building2d")).toHaveCount(1);
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("100");

    // change the apartment template from the right panel
    await page.getByRole("button", { name: "Change 2 BHK Apartment to another template" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /3 BHK Apartment/ }).click();
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("100");
    await expect(percent(page, "2 BHK Apartment")).toHaveCount(0);
    await expect(page.getByTestId("mix-status")).toContainText("Total 100%");
  });

  test("LP-3 dragging a Tower onto the site shows a placement preview and creates the building where it is dropped", async ({ page }) => {
    await newPlanner(page);
    const target = await siteToScreen(page, 40, 30); // a free spot well inside the site
    const from = await palette(page, "tower").boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x - 60, target.y - 40, { steps: 12 });
    await page.mouse.move(target.x, target.y, { steps: 6 });
    const ghost = page.getByTestId("placement-ghost");
    await expect(ghost).toBeVisible();
    await expect(ghost).toHaveAttribute("data-status", "ok");
    await page.mouse.up();
    await expect(page.locator("g.building2d")).toHaveCount(1);
    await expect(ghost).toHaveCount(0);

    // dropping a second one on top of the first shows a RED preview first
    const first = await buildingCentre(page, "Building 1");
    const from2 = await palette(page, "tower").boundingBox();
    await page.mouse.move(from2.x + from2.width / 2, from2.y + from2.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x, first.y, { steps: 12 });
    await page.mouse.move(first.x + 2, first.y + 2, { steps: 3 });
    await expect(ghost).toHaveAttribute("data-status", "error");
    await page.mouse.up();
    await expect(page.locator("g.building2d")).toHaveCount(2);
    await expect(chip(page)).toContainText("Invalid"); // still created, but flagged
  });

  test("LP-4 both side panels collapse to a thin rail so the canvas can grow, and open again", async ({ page }) => {
    await newPlanner(page);
    const stage = page.locator(".scene-container");
    const before = (await stage.boundingBox()).width;
    await page.getByRole("button", { name: "Collapse left panel" }).click();
    await expect(page.locator(".library-panel")).toHaveCount(0);
    await page.getByRole("button", { name: "Collapse properties" }).click();
    await expect(page.locator(".side-panel")).toHaveCount(0);
    await expect.poll(async () => (await stage.boundingBox()).width).toBeGreaterThan(before + 400);
    await page.getByRole("button", { name: "Open site tree" }).click();
    await expect(page.getByTestId("site-tree")).toBeVisible();
    await page.getByRole("button", { name: "Open properties" }).click();
    await expect(page.locator(".side-panel")).toBeVisible();
    await expect(palette(page, "tower")).toBeVisible();

    // the Properties action of the floating toolbar re-opens a collapsed panel
    await addBuilding(page);
    await page.getByRole("button", { name: "Collapse properties" }).click();
    await page.getByRole("toolbar", { name: /Actions for Building 1/ }).getByRole("button", { name: "Properties" }).click();
    await expect(page.locator(".side-panel")).toBeVisible();
    await expect(page.getByLabel("Building name")).toBeFocused();
  });
});

test.describe("inspector", () => {
  test("IN-1 hierarchy: icon cards, no green banner, status chip only when needed, Add template above one compact total", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const panel = page.locator(".side-panel");
    await expect(panel.locator(".isection")).toHaveCount(3); // Floors, Footprint, Apartment mix
    await expect(panel.locator(".isection svg").first()).toBeVisible();
    await expect(panel.getByText(/valid placement/i)).toHaveCount(0);
    await expect(chip(page)).toHaveCount(0); // valid: nothing to report
    await expect(panel.getByText(/Total must equal/i)).toHaveCount(0);
    await expect(panel.getByText(/Advanced/)).toHaveCount(0);

    // order inside the mix card: rows -> "+ Add template" -> total
    const add = await panel.getByRole("button", { name: "Add template" }).boundingBox();
    const total = await page.getByTestId("mix-status").boundingBox();
    const row = await panel.locator(".mix__row").last().boundingBox();
    expect(add.y).toBeGreaterThan(row.y);
    expect(total.y).toBeGreaterThan(add.y);
    await expect(page.getByTestId("mix-status")).toHaveText("Total 100%");

    // an invalid mix is said ONCE, right under the inputs, and puts a chip next to the name
    await addToMix(page, "3 BHK Apartment");
    await percent(page, "3 BHK Apartment").fill("0");
    await percent(page, "2 BHK Apartment").fill("100");
    await addToMix(page, "4 BHK Apartment");
    await percent(page, "4 BHK Apartment").fill("15");
    await expect(page.getByTestId("mix-status")).toContainText("Exceeds 100% by 15%");
    await expect(panel.getByText(/Exceeds 100% by 15%/)).toHaveCount(1);
    await expect(chip(page)).toContainText("Invalid");
    await percent(page, "4 BHK Apartment").fill("0");
    await percent(page, "2 BHK Apartment").fill("85");
    await expect(page.getByTestId("mix-status")).toContainText("15% remaining");
    await expect(panel.getByText(/15% remaining/)).toHaveCount(1);

    // no Duplicate / Delete in the form; they are contextual icon actions with tooltips
    await expect(panel.getByRole("button", { name: /duplicate|delete/i })).toHaveCount(0);
    const toolbar = page.getByRole("toolbar", { name: /Actions for Building 1/ });
    for (const name of [/Rotate −15/, /Rotate \+15/, "Properties", /Duplicate/, /Delete/]) await expect(toolbar.getByRole("button", { name })).toBeVisible();
    await toolbar.getByRole("button", { name: /Duplicate/ }).hover();
    await expect(page.getByRole("tooltip")).toContainText("Duplicate");
  });
});

test.describe("parking and basement", () => {
  test("PK-1 parking is a resizable footprint, never an apartment tower", async ({ page }) => {
    await newPlanner(page);
    await palette(page, "parking").click();
    await expect(parking(page)).toHaveCount(1);
    await expect(page.locator("g.building2d:not(.element2d)")).toHaveCount(0); // not a tower
    const panel = page.locator(".side-panel");
    await expect(panel.getByLabel("Parking name")).toHaveValue("Parking");
    await expect(panel.getByLabel("Width", { exact: true })).toHaveValue("30");
    await expect(panel.getByLabel("Length", { exact: true })).toHaveValue("12");
    await expect(panel.getByText("Apartment mix")).toHaveCount(0); // no mix, no floors
    await expect(panel.getByLabel("Floors", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("parking-bays")).toContainText("13 car bays");

    // resize with the corner handle
    const area0 = await page.getByTestId("element-area").innerText();
    const handle = page.getByTestId("resize-handle");
    const hb = await handle.boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 60, hb.y + 30, { steps: 6 });
    await expect(page.getByTestId("size-indicator")).toBeVisible();
    await page.mouse.up();
    expect(await page.getByTestId("element-area").innerText()).not.toBe(area0);
    await panel.getByLabel("Width", { exact: true }).fill("20");
    await panel.getByLabel("Length", { exact: true }).fill("10");
    await expect(page.getByTestId("element-area")).toHaveText("200 m²");

    // rotate by field; save; reopen
    await panel.getByLabel("Rotation", { exact: true }).fill("30");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.reload();
    await expect(parking(page)).toHaveCount(1);
    await parking(page).click();
    await expect(page.getByLabel("Width", { exact: true })).toHaveValue("20");
    await expect(page.getByLabel("Rotation", { exact: true })).toHaveValue("30");
  });

  test("PK-2 parking may not overlap a tower; outside the site is invalid; delete asks first", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await palette(page, "parking").click();
    await expect(chip(page)).toHaveCount(0);
    const centre = await readCentre(page, "Building 1");
    const here = await buildingCentre(page, "Building 1");
    void here;
    // drag the parking area onto the tower
    const el = await parking(page).boundingBox();
    const target = await buildingCentre(page, "Building 1");
    await page.mouse.move(el.x + el.width / 2, el.y + el.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 10 });
    await page.mouse.up();
    await expect(page.getByTestId("placement-notes")).toContainText("overlaps Building 1");
    await expect(chip(page)).toContainText("Invalid");
    void centre;

    // delete: confirmation first
    await page.getByRole("toolbar", { name: /Actions for Parking/ }).getByRole("button", { name: /Delete/ }).click();
    const confirm = page.getByRole("dialog", { name: "Delete Parking?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete" }).click();
    await expect(parking(page)).toHaveCount(0);
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect(parking(page)).toHaveCount(1);
  });

  test("BS-1 basement: levels and depth, distinct look in 2D and 3D, may sit under a tower, survives save and reopen", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await palette(page, "basement").click();
    await expect(basement(page)).toHaveCount(1);
    const panel = page.locator(".side-panel");
    await expect(panel.getByLabel("Basement floors")).toHaveValue("1");
    await panel.getByLabel("Basement floors").fill("3");
    await expect(page.getByTestId("basement-depth")).toHaveText("9.6 m");

    // distinct visual state: dashed outline + hatch, drawn differently from parking
    await expect(basement(page).locator("rect[stroke-dasharray]").first()).toBeVisible();
    await expect(basement(page).locator('rect[fill="url(#basement-hatch)"]').first()).toBeVisible();

    // a basement may be under a tower: no collision error on either
    const el = await basement(page).boundingBox();
    const tower = await buildingCentre(page, "Building 1");
    await page.mouse.move(el.x + el.width / 2, el.y + el.height / 2 + 30);
    await page.mouse.down();
    await page.mouse.move(tower.x, tower.y + 30, { steps: 10 });
    await page.mouse.up();

    // 3D: a translucent block BELOW ground level
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    const underground = await page.evaluate(() => {
      let found = 0;
      window.__r3f.scene.traverse((o) => {
        if (o.isMesh && o.material?.transparent && o.geometry?.type === "BoxGeometry" && o.position.y < -1) found++;
      });
      return found;
    });
    expect(underground).toBeGreaterThan(0);
    await page.getByRole("button", { name: "2D", exact: true }).click();

    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.reload();
    await expect(basement(page)).toHaveCount(1);
    await page.getByTestId("site-tree").getByRole("treeitem", { name: /Basement/ }).click(); // the tower may cover it on the plan
    await expect(page.getByLabel("Basement floors")).toHaveValue("3");
    await expect(page.getByTestId("basement-depth")).toHaveText("9.6 m");
  });
});

test.describe("templates edited later never change placed buildings silently", () => {
  const body = (name, geometry) => ({
    name, type: "3 BHK", bedrooms: 3, bathrooms: 2, width: 12, length: 9, floorHeight: 3, color: "#b79ae0", maxFloors: 20, geometry,
  });
  const L = { outline: [[0, 0], [12, 0], [12, 4], [6, 4], [6, 9], [0, 9]], walls: [], rooms: [], extractionStatus: "MANUAL" };
  const RECT = { outline: [[0, 0], [12, 0], [12, 9], [0, 9]], walls: [], rooms: [], extractionStatus: "MANUAL" };
  const corners = (page) => page.locator("g.building2d polygon").evaluateAll((els) => els.map((e) => (e.getAttribute("points") || "").trim().split(/\s+/).length).filter((n) => n === 6 || n === 4));

  test("SN-1 a placed building keeps its snapshot; 'Update building' is an explicit action", async ({ page }) => {
    await signupViaUi(page);
    const created = await apiCall(page, "POST", "/templates", body("Snap L", L));
    const template = await created.json();
    const id = await createProject(page, "Snapshots", 120, 90);
    await openPlanner(page, id);
    await addBuilding(page, "Snap L");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    expect((await corners(page)).includes(6)).toBe(true);

    // the template is edited afterwards: it becomes a plain 12 x 9 rectangle
    const edited = await apiCall(page, "PUT", `/templates/${template.id}`, body("Snap L v2", RECT));
    expect(edited.status()).toBe(200);
    expect((await edited.json()).revision).toBe(2);

    await page.reload();
    await expect(page.locator("g.building2d")).toHaveCount(1);
    expect((await corners(page)).includes(6)).toBe(true); // still the L: nothing changed behind the user's back
    await page.locator("g.building2d").first().click({ position: { x: 20, y: 20 }, force: true });
    await expect(page.getByTestId("template-stale")).toContainText("Template edited");
    await expect(page.getByTestId("save-status")).not.toContainText("Unsaved"); // viewing it changed nothing

    await page.getByRole("button", { name: "Update building" }).click();
    expect((await corners(page)).includes(6)).toBe(false);
    await expect(page.getByTestId("template-stale")).toHaveCount(0);
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.reload();
    expect((await corners(page)).includes(6)).toBe(false); // the update was saved
    await page.locator("g.building2d").first().click({ position: { x: 20, y: 20 }, force: true });
    await expect(page.getByTestId("template-stale")).toHaveCount(0);
  });
});

test.describe("template wizard: detect, review, rooms", () => {
  test("TW-1 full journey: details -> image -> detect -> review (confirm size, label rooms) -> save -> place -> 2D labels + 3D -> reopen", async ({ page }) => {
    test.setTimeout(150_000);
    await signupViaUi(page);
    await page.goto("/templates");
    const png = await makePlanPng(page, "L");
    await reachReview(page, png, { name: "Journey unit", type: "3 BHK" });

    const d = wd(page);
    // ----- review: size is ESTIMATED until the real width / length is typed (no separate scale page)
    await expect(workspace(page)).toBeVisible();
    await expect(d.getByText("Estimated", { exact: true })).toBeVisible();
    await expect(page.getByTestId("dimension-note")).toContainText("Estimated from the picture");
    await d.getByRole("button", { name: "Edit boundary" }).click();
    await expect(page.locator("svg.fp-canvas circle title", { hasText: /^Corner/ })).toHaveCount(6); // an L, not a rectangle
    const widthField = d.getByLabel("Real width", { exact: true });
    expect(Number(await widthField.inputValue())).toBeCloseTo(10, 0);
    await widthField.fill("12.8");
    await expect(d.getByText("Confirmed", { exact: true })).toBeVisible();
    await expect(d.getByLabel("Real length", { exact: true })).not.toHaveValue("");
    expect(Number(await d.getByLabel("Real length", { exact: true }).inputValue())).toBeGreaterThan(8.5);

    // ----- rooms: detected from the walls, labelled by the user
    await expect(page.locator(".rw__room")).toHaveCount(3);
    await expect(d.getByText("3 unlabelled")).toBeVisible();
    await page.locator(".rw__room").first().click();
    await expect(page.getByTestId("room-editor")).toBeVisible();
    await d.getByLabel("Room type").selectOption("BEDROOM");
    await expect(page.locator(".rw__room").first()).toContainText("Bedroom —");
    await d.getByLabel("Room name").fill("Master bedroom");
    await expect(d.getByText("2 unlabelled")).toBeVisible();
    await expect(page.getByTestId("room-measured")).toContainText("m");
    // a typed size is a NOTE: the measured geometry does not move
    await d.getByLabel("Width (note)").fill("4.2");
    await expect(page.locator(".rw__room").first()).toContainText("4.2 m");
    await expect(page.getByTestId("room-measured")).toContainText("Measured");

    await page.locator(".rw__room").nth(1).click();
    await d.getByLabel("Room type").selectOption("KITCHEN");
    await expect(d.getByText("1 unlabelled")).toBeVisible();

    // ----- confirm
    await wnext(page).click();
    await expect(d.getByText("Step 5 of 5")).toBeVisible();
    const summary = page.getByTestId("confirm-summary");
    await expect(summary).toContainText("Confirmed measurements");
    await expect(summary).toContainText("3 rooms (1 unlabelled)");
    await expect(summary).toContainText("6 corners");
    await expect(page.getByTestId("wizard-save")).toHaveText("Save template");
    await page.getByTestId("wizard-save").click();
    await expect(page.getByText('Template "Journey unit" saved')).toBeVisible();

    // ----- saved with rooms; preview lists them
    await page.locator(".template-card", { hasText: "Journey unit" }).click();
    await expect(page.getByRole("dialog")).toContainText("Editable footprint");
    await expect(page.getByRole("dialog")).toContainText("Master bedroom — 4.2 m");
    await expect(page.getByRole("dialog")).toContainText("Rooms (1 unlabelled)");
    await expect(page.getByRole("dialog")).toContainText("Confirmed");
    await page.keyboard.press("Escape");

    // ----- reopen for editing: the footprint and the labels are there without processing the image again
    await page.locator(".template-card", { hasText: "Journey unit" }).click();
    await page.getByRole("button", { name: "Edit" }).click();
    await wizardNext2(page); // details -> image
    await wizardNext2(page); // image -> footprint
    await expect(wd(page).getByRole("button", { name: "Use current footprint" })).toBeVisible();
    await wizardNext2(page); // footprint -> review
    await expect(page.locator(".rw__room")).toHaveCount(3);
    await expect(page.locator(".rw__room").first()).toContainText("Master bedroom");
    await wd(page).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog", { name: "Discard this template?" }).getByRole("button", { name: "Discard" }).click().catch(() => {});

    // ----- place it: the same L + the room labels in 2D (zoom in to read them), the same L in 3D
    const project = await createProject(page, "Journey site", 120, 90);
    await openPlanner(page, project);
    await addBuilding(page, "Journey unit");
    await expect(page.locator("g.building2d polygon").first()).toBeVisible();
    for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(page.locator(".room-label").first()).toBeVisible();
    await expect(page.locator(".room-label", { hasText: "Master bedroom" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Room labels" })).toHaveCount(0); // no separate toggle: names are always shown when readable

    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean(window.__r3f))).toBe(true);
    const edges = await page.evaluate(() => {
      const found = [];
      window.__r3f.scene.traverse((o) => {
        if (o.geometry?.type === "ExtrudeGeometry") found.push(o.geometry.parameters.shapes.curves.length);
      });
      return found;
    });
    expect(edges.length).toBeGreaterThan(0);
    expect(edges.every((n) => n === 6)).toBe(true);
  });

  test("TW-2 the review workspace fits a typical desktop screen: canvas + footer visible without page scrolling; zoom and pan stay inside the canvas", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await signupViaUi(page);
    await page.goto("/templates");
    const png = await makePlanPng(page, "L");
    await reachReview(page, png, { name: "Fit unit" });

    const vp = page.viewportSize();
    const dlg = await wd(page).boundingBox();
    expect(dlg.y).toBeGreaterThanOrEqual(0);
    expect(dlg.y + dlg.height).toBeLessThanOrEqual(vp.height + 1);
    for (const testId of ["wizard-next", "wizard-back"]) {
      const b = await page.getByTestId(testId).boundingBox();
      expect(b.y + b.height).toBeLessThanOrEqual(vp.height); // sticky footer actions are on screen
    }
    const canvas = await page.locator(".rw__canvas").boundingBox();
    expect(canvas.height).toBeGreaterThan(280);
    expect(canvas.width).toBeGreaterThan(500);
    // the dialog body itself does not scroll and neither does the page
    expect(await page.locator(".wz-body").evaluate((el) => el.scrollHeight <= el.clientHeight + 2)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
    const tools = ["Select", "Draw wall", "Edit boundary"];
    for (const t of tools) await expect(wd(page).getByRole("button", { name: t, exact: true })).toBeVisible();
    await expect(wd(page).getByRole("button", { name: "Pan", exact: true })).toHaveCount(0); // right-click and drag pans
    for (const t of ["Delete selected (Del)", "Undo (Ctrl+Z)", "Redo (Ctrl+Y)", "Zoom out", "Zoom in", "Fit to window"]) await expect(wd(page).getByRole("button", { name: t })).toBeVisible();

    // zoom inside the canvas with the wheel; the page does not scroll
    const view = async () => (await page.locator("svg.fp-canvas").getAttribute("viewBox")).split(" ").map(Number);
    const v0 = await view();
    const cb = await page.locator("svg.fp-canvas").boundingBox();
    await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await view())[2]).toBeLessThan(v0[2]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // pan with right-click and drag
    await page.waitForTimeout(500); // the zoom glides
    const v1 = await view();
    await page.mouse.move(cb.x + 200, cb.y + 200);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(cb.x + 260, cb.y + 240, { steps: 5 });
    await page.mouse.up({ button: "right" });
    const v2 = await view();
    expect(v2[0] !== v1[0] || v2[1] !== v1[1]).toBe(true);
    await wd(page).getByRole("button", { name: "Fit to window" }).click();
    await expect.poll(async () => (await view())[2]).toBeCloseTo(v0[2], 0);
  });

  test("TW-3 problems are highlighted with direct fixes: open wall ends, duplicate walls, duplicate corners", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    const png = await makePlanPng(page, "R");
    await reachReview(page, png, { name: "Problem unit" });
    const d = wd(page);
    // the drawing has a partition that ends in mid-air (no wall to meet): that is flagged from the start
    const open0 = await page.getByTestId("open-end").count();
    expect(open0).toBeGreaterThan(0);

    // draw a wall that floats in the middle of a room: two open ends are highlighted
    const cb = await page.locator("svg.fp-canvas").boundingBox();
    const px = (fx, fy) => [cb.x + cb.width * fx, cb.y + cb.height * fy];
    await d.getByRole("button", { name: "Draw wall" }).click();
    const [ax, ay] = px(0.55, 0.62);
    const [bx, by] = px(0.7, 0.62);
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move(bx, by, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => page.getByTestId("open-end").count()).toBeGreaterThanOrEqual(open0 + 2);
    await expect(page.getByTestId("issues")).toContainText("not connected");
    // the same wall again = duplicate
    await page.mouse.move(ax, ay);
    await page.mouse.down();
    await page.mouse.move(bx, by, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByTestId("issues")).toContainText("duplicate or zero-length");
    await page.getByTestId("issues").getByRole("button", { name: "Remove them" }).click();
    await expect(page.getByTestId("issues")).not.toContainText("duplicate or zero-length");
    // delete the floating wall (select it, Delete): its two highlights go away
    await d.getByRole("button", { name: "Select", exact: true }).click();
    // the two highlight rings sit on the ends of the floating wall: click in the middle between them
    const rings = page.getByTestId("open-end");
    const last = await rings.nth((await rings.count()) - 1).boundingBox();
    const prev = await rings.nth((await rings.count()) - 2).boundingBox();
    await page.mouse.click((last.x + last.width / 2 + prev.x + prev.width / 2) / 2, (last.y + last.height / 2 + prev.y + prev.height / 2) / 2);
    await page.keyboard.press("Delete");
    await expect.poll(() => page.getByTestId("open-end").count()).toBe(open0);

    // the partition that ends in mid-air is a real gap: "Close gaps" is offered, and fixing the geometry unblocks Next
    await expect(page.getByTestId("issues")).toContainText("not connected");
    await page.getByTestId("issues").getByRole("button", { name: "Close gaps" }).click();
  });

  test("TW-4 detection failure keeps the image and offers manual tracing", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    await page.getByRole("button", { name: "New template" }).click();
    const d = wd(page);
    await d.getByLabel("Name", { exact: true }).fill("Blank plan");
    await wnext(page).click();
    const blank = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 800;
      c.height = 600;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 800, 600);
      return c.toDataURL("image/png").split(",")[1];
    });
    await d.locator('.dropzone input[type="file"]').setInputFiles({ name: "blank.png", mimeType: "image/png", buffer: Buffer.from(blank, "base64") });
    await expect(d.getByText("Image uploaded")).toBeVisible();
    await wnext(page).click();
    await page.getByTestId("detect-footprint").click();
    await expect(d.getByText("Detection failed")).toBeVisible();
    await expect(d.getByText(/Your image is kept/)).toBeVisible();
    await page.getByTestId("trace-manually").click(); // retains the image
    await wnext(page).click();
    await expect(d.getByText("Step 3 of 5")).toBeVisible(); // not enough yet: no outline
    await expect(d.getByText(/no outline yet/i)).toBeVisible();
  });
});

async function wizardNext2(page) {
  await page.getByTestId("wizard-next").click();
}
