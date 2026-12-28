import { test } from "@playwright/test";
import { addBuilding, apiCall, createProject, makePlanPng, openPlanner, signupViaUi } from "./helpers";
import { dialog, reachReview, wizardNext } from "./wizard-helpers";

// Visual smoke pass: no assertions, it only writes screenshots to e2e/screenshots so the screens can be eyeballed.
// Run: npx playwright test e2e/visual.spec.js
const shot = (page, name) => page.screenshot({ path: `e2e/screenshots/${name}.png` });

test("screenshots of the main screens", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/login");
  await shot(page, "01-login");
  await signupViaUi(page, { name: "Visual Tester" });
  const id = await createProject(page, "Riverside Plot", 120, 90);
  await page.goto("/dashboard");
  await shot(page, "02-dashboard");

  await page.goto("/templates");
  await page.locator(".template-card").first().waitFor();
  await shot(page, "03-templates");

  // wizard
  await page.getByRole("button", { name: "New template" }).click();
  await shot(page, "04-wizard-details");
  await page.keyboard.press("Escape");
  const png = await makePlanPng(page, "L");
  await reachReview(page, png, { name: "Visual unit", type: "3 BHK" });
  await dialog(page).getByLabel("Real width", { exact: true }).fill("12.8");
  await page.locator(".rw__room").first().click();
  await dialog(page).getByLabel("Room type").selectOption("BEDROOM");
  await shot(page, "05-wizard-review");
  await wizardNext(page).click();
  await page.waitForTimeout(1200);
  await shot(page, "06-wizard-confirm");
  await page.getByTestId("wizard-save").click();
  await page.locator(".template-card", { hasText: "Visual unit" }).waitFor();

  await openPlanner(page, id);
  await shot(page, "07-planner-empty");
  await addBuilding(page, "Visual unit");
  await page.locator('.palette__item[data-kind="parking"]').click();
  await page.locator('.palette__item[data-kind="basement"]').click();
  await shot(page, "08-planner-2d");
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await shot(page, "09-planner-room-labels");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.waitForTimeout(1500);
  await shot(page, "10-planner-3d");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.waitForTimeout(500);
  await shot(page, "11-planner-mobile");
  void [addBuilding, apiCall];
});
