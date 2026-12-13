import { expect, test } from "@playwright/test";
import { LandingPage } from "./pages/LandingPage";
import { PRIMARY_RGB, getLoopColor, getMarkColor } from "./pages/BrandLogo";

test.describe("Landing page", () => {
  let landing: LandingPage;

  test.beforeEach(async ({ page }) => {
    landing = new LandingPage(page);
    await landing.goto();
  });

  test("loads with title and hero", async ({ page }) => {
    await expect(page).toHaveTitle(/opengradeloop/);
    await expect(landing.heading).toBeVisible();
    await expect(landing.navBrand).toBeVisible();
  });

  test("nav wordmark is one word with `loop` in primary #7C3AED", async () => {
    await expect(landing.navBrand).toBeVisible();

    const wordmark = landing.navBrand.locator("span").first();
    await expect(wordmark).toHaveText("opengradeloop");
    await expect(wordmark.locator("span")).toHaveText("loop");

    expect(await getLoopColor(landing.navBrand)).toBe(PRIMARY_RGB);
    // Nav logo mark is also primary.
    expect(await getMarkColor(landing.navBrand)).toBe(PRIMARY_RGB);
  });

  test("footer wordmark keeps `loop` and the mark in primary", async () => {
    await landing.footerBrand.scrollIntoViewIfNeeded();
    await expect(landing.footerBrand).toBeVisible();

    expect(await getLoopColor(landing.footerBrand)).toBe(PRIMARY_RGB);
    expect(await getMarkColor(landing.footerBrand)).toBe(PRIMARY_RGB);
  });

  test("nav links point at auth and app routes", async () => {
    await expect(landing.logInLink).toHaveAttribute("href", "/sign-in");
    await expect(landing.goToAppLink).toHaveAttribute("href", "/dashboard");
  });

  test("Sign in navigates to the sign-in page", async ({ page }) => {
    await landing.logInLink.click();
    await expect(page).toHaveURL(/\/sign-in(?:\?.*)?$/);
  });

  test("'See how it works' jumps to the how-it-works section", async ({ page }) => {
    await landing.howItWorksLink.click();
    await expect(page).toHaveURL(/#how-it-works$/);
    await expect(landing.howItWorksSection).toBeVisible();
  });
});

test.describe("Landing page (mobile viewport)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("brand and hero remain visible on a phone-sized viewport", async ({ page }) => {
    const landing = new LandingPage(page);
    await landing.goto();

    await expect(landing.navBrand).toBeVisible();
    await expect(landing.heading).toBeVisible();
    expect(await getLoopColor(landing.navBrand)).toBe(PRIMARY_RGB);
    expect(await getMarkColor(landing.navBrand)).toBe(PRIMARY_RGB);
  });
});
