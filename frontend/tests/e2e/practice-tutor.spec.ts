import { expect, test } from "@playwright/test";

const emptyMastery = {
  status: 200,
  contentType: "application/json",
  body: JSON.stringify({ data: [] }),
};

test("practice error shows the backend message and disappears after 15 seconds", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/assessments/generate", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "NOT_FOUND", message: "User not found" },
      }),
    }),
  );

  await page.goto("/assess", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Generate 5 questions" }).click();

  await expect(page.getByText("User not found")).toBeVisible();
  await page.clock.fastForward(15_000);
  await expect(page.getByText("User not found")).toBeHidden();
});

test("tutor restores history after navigation and renders math without dollar delimiters", async ({
  page,
}) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { role: "user", content: "Help me solve for x" },
        {
          role: "assistant",
          content:
            "Let's isolate $x$. What remains if we subtract 2 from both sides of $x + 2 = 5$?",
        },
      ]),
    }),
  );

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });

  await expect(page.getByText("Help me solve for x")).toBeVisible();
  await expect(page.locator(".katex").first()).toBeVisible();
  await expect(page.getByText("Start with the step you are stuck on")).toBeHidden();

  const assistantText = await page.getByText(/Let's isolate/).innerText();
  expect(assistantText).not.toContain("$");

  await page.getByRole("link", { name: "Mastery" }).click();
  await page.getByRole("link", { name: "Tutor" }).click();

  await expect(page.getByText("Help me solve for x")).toBeVisible();
  await expect(page.getByText("Start with the step you are stuck on")).toBeHidden();
});
