import { expect } from "@playwright/test";

// ---- template wizard helpers ----------------------------------------------------------------------------------------
export const dialog = (page) => page.getByRole("dialog");
export const wizardNext = (page) => page.getByTestId("wizard-next");
export const wizardBack = (page) => page.getByTestId("wizard-back");

export async function openWizard(page) {
  await page.getByRole("button", { name: "New template" }).click();
  await dialog(page).getByText("Step 1 of 5").waitFor();
}

export async function fillDetails(page, { name = "E2E unit", type = "3 BHK", bedrooms = 3, bathrooms = 2 } = {}) {
  const d = dialog(page);
  await d.getByLabel("Name", { exact: true }).fill(name);
  await d.getByLabel("Category", { exact: true }).fill(type);
  await d.getByLabel("Bedrooms", { exact: true }).fill(String(bedrooms));
  await d.getByLabel("Bathrooms", { exact: true }).fill(String(bathrooms));
}

/** Details -> Upload image -> (uploads `png`) -> Detect step. */
export async function uploadAndContinue(page, png) {
  await wizardNext(page).click(); // Next: Floor plan
  await dialog(page).getByText("Step 2 of 5").waitFor();
  await dialog(page).locator('.dropzone input[type="file"]').setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: png });
  await dialog(page).getByText("Image uploaded").waitFor();
  await wizardNext(page).click(); // Next: Detect footprint
  await dialog(page).getByText("Step 3 of 5").waitFor();
}

/** Runs the whole wizard for an L-shaped drawn plan up to the review step and returns. */
export async function reachReview(page, png, details) {
  await openWizard(page);
  await fillDetails(page, details);
  await uploadAndContinue(page, png);
  await page.getByTestId("detect-footprint").click();
  await expect(dialog(page).getByText(/Draft detected|Low confidence/)).toBeVisible();
  await wizardNext(page).click();
  await dialog(page).getByText("Step 4 of 5").waitFor();
}

export const workspace = (page) => page.locator(".rw");
