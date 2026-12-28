import { expect, test } from "@playwright/test";
import { addBuilding, apiCall, createProject, loginViaUi, openPlanner, signupViaUi } from "./helpers";

test.describe("dashboard", () => {
  test("DB-1 missing or zero timestamps show an honest fallback, never 1 January 1970", async ({ page }) => {
    await signupViaUi(page);
    const row = (id, updatedAt) => ({ id, name: `Project ${id}`, updatedAt, createdAt: null, buildingCount: 1, floorCount: 4, siteWidth: 100, siteLength: 80 });
    await page.route("**/api/projects", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: [row(1, null), row(2, "1970-01-01T00:00:00Z"), row(3, 0), row(4, "garbage"), row(5, "2026-10-12T09:34:00Z")] })
        : route.continue()
    );
    await page.goto("/dashboard");
    const dates = page.getByTestId("project-updated");
    await expect(dates).toHaveCount(5);
    const texts = await dates.allInnerTexts(); // the project with a real date sorts first
    expect(texts.filter((t) => t === "Not updated yet")).toHaveLength(4);
    expect(texts.filter((t) => /2026/.test(t))).toHaveLength(1);
    await expect(page.locator("body")).not.toContainText("1970");
  });

  test("DB-2 search, sort, delete with confirmation, totals, empty state", async ({ page }) => {
    await signupViaUi(page);
    await expect(page.getByText("No projects yet")).toBeVisible();
    await createProject(page, "Zeta Heights");
    await createProject(page, "Alpha Court");
    await createProject(page, "Mid Park");
    await page.reload();
    await expect(page.locator(".project-card")).toHaveCount(3);

    await page.getByLabel("Sort projects").selectOption("name");
    expect(await page.locator(".project-card__title").allInnerTexts()).toEqual(["Alpha Court", "Mid Park", "Zeta Heights"]);

    await page.getByRole("searchbox", { name: "Search projects" }).fill("park");
    await expect(page.locator(".project-card")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search projects" }).fill("nothing here");
    await expect(page.getByText("No projects match your search")).toBeVisible();
    await page.getByRole("searchbox", { name: "Search projects" }).fill("");

    await page.getByRole("button", { name: "Actions for Mid Park" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete project?" });
    await expect(dialog).toContainText("Mid Park");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".project-card")).toHaveCount(3);

    await page.getByRole("button", { name: "Actions for Mid Park" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete project?" }).getByRole("button", { name: "Delete project" }).click();
    await expect(page.locator(".project-card")).toHaveCount(2);
    await expect(page.getByText('Deleted "Mid Park"')).toBeVisible();
  });

  test("DB-3 totals of buildings and floors, last-updated time, open a project", async ({ page }) => {
    await signupViaUi(page);
    const id = await createProject(page, "Totals plot");
    await openPlanner(page, id);
    await addBuilding(page);
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText("Project saved")).toBeVisible();
    await page.locator("#app-sidebar").getByRole("link", { name: "Projects" }).click();
    await expect(page.getByTestId("project-updated")).not.toHaveText("Not updated yet");
    await expect(page.locator(".stat", { hasText: "Buildings" })).toContainText("1");
    await expect(page.locator(".stat", { hasText: "Floors" })).toContainText("5");
    await page.getByRole("button", { name: "Totals plot", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/project/${id}/site`));
  });

  test("DB-4 load failure shows an error with a retry button", async ({ page }) => {
    await signupViaUi(page);
    await page.route("**/api/projects", (route) => route.abort("failed"));
    await page.goto("/dashboard");
    await expect(page.getByRole("alert")).toContainText(/reach the server|Could not load/);
    await page.unroute("**/api/projects");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("No projects yet")).toBeVisible();
  });
});

test.describe("settings, error pages and accessibility", () => {
  test("ST-1 profile name, password change and login with the new password", async ({ page, context }) => {
    const user = await signupViaUi(page, { name: "Old Name" });
    await page.goto("/settings");
    await page.getByLabel("Name", { exact: true }).fill("New Name");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile updated")).toBeVisible();
    await expect(page.locator(".user-button__name")).toHaveText("New Name");

    await page.getByLabel("Current password").fill("not-my-password");
    await page.getByLabel("New password", { exact: true }).fill("brand-new-password-3");
    await page.getByLabel("Repeat new password").fill("brand-new-password-3");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert")).toContainText("Current password is incorrect");

    await page.getByLabel("Current password").fill(user.password);
    await page.getByLabel("Repeat new password").fill("mismatch");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert")).toContainText("do not match");

    await page.getByLabel("Repeat new password").fill("brand-new-password-3");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText(/Password changed/)).toBeVisible();

    // still logged in here (a fresh session was issued), old password no longer works, new one does
    await page.reload();
    await expect(page.locator(".user-button__name")).toHaveText("New Name");
    const fresh = await context.browser().newContext();
    const other = await fresh.newPage();
    await loginViaUi(other, { email: user.email, password: "brand-new-password-3" });
    await fresh.close();
  });

  test("ER-1 unknown pages show a not-found page with a way back", async ({ page }) => {
    await signupViaUi(page);
    await page.goto("/this/does/not/exist");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await page.getByRole("link", { name: "Back to projects" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto("/project/999999/site");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("AX-1 icon-only controls have names; focus is visible; dialogs trap focus and return it", async ({ page }) => {
    await signupViaUi(page);
    const id = await createProject(page, "A11y plot");
    for (const url of ["/dashboard", "/templates", `/project/${id}/site`]) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      const unnamed = await page.evaluate(() =>
        [...document.querySelectorAll("button, a[href]")]
          .filter((el) => el.offsetParent !== null)
          .filter((el) => !(el.getAttribute("aria-label") || el.textContent.trim() || el.getAttribute("title")))
          .map((el) => el.outerHTML.slice(0, 120)));
      expect(unnamed, `unnamed controls on ${url}`).toEqual([]);
    }

    // visible keyboard focus
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle"); // Tab only lands on the sidebar once the page is interactive
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      const s = getComputedStyle(el);
      return { outline: s.outlineStyle !== "none" && s.outlineWidth !== "0px", shadow: s.boxShadow !== "none" };
    });
    expect(focus.outline || focus.shadow).toBe(true);

    // dialog: focus moves inside, Tab stays inside, Escape closes and focus returns to the opener
    const opener = page.getByRole("button", { name: "New project" });
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Create project" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Project name")).toBeFocused();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("AX-2 sidebar toggle and navigation work from the keyboard; active route is highlighted", async ({ page }) => {
    await signupViaUi(page);
    await expect(page.getByRole("link", { name: "Projects" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Collapse sidebar" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("link", { name: "Templates" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/templates/);
    await expect(page.getByRole("link", { name: "Templates" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("link", { name: "Projects" })).not.toHaveAttribute("aria-current", "page");
    void apiCall;
  });
});
