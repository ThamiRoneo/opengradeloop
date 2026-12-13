import type { Locator } from "@playwright/test";

/** `--color-accent` from src/app/globals.css (#7C3AED). */
export const PRIMARY_RGB = "rgb(124, 58, 237)";
/** `--color-ink` from src/app/globals.css (#14171C). */
export const FOREGROUND_RGB = "rgb(20, 23, 28)";

/**
 * Computed color of the wordmark's `loop` span inside a BrandLogo link.
 * Structure: <a><svg/><span>opengrade<span class="text-primary">loop</span></span></a>
 */
export async function getLoopColor(brand: Locator): Promise<string> {
  return brand.locator("span > span").evaluate((el) => getComputedStyle(el).color);
}

/**
 * Computed color of the BrandLogo mark (svg). The mark paints with
 * `currentColor`, so this resolves to the svg's own text color.
 */
export async function getMarkColor(brand: Locator): Promise<string> {
  return brand.locator("svg").evaluate((el) => getComputedStyle(el).color);
}
