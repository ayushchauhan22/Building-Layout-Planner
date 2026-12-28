import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { API, ORIGIN, PASSWORD, apiCall, createProject, loginViaUi, signupViaUi, uniqueEmail } from "./helpers";

test.describe("authentication and session security", () => {
  test("AUTH-1 session lives in an HttpOnly SameSite cookie and nothing is stored in the browser", async ({ page, context }) => {
    await signupViaUi(page);

    const storage = await page.evaluate(() => ({
      local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie,
    }));
    // no token / user / session detail in localStorage or sessionStorage (UI preferences such as the sidebar are fine)
    expect(storage.local.filter((k) => /token|user|auth|session|jwt/i.test(k))).toEqual([]);
    expect(storage.session).toEqual([]);
    expect(storage.cookie).not.toMatch(/BP_SESSION/); // JavaScript cannot read the session cookie

    const cookie = (await context.cookies()).find((c) => c.name === "BP_SESSION");
    expect(cookie).toBeTruthy();
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("Lax");
    expect(cookie.path).toBe("/api");
    expect(cookie.expires).toBeGreaterThan(Date.now() / 1000);
  });

  test("AUTH-2 reload keeps the session; protected pages redirect to login when logged out", async ({ page, context }) => {
    await signupViaUi(page);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();

    const anon = await context.browser().newContext();
    const anonPage = await anon.newPage();
    await anonPage.goto(`${ORIGIN}/dashboard`);
    await expect(anonPage).toHaveURL(/\/login/);
    await anon.close();
  });

  test("AUTH-3 logout invalidates the server session and expires the cookie", async ({ page, context }) => {
    await signupViaUi(page);
    const before = (await context.cookies()).find((c) => c.name === "BP_SESSION").value;

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login/);
    expect((await context.cookies()).find((c) => c.name === "BP_SESSION")).toBeUndefined();

    // the old cookie value is dead on the server too
    const replay = await page.request.get(`${API}/projects`, { headers: { Cookie: `BP_SESSION=${before}`, Origin: ORIGIN } });
    expect(replay.status()).toBe(401);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("AUTH-4 a session ended elsewhere sends the user to login with a clear message", async ({ page, browser }) => {
    const user = await signupViaUi(page);

    // the same user changes the password in another browser: all other sessions are dropped
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginViaUi(otherPage, user);
    const response = await apiCall(otherPage, "PUT", "/auth/password", { currentPassword: PASSWORD, newPassword: "a-different-password-2" });
    expect(response.status()).toBe(200);
    await other.close();

    await page.getByRole("link", { name: "Templates" }).click(); // any request now gets 401
    await page.getByRole("button", { name: "New template" }).waitFor({ state: "hidden" }).catch(() => {});
    await expect(page).toHaveURL(/\/login\?expired=1/);
    await expect(page.getByText("Your session has ended")).toBeVisible();
  });

  test("AUTH-5 another user cannot open or change my project (IDs in the URL or API)", async ({ page, browser }) => {
    await signupViaUi(page);
    const projectId = await createProject(page, "Alice private plot");

    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signupViaUi(bob);

    const read = await apiCall(bob, "GET", `/projects/${projectId}`);
    expect(read.status()).toBe(404);
    const write = await apiCall(bob, "PUT", `/projects/${projectId}/layout`, { siteWidth: 50, siteLength: 50, buildings: [] });
    expect(write.status()).toBe(404);
    const del = await apiCall(bob, "DELETE", `/projects/${projectId}`);
    expect(del.status()).toBe(404);

    await bob.goto(`/project/${projectId}/site`);
    await expect(bob.getByText("Page not found")).toBeVisible();
    await expect(bob.getByText("Alice private plot")).toHaveCount(0);
    await bobContext.close();

    // still there for Alice
    await page.goto("/dashboard");
    await expect(page.getByText("Alice private plot")).toBeVisible();
  });

  test("AUTH-6 CSRF: a state-changing call without the token or from another origin is refused", async ({ page }) => {
    await signupViaUi(page);
    const noToken = await page.request.post(`${API}/projects`, {
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      data: { name: "x", siteWidth: 100, siteLength: 100 },
    });
    expect(noToken.status()).toBe(403);
    expect((await noToken.json()).code).toBe("CSRF_INVALID");

    const me = await (await page.request.get(`${API}/auth/me`, { headers: { Origin: ORIGIN } })).json();
    const evil = await page.request.post(`${API}/projects`, {
      headers: { Origin: "https://evil.example", "X-CSRF-Token": me.csrfToken, "Content-Type": "application/json" },
      data: { name: "x", siteWidth: 100, siteLength: 100 },
    });
    expect(evil.status()).toBe(403);
  });

  test("AUTH-7 CORS: only the frontend origin gets credentialed access", async ({ page }) => {
    const ok = await page.request.fetch(`${API}/projects`, {
      method: "OPTIONS",
      headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-csrf-token" },
    });
    expect(ok.headers()["access-control-allow-origin"]).toBe(ORIGIN);
    expect(ok.headers()["access-control-allow-credentials"]).toBe("true");
    const bad = await page.request.fetch(`${API}/projects`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
    });
    expect(bad.status()).toBe(403);
  });

  test("AUTH-8 wrong password shows an error and short passwords are refused at signup", async ({ page }) => {
    const user = await signupViaUi(page);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Log out" }).click();

    await page.goto("/login");
    await page.getByLabel("Email").fill(user.email);
    await page.getByLabel("Password").fill("definitely-wrong-1");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("alert")).toContainText("Invalid email or password");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/signup");
    await page.getByLabel("Name").fill("Short");
    await page.getByLabel("Email").fill(uniqueEmail());
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/signup/); // blocked by validation, no account created
  });

  test("AUTH-9 forgot / reset password: generic answer, one-time link, new password works, old sessions end", async ({ page, browser }) => {
    const user = await signupViaUi(page);
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginViaUi(otherPage, user); // a second session that must die when the password is reset

    const anon = await browser.newContext();
    const visitor = await anon.newPage();
    await visitor.goto("/login");
    await visitor.getByRole("link", { name: "Forgot your password?" }).click();

    // an unknown address gets exactly the same answer as a known one
    await visitor.getByLabel("Email").fill("nobody-at-all@example.com");
    await visitor.getByRole("button", { name: "Send reset link" }).click();
    await expect(visitor.getByText(/If an account exists/)).toBeVisible();

    await visitor.goto("/forgot-password");
    await visitor.getByLabel("Email").fill(user.email);
    await visitor.getByRole("button", { name: "Send reset link" }).click();
    await expect(visitor.getByText(/If an account exists/)).toBeVisible();

    // local development delivers the mail to a file instead of an SMTP server
    const outbox = path.resolve("..", "backend", "uploads-e2e", "dev-outbox");
    await expect.poll(() => fs.existsSync(outbox) && fs.readdirSync(outbox).length > 0).toBe(true);
    const mail = fs.readdirSync(outbox).sort().map((f) => fs.readFileSync(path.join(outbox, f), "utf8")).filter((t) => t.startsWith(`To: ${user.email}`)).pop();
    const link = mail.match(/http:\/\/localhost:\d+\/reset-password\?token=[\w-]+/)[0];

    await visitor.goto(link);
    await visitor.getByLabel("New password", { exact: true }).fill("reset-password-4");
    await visitor.getByLabel("Repeat new password").fill("reset-password-5");
    await visitor.getByRole("button", { name: "Set new password" }).click();
    await expect(visitor.getByText("do not match")).toBeVisible();
    await visitor.getByLabel("Repeat new password").fill("reset-password-4");
    await visitor.getByRole("button", { name: "Set new password" }).click();
    await expect(visitor).toHaveURL(/\/login\?reset=1/);
    await expect(visitor.getByText("Your password was changed")).toBeVisible();
    await loginViaUi(visitor, { email: user.email, password: "reset-password-4" });

    // the link is one-time; the earlier session on the other browser is gone
    const again = await anon.newPage();
    await again.goto(link);
    await again.getByLabel("New password", { exact: true }).fill("reset-password-6");
    await again.getByLabel("Repeat new password").fill("reset-password-6");
    await again.getByRole("button", { name: "Set new password" }).click();
    await expect(again.getByRole("alert")).toContainText("invalid or has expired");
    await otherPage.reload();
    await expect(otherPage).toHaveURL(/\/login/);
    await other.close();
    await anon.close();
  });
});
