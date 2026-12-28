import { expect, test } from "@playwright/test";
import { API, ORIGIN, addBuilding, apiCall, createProject, makePlanPng, openPlanner, signupViaUi } from "./helpers";
import { dialog, fillDetails, wizardBack, wizardNext } from "./wizard-helpers";

// 1x1 transparent PNG for plain image-upload tests
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function bulkCreate(page, count, prefix = "Bulk E2E") {
  const me = await (await page.request.get(`${API}/auth/me`, { headers: { Origin: ORIGIN } })).json();
  const make = (i) =>
    page.request.post(`${API}/templates`, {
      headers: { Origin: ORIGIN, "X-CSRF-Token": me.csrfToken, "Content-Type": "application/json" },
      data: { name: `${prefix} ${i}`, type: ["2 BHK", "3 BHK", "4 BHK"][i % 3], bedrooms: 2 + (i % 3), bathrooms: 2, width: 9, length: 9, floorHeight: 3, color: "#8fa8e8", maxFloors: 20 },
    });
  for (let start = 0; start < count; start += 25) {
    const batch = await Promise.all(Array.from({ length: Math.min(25, count - start) }, (_, k) => make(start + k)));
    batch.forEach((r) => expect(r.status()).toBe(200));
  }
}

test.describe("templates page", () => {
  test("TP-1 search and New template share ONE row at roughly 80:20 on desktop and stack on mobile", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    const search = page.getByRole("searchbox", { name: "Search templates" });
    const create = page.getByRole("button", { name: "New template" });
    await expect(search).toBeVisible();
    const s = await search.boundingBox();
    const c = await create.boundingBox();
    expect(Math.abs(s.y - c.y)).toBeLessThan(6); // same row
    const ratio = s.width / c.width;
    expect(ratio).toBeGreaterThan(3); // ~4:1 (80:20), allowing for the input's padding
    expect(ratio).toBeLessThan(5.5);
    expect(c.width).toBeGreaterThanOrEqual(149); // sensible minimum

    await page.setViewportSize({ width: 390, height: 800 });
    const s2 = await search.boundingBox();
    const c2 = await create.boundingBox();
    expect(c2.y).toBeGreaterThan(s2.y + s2.height - 2); // stacked below
    expect(c2.width).toBeGreaterThan(300);
  });

  test("TP-2 filters, search and cards: name, bedrooms/bathrooms, area, dimensions, identical image boxes", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    const cards = page.locator(".template-card");
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toContainText("bed");
    await expect(cards.first()).toContainText("bath");
    await expect(cards.first()).toContainText("m²");
    await expect(cards.first()).toContainText("×");

    for (const label of ["All", "2 BHK", "3 BHK", "4 BHK"]) await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "3 BHK", exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("3 BHK");
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(cards).toHaveCount(3);

    await page.getByRole("searchbox", { name: "Search templates" }).fill("4 bhk");
    await expect(cards).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search templates" }).fill("zzz-nothing");
    await expect(page.getByText("No templates match")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search templates" }).fill("");
    await expect(cards).toHaveCount(3);

    // consistent image aspect ratio and card height
    const images = await page.locator(".template-card__image").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    expect(new Set(images.map((i) => i.join("x"))).size).toBe(1);
    const heights = await cards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size).toBe(1);

    // clicking opens a preview with details
    await cards.first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Bedrooms");
    await expect(dialog).toContainText("Dimensions");
    await expect(dialog.locator("img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("TP-3 new template: five-step blocking modal, no premature Create button, rectangle path, then edit and delete", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    const trigger = page.getByRole("button", { name: "New template" });
    await trigger.click();
    const d = dialog(page);
    await expect(d.getByText("Step 1 of 5")).toBeVisible();

    // step 1 offers "Next: Floor plan" and NOT "Create template"
    await expect(wizardNext(page)).toHaveText("Next: Floor plan");
    await expect(page.getByRole("button", { name: /Create template|Save template/ })).toHaveCount(0);
    for (const label of ["Details", "Upload image", "Detect / trace", "Review & rooms", "Confirm & save"]) await expect(page.getByTestId("wizard-steps")).toContainText(label);

    // validation is inline and per step
    await wizardNext(page).click();
    await expect(d.getByText("Give the template a name.")).toBeVisible();
    await expect(d.getByText("Step 1 of 5")).toBeVisible();

    // the page behind is blocked: pointer and keyboard
    await expect(page.locator("#root")).toHaveAttribute("inert", "");
    await page.mouse.click(20, 400); // the backdrop: clicking it must not close or reach the page behind
    await expect(d).toBeVisible();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await d.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }

    await fillDetails(page, { name: "E2E Studio", type: "Studio", bedrooms: 1, bathrooms: 1 });
    await wizardNext(page).click();
    await expect(d.getByText("Step 2 of 5")).toBeVisible();

    // wrong file type / oversized file are refused with a clear message
    await d.locator('.dropzone input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(d.getByText("Only PNG, JPEG or WebP images are supported.")).toBeVisible();
    await d.locator('.dropzone input[type="file"]').setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(9 * 1024 * 1024) });
    await expect(d.getByText(/The limit is 8 MB/)).toBeVisible();
    await d.locator('.dropzone input[type="file"]').setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: PIXEL });
    await expect(d.getByText("Image uploaded")).toBeVisible();
    await wizardNext(page).click();
    await expect(d.getByText("Step 3 of 5")).toBeVisible();

    // "Detect footprint from image" is already selected and ran on its own (this 1-pixel image has nothing to find);
    // Next explains what to do. There is no separate "set scale" step anywhere
    await expect(page.getByTestId("detect-footprint")).toHaveAttribute("aria-pressed", "true");
    await expect(d.getByText("Detection failed")).toBeVisible();
    await wizardNext(page).click();
    await expect(d.getByText(/no outline yet/i).first()).toBeVisible();
    await expect(page.getByText(/set scale/i)).toHaveCount(0);
    await page.getByTestId("use-rectangle").click();
    await page.getByTestId("rect-width").fill("6");
    await page.getByTestId("rect-length").fill("7");

    // Back / Next keep what was typed
    await wizardBack(page).click();
    await expect(d.getByText("Step 2 of 5")).toBeVisible();
    await expect(d.getByText("Image uploaded")).toBeVisible();
    await wizardBack(page).click();
    await expect(d.getByLabel("Name", { exact: true })).toHaveValue("E2E Studio");
    await wizardNext(page).click();
    await wizardNext(page).click();
    await expect(page.getByTestId("rect-width")).toHaveValue("6");
    await wizardNext(page).click(); // a rectangle has nothing to review: straight to the confirmation
    await expect(d.getByText("Step 5 of 5")).toBeVisible();
    await expect(page.getByTestId("confirm-summary")).toContainText("6.00 × 7.00 m");
    await expect(page.getByTestId("wizard-save")).toHaveText("Save template");
    await page.getByTestId("wizard-save").click();
    await expect(page.getByText('Template "E2E Studio" saved')).toBeVisible();
    await expect(trigger).toBeFocused(); // focus returns to the opener

    const card = page.locator(".template-card", { hasText: "E2E Studio" });
    await expect(card).toContainText("42 m²");
    await expect.poll(() => card.locator("img").evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    const src = await card.locator("img").getAttribute("src");
    expect(src).toMatch(/\/api\/files\/[0-9a-f-]{36}\.png$/); // a file in storage, not embedded in the record

    // edit
    await card.click();
    await page.getByRole("button", { name: "Edit" }).click();
    await dialog(page).getByLabel("Name", { exact: true }).fill("E2E Studio XL");
    await wizardNext(page).click();
    await wizardNext(page).click();
    await wizardNext(page).click(); // rectangle template: detect step -> confirm
    await page.getByTestId("wizard-save").click();
    await expect(page.locator(".template-card", { hasText: "E2E Studio XL" })).toBeVisible();

    // delete with confirmation
    await page.locator(".template-card", { hasText: "E2E Studio XL" }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete template?" }).getByRole("button", { name: "Delete template" }).click();
    await expect(page.locator(".template-card", { hasText: "E2E Studio XL" })).toHaveCount(0);
  });

  test("TP-3b closing the wizard after typing asks before discarding; an untouched wizard just closes", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/templates");
    const trigger = page.getByRole("button", { name: "New template" });
    await trigger.click();
    await page.keyboard.press("Escape"); // nothing typed: closes at once
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await fillDetails(page, { name: "Half done" });
    await page.keyboard.press("Escape");
    const confirm = page.getByRole("dialog", { name: "Discard this template?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog(page).getByLabel("Name", { exact: true })).toHaveValue("Half done");
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog", { name: "Discard this template?" }).getByRole("button", { name: "Discard" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".template-card", { hasText: "Half done" })).toHaveCount(0);
  });

  test("TP-4 a picture that fails to load falls back to the drawn floor plan, or a clear placeholder", async ({ page }) => {
    await signupViaUi(page);
    await page.route("**/templates/2bhk.svg", (route) => route.abort());
    await page.goto("/templates");
    // built-in templates carry real geometry: when the picture is missing the plan is drawn from it
    const card = page.locator(".template-card", { hasText: "2 BHK Apartment" });
    await expect(card.locator('svg[aria-label="Floor plan outline"]')).toBeVisible();
    await expect(card.locator("img")).toHaveCount(0);

    // a rectangle-only template with a broken image shows an explicit "failed" state, not a broken-image icon
    const created = await apiCall(page, "POST", "/templates", { name: "No plan", type: "Studio", bedrooms: 1, bathrooms: 1, width: 6, length: 7, floorHeight: 3, color: "#aabbcc", maxFloors: 10, floorPlanImage: "/templates/missing-one.svg" });
    expect(created.status()).toBe(200);
    await page.route("**/templates/missing-one.svg", (route) => route.abort());
    await page.reload();
    await expect(page.locator(".template-card", { hasText: "No plan" }).getByText("Image failed to load")).toBeAttached();
  });

  test("TP-5 1,100 templates: server paging, search and filter stay fast and never render every image", async ({ page }) => {
    test.setTimeout(240_000);
    await signupViaUi(page);
    await bulkCreate(page, 1100);

    const started = Date.now();
    await page.goto("/templates");
    await expect(page.locator(".template-card")).toHaveCount(24);
    expect(Date.now() - started).toBeLessThan(6000);
    await expect(page.getByText(/Page 1 of \d+ · 11\d\d templates/)).toBeVisible();
    expect(await page.locator("img").count()).toBeLessThanOrEqual(30); // one page of cards only

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    await page.getByRole("searchbox", { name: "Search templates" }).fill("Bulk E2E 777");
    await expect(page.locator(".template-card")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search templates" }).fill("bulk e2e");
    await page.getByRole("button", { name: "4 BHK", exact: true }).click();
    await expect(page.getByText(/Page 1 of \d+ · 3\d\d templates/)).toBeVisible();

    // the planner picks templates from a searchable dialog that pages with "Load more"
    const id = await createProject(page, "Big library");
    await openPlanner(page, id);
    await page.getByRole("button", { name: "Add Tower" }).click();
    await page.getByRole("button", { name: "Change 2 BHK Apartment to another template" }).click();
    const chooser = page.getByRole("dialog");
    await expect(chooser.getByTestId("chooser-row")).toHaveCount(19); // 20 per page minus the template already in the mix
    await chooser.getByRole("button", { name: "Load more" }).click();
    await expect(chooser.getByTestId("chooser-row")).toHaveCount(39);
    // the planner's left panel has no thumbnails or pictures at all
    await page.keyboard.press("Escape");
    await expect(page.locator(".library-panel img")).toHaveCount(0);
    await expect(page.locator(".picker__thumb")).toHaveCount(0);
  });
});
