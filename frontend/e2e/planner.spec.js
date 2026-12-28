import { expect, test } from "@playwright/test";
import { addBuilding, addToMix, building, buildingCentre, createProject, dragBuildingBy, moveBuildingTo, openPlanner, percent, readCentre, rotateWithHandle, rotationField, signupViaUi } from "./helpers";

const near = (value, expected, tolerance = 2) => expect(Math.abs(value - expected)).toBeLessThanOrEqual(tolerance);
const mixStatus = (page) => page.getByTestId("mix-status");
const chip = (page) => page.getByTestId("status-chip");
const siteSvg = (page) => page.locator('svg[role="application"]');

async function newPlanner(page, name = "Planner test", width = 120, length = 90) {
  await signupViaUi(page);
  const id = await createProject(page, name, width, length);
  await openPlanner(page, id);
  return id;
}

test.describe("planner: layout, selection and actions", () => {
  test("PL-1 sidebar collapses to an icon rail with tooltips and expands again; mobile uses a drawer", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/dashboard");
    const sidebar = page.locator("#app-sidebar");
    await expect(sidebar).toBeVisible();
    const expanded = (await sidebar.boundingBox()).width;
    expect(expanded).toBeGreaterThan(200);

    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect.poll(async () => (await sidebar.boundingBox()).width).toBeLessThan(80);
    await page.getByRole("link", { name: "Templates" }).hover();
    await expect(page.getByRole("tooltip")).toHaveText("Templates");
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect.poll(async () => (await sidebar.boundingBox()).width).toBeGreaterThan(200);

    // mobile: slide-over drawer with overlay and a close control
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(sidebar).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(sidebar).toBeVisible();
    await expect(page.locator(".shell__overlay")).toBeVisible();
    await page.getByRole("button", { name: "Close menu" }).click();
    await expect(sidebar).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.keyboard.press("Escape");
    await expect(sidebar).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.locator(".shell__overlay").click({ position: { x: 360, y: 400 } });
    await expect(sidebar).toBeHidden();
  });

  test("PL-2 duplicate and delete live in a floating toolbar that exists only for a selected building", async ({ page }) => {
    await newPlanner(page);
    const toolbar = page.getByRole("toolbar", { name: /Actions for Building 1/ });
    await addBuilding(page);
    await expect(toolbar).toBeVisible();

    // not in the properties panel
    await expect(page.locator(".side-panel").getByRole("button", { name: /duplicate|delete/i })).toHaveCount(0);

    // deselect by clicking empty canvas: toolbar disappears
    const svg = siteSvg(page);
    const box = await svg.boundingBox();
    await page.mouse.click(box.x + 10, box.y + 10);
    await expect(toolbar).toHaveCount(0);

    // select again and duplicate
    const c = await buildingCentre(page, "Building 1");
    await page.mouse.click(c.x, c.y);
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole("button", { name: /Duplicate/ }).click();
    await expect(page.locator("g.building2d")).toHaveCount(2);
    await expect(building(page, "Building 1 copy")).toBeVisible();

    // delete asks for confirmation (cancel keeps it), keyboard Delete works, Escape cancels
    await page.getByRole("toolbar", { name: /Actions for Building 1 copy/ }).getByRole("button", { name: /Delete/ }).click();
    const dialog = page.getByRole("dialog", { name: /Delete Building 1 copy\?/ });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.locator("g.building2d")).toHaveCount(2);

    await siteSvg(page).focus();
    await page.keyboard.press("Delete");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Enter"); // focus is on the confirm button
    await expect(page.locator("g.building2d")).toHaveCount(1);

    // undo brings it back
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect(page.locator("g.building2d")).toHaveCount(2);
  });

  test("PL-3 undo and redo are disabled when there is nothing to do", async ({ page }) => {
    await newPlanner(page);
    const undo = page.getByRole("button", { name: /^Undo/ });
    const redo = page.getByRole("button", { name: /^Redo/ });
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    await addBuilding(page);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();
    await expect(page.locator("g.building2d")).toHaveCount(0);
    await redo.click();
    await expect(page.locator("g.building2d")).toHaveCount(1);
    await expect(redo).toBeDisabled();
  });

  test("PL-4 properties panel is compact: no sliders, no Advanced section, no raw X/Y/Z, calculated total height", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const panel = page.locator(".side-panel");
    await expect(panel.locator('input[type="range"]')).toHaveCount(0);
    await expect(panel.getByRole("button", { name: /rotate 90/i })).toHaveCount(0);
    await expect(panel.locator("img")).toHaveCount(0); // no stack of template pictures
    await expect(page.locator("summary", { hasText: "Advanced" })).toHaveCount(0);
    await expect(panel.getByText("Advanced")).toHaveCount(0);
    await expect(page.getByLabel("X (m)")).toHaveCount(0);
    await expect(page.getByLabel("Z (m)")).toHaveCount(0);
    await expect(panel.getByText(/valid placement/i)).toHaveCount(0); // no permanent green banner

    await page.getByLabel("Floors", { exact: true }).fill("8");
    await page.getByLabel("Floor height").fill("3.5");
    await expect(page.getByTestId("total-height")).toHaveText("28 m");
    await expect(page.getByTestId("footprint-size")).toContainText("×");
  });

  test("PL-5 dragging moves a building; a plain click or tiny wiggle does not move it", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const x0 = (await readCentre(page, "Building 1")).x;

    const c = await buildingCentre(page, "Building 1");
    await page.mouse.click(c.x, c.y);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 2, c.y + 1);
    await page.mouse.up();
    expect((await readCentre(page, "Building 1")).x).toBe(x0);

    await dragBuildingBy(page, "Building 1", 90, 0);
    expect((await readCentre(page, "Building 1")).x).toBeGreaterThan(x0 + 3);
  });
});

test.describe("planner: rotation", () => {
  test("RO-1 rotating by dragging the handle shows an angle indicator and stays in sync with the angle field", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const indicator = await rotateWithHandle(page, "Building 1", 37);
    near(parseFloat(indicator), 37, 3);
    near(Number(await rotationField(page).inputValue()), 37, 3);
    await expect(page.getByTestId("angle-indicator")).toHaveCount(0); // gone when the drag ends

    // typing an angle moves the building too (precision / accessibility path)
    await rotationField(page).fill("120");
    await expect(page.getByTestId("rotate-handle")).toBeVisible();
    const t = await page.locator("g.building2d").first().locator("g").first().getAttribute("transform");
    expect(t).toContain("rotate(120)");
  });

  test("RO-2 Shift snaps to 15 degrees, Ctrl to 90 degrees, and the Angle snap toggle snaps without a key", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const shift = await rotateWithHandle(page, "Building 1", 52, { shift: true });
    expect(parseFloat(shift)).toBe(45);
    expect(Number(await rotationField(page).inputValue())).toBe(45);

    await page.getByRole("button", { name: /Angle snap/ }).click();
    await expect(page.getByRole("button", { name: /Angle snap/ })).toHaveAttribute("aria-pressed", "true");
    const toggled = await rotateWithHandle(page, "Building 1", 98);
    expect(parseFloat(toggled) % 15).toBe(0);
    near(parseFloat(toggled), 105, 15);
  });

  test("RO-3 keyboard rotation fallback: [ and ] rotate by 15 degrees, toolbar buttons too", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    const c = await buildingCentre(page, "Building 1");
    await page.mouse.click(c.x, c.y);
    await page.keyboard.press("]");
    await page.keyboard.press("]");
    expect(Number(await rotationField(page).inputValue())).toBe(30);
    await page.keyboard.press("[");
    expect(Number(await rotationField(page).inputValue())).toBe(15);
    await page.getByRole("toolbar", { name: /Actions for/ }).getByRole("button", { name: /Rotate \+15/ }).click();
    expect(Number(await rotationField(page).inputValue())).toBe(30);
  });

  test("RO-4 collision and site checks use the rotated footprint", async ({ page }) => {
    await newPlanner(page, "Rotation checks", 120, 90);
    await addBuilding(page);
    // park a building right next to the left site edge: fits when upright ...
    await moveBuildingTo(page, "Building 1", 12, 45);
    await expect(chip(page)).toHaveCount(0);
    await expect(page.getByTestId("placement-notes")).toHaveCount(0);
    // ... but its rotated corners stick out of the site
    await rotationField(page).fill("45");
    await expect(page.getByTestId("placement-notes")).toContainText("outside the site boundary");
    await expect(chip(page)).toContainText("Invalid");
    // visual highlighting as well as text: the invalid hatch is drawn over the footprint
    await expect(page.locator("g.building2d polygon[fill='url(#invalid-hatch)']").first()).toBeVisible();
  });

  test("RO-5 overlapping buildings are errors, near buildings are only warnings", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page); // Building 1
    await addBuilding(page); // Building 2: click-to-add picks a free spot, so it starts without any problem
    await expect(chip(page)).toHaveCount(0);

    // drag Building 2 on top of Building 1: collision
    const one = await readCentre(page, "Building 1");
    await moveBuildingTo(page, "Building 2", one.x + 3, one.z);
    await expect(page.getByTestId("placement-notes")).toContainText("overlaps Building 1");
    await expect(chip(page)).toContainText("Invalid");

    await moveBuildingTo(page, "Building 2", one.x + 24 + 1, one.z); // 1 m gap (the tower is 24 m wide: two 9 m apartments around the 6 m core)
    await expect(page.getByTestId("placement-notes")).toContainText("less than 3 m from Building 1");
    await expect(chip(page)).toContainText("Warning");

    await moveBuildingTo(page, "Building 2", one.x + 24 + 7, one.z); // 7 m gap
    await expect(chip(page)).toHaveCount(0);
  });
});

test.describe("planner: apartment mix", () => {
  test("MX-1 two templates complement to 100%, values are clamped, no negatives", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await addToMix(page, "3 BHK Apartment");
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("100");
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("0");

    await percent(page, "2 BHK Apartment").fill("70");
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("30");
    await expect(mixStatus(page)).toContainText("Total 100%");

    await percent(page, "3 BHK Apartment").fill("45");
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("55");

    await percent(page, "2 BHK Apartment").fill("-20");
    await percent(page, "2 BHK Apartment").blur();
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("0");
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("100");

    await percent(page, "2 BHK Apartment").fill("150");
    await percent(page, "2 BHK Apartment").blur();
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("100");
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("0");
  });

  test("MX-2 three templates never rewrite other values; remaining / excess is explained", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await addToMix(page, "3 BHK Apartment");
    await percent(page, "2 BHK Apartment").fill("60");
    await addToMix(page, "4 BHK Apartment");
    await expect(percent(page, "4 BHK Apartment")).toHaveValue("0");
    await expect(mixStatus(page)).toContainText("Total 100%");

    await percent(page, "4 BHK Apartment").fill("10"); // 60 + 40 + 10
    await expect(mixStatus(page)).toContainText("Exceeds 100% by 10%");
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("60"); // untouched
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("40"); // untouched

    await percent(page, "4 BHK Apartment").fill("0");
    await percent(page, "3 BHK Apartment").fill("30");
    await expect(mixStatus(page)).toContainText("10% remaining");
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("60");

    // removing one recalculates the validation without redistributing
    await page.getByRole("button", { name: "Remove 4 BHK Apartment from the mix" }).click();
    await expect(mixStatus(page)).toContainText("10% remaining");
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("30");
    await expect(chip(page)).toContainText("Invalid");
  });

  test("MX-3 a mix that is not exactly 100% cannot be saved; fixing it allows saving", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await addToMix(page, "3 BHK Apartment");
    await addToMix(page, "4 BHK Apartment");
    await percent(page, "2 BHK Apartment").fill("50");
    await percent(page, "3 BHK Apartment").fill("30"); // total 80
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText(/must total exactly 100%/)).toBeVisible();
    await expect(page.getByTestId("save-status")).toContainText("Unsaved changes");

    await percent(page, "4 BHK Apartment").fill("20");
    await expect(mixStatus(page)).toContainText("Total 100%");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await expect(page.getByTestId("save-status")).toContainText("Saved");
  });
});

test.describe("planner: save, reopen, unsaved changes, 3D", () => {
  test("SV-1 save and reopen restores placement, rotation, floors, mix and site dimensions", async ({ page }) => {
    const id = await newPlanner(page, "Persist me", 120, 90);
    await addBuilding(page);
    await addToMix(page, "3 BHK Apartment");
    await percent(page, "2 BHK Apartment").fill("60");
    await page.getByLabel("Floors", { exact: true }).fill("8");
    await page.getByLabel("Floor height").fill("3.4");
    await rotationField(page).fill("33");
    await moveBuildingTo(page, "Building 1", 40, 30);
    const placed = await readCentre(page, "Building 1");
    // site size: deselect by clicking the empty canvas
    const box = await siteSvg(page).boundingBox();
    await page.mouse.click(box.x + 10, box.y + 10);
    await page.getByLabel("Width", { exact: true }).fill("130");
    await page.getByLabel("Length", { exact: true }).fill("100");

    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await expect(page.getByTestId("save-status")).toContainText("Saved");

    await page.reload();
    await expect(page.locator("g.building2d")).toHaveCount(1);
    await expect(page.getByLabel("Width", { exact: true })).toHaveValue("130");
    await expect(page.getByLabel("Length", { exact: true })).toHaveValue("100");
    const c = await buildingCentre(page, "Building 1");
    await page.mouse.click(c.x, c.y);
    await expect(rotationField(page)).toHaveValue("33");
    await expect(page.getByLabel("Floors", { exact: true })).toHaveValue("8");
    await expect(page.getByLabel("Floor height")).toHaveValue("3.4");
    await expect(percent(page, "2 BHK Apartment")).toHaveValue("60");
    await expect(percent(page, "3 BHK Apartment")).toHaveValue("40");
    const again = await readCentre(page, "Building 1");
    expect(again).toEqual(placed); // position restored exactly
    void id;
  });

  test("SV-2 leaving with unsaved changes warns (browser reload and in-app navigation)", async ({ page }) => {
    await newPlanner(page);
    await expect(page.getByTestId("save-status")).not.toContainText("Unsaved");
    await addBuilding(page);
    await expect(page.getByTestId("save-status")).toContainText("Unsaved changes");

    // in-app navigation is blocked with a dialog; "Stay" keeps the work
    await page.getByRole("link", { name: "Templates" }).click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Stay" }).click();
    await expect(page).toHaveURL(/\/site$/);
    await expect(page.locator("g.building2d")).toHaveCount(1);

    // the browser's own beforeunload prompt is armed
    const types = [];
    page.on("dialog", (d) => {
      types.push(d.type());
      d.dismiss();
    });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    const prevented = await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(true);

    // after saving there is nothing to warn about
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    const afterSave = await page.evaluate(() => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(afterSave).toBe(false);
    await page.getByRole("link", { name: "Templates" }).click();
    await expect(page).toHaveURL(/\/templates/);
  });

  test("SV-3 failed save keeps the changes and shows an error with a way to retry", async ({ page }) => {
    await newPlanner(page);
    await addBuilding(page);
    await page.route("**/api/projects/*/layout", (route) => route.abort("failed"));
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText(/Could not save|Cannot reach the server/).first()).toBeVisible();
    await expect(page.getByTestId("save-status")).toContainText("Save failed");
    await expect(page.locator("g.building2d")).toHaveCount(1);
    await page.unroute("**/api/projects/*/layout");
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
  });

  test("3D-1 the 3D view renders every building without console errors and returns to 2D", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/401|404|favicon|ERR_|Failed to load resource/.test(m.text()) && errors.push(m.text()));
    await newPlanner(page);
    await addBuilding(page);
    await rotationField(page).fill("25");
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.locator(".scene-container canvas")).toBeVisible();
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator("g.building2d")).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
