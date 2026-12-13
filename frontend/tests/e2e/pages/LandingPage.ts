import type { Locator, Page } from "@playwright/test";

export class LandingPage {
  readonly page: Page;  readonly navBrand: Locator;
  readonly footerBrand: Locator;
  readonly heading: Locator;
  readonly logInLink: Locator;
  readonly goToAppLink: Locator;
  readonly howItWorksLink: Locator;
  readonly howItWorksSection: Locator;

  constructor(page: Page) {
    this.page = page;
    this.navBrand = page.locator('header a[href="/"]').first();
    this.footerBrand = page.locator('footer a[href="/"]').first();
    this.heading = page.getByRole("heading", {
      name: "Every answer marked. Every gap named.",
    });
    this.logInLink = page.locator("nav").getByRole("link", { name: "Sign in" });
    this.goToAppLink = page.locator("nav").getByRole("link", { name: "Open the app" });
    this.howItWorksLink = page.getByRole("link", { name: "See how it works" });
    this.howItWorksSection = page.locator("#how-it-works");
  }

  async goto() {
    // domcontentloaded, not load: Clerk's external JS can delay `load`.
    await this.page.goto("/", { waitUntil: "domcontentloaded" });
  }
}
