import { expect, test } from "@playwright/test";

test("preserves homepage and Goa video and exposes travel navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner").locator(".brand")).toContainText("tripora");
  await page.getByText("Travel tools", { exact: true }).click();
  await page.getByRole("link", { name: "Search travel" }).click();
  await expect(page.getByRole("heading", { name: "Flights" })).toBeVisible();
  await page.goto("/destinations/goa");
  await expect(page.locator("video source")).toHaveAttribute("src", /goa_video/);
});

test("login validates the form, restores the destination, and logout gates it again", async ({ page }) => {
  const user = { id: "1", name: "Asha", email: "asha@example.com", role: "user" };
  await page.route("http://localhost:5000/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const response = path === "/api/auth/login" ? { token: "stub-token", user } :
      path === "/api/auth/me" ? { user } : { items: [] };
    await route.fulfill({ json: response });
  });
  await page.goto("/dashboard");
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Sign in to Tripora" }).click();
  await expect(dialog.getByLabel("Email address")).toBeFocused();
  await dialog.getByLabel("Email address").fill("asha@example.com");
  await dialog.getByLabel("Password").fill("valid-password");
  await dialog.getByRole("button", { name: "Sign in to Tripora" }).click();
  await expect(page.getByRole("heading", { name: "My trips" })).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Administrator access required" })).toBeVisible();
  await page.locator(".nav-auth-link").click();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
});

test("demo hotel search renders returned inventory and requires login before booking", async ({ page }) => {
  await page.route("**/api/travel/search/hotel", async route => {
    expect(route.request().postDataJSON()).toMatchObject({ destination: "Goa", people: "1" });
    await route.fulfill({ json: { items: [{ quote: "quote", label: "Demo Garden Inn", destination: "Goa", start: "2099-04-10", end: "2099-04-11", people: 1, amount: 210000, details: "Wi-Fi" }] } });
  });
  await page.goto("/search/hotel");
  await page.getByRole("button", { name: "Search hotels" }).click();
  await expect(page.getByLabel("Destination", { exact: true })).toBeFocused();
  await page.getByLabel("Destination", { exact: true }).fill("Goa");
  await page.getByLabel("Check-in").fill("2099-04-10");
  await page.getByLabel("Check-out").fill("2099-04-11");
  await page.getByRole("button", { name: "Search hotels" }).click();
  await expect(page.getByRole("heading", { name: "Demo Garden Inn" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in to book" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

