import { expect, test } from "@playwright/test";
import {
  PRIMARY_RGB,
  getLoopColor,
  getMarkColor,
} from "./pages/BrandLogo";

test.describe("App shell (sidebar rail)", () => {
  test("rail wordmark has `loop` in primary and mark in primary", async ({ page }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

    // DemoGate shows "Preparing demo data…" until the demo-token fetch
    // settles (it resolves even when the backend is unavailable), after
    // which the rail renders. Scope to aside: the footer also links
    // to the overview.
    const dashboardLink = page.locator("aside").getByRole("link", { name: "Overview" });
    await expect(dashboardLink).toBeVisible();

    const railBrand = page.locator('aside a[href="/"]').first();
    await expect(railBrand).toBeVisible();
    await expect(railBrand.locator("span").first()).toHaveText("opengradeloop");

    expect(await getLoopColor(railBrand)).toBe(PRIMARY_RGB);
    expect(await getMarkColor(railBrand)).toBe(PRIMARY_RGB);
  });

  test("rail nav links point at app routes", async ({ page }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(
      page.locator("aside").getByRole("link", { name: "Overview" }),
    ).toBeVisible();

    const rail = page.locator("aside nav");
    await expect(rail.getByRole("link", { name: "Submit work" })).toHaveAttribute("href", "/submit");
    await expect(rail.getByRole("link", { name: "Mastery" })).toHaveAttribute("href", "/mastery");
    await expect(rail.getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/assess");
    await expect(rail.getByRole("link", { name: "Tutor" })).toHaveAttribute("href", "/tutor");
  });
});
