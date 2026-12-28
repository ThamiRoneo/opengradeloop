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

test("practice submit refreshes mastery topics", async ({ page }) => {
  let masteryCalls = 0;
  await page.route("**/api/v1/mastery/**", async (route) => {
    masteryCalls += 1;
    await route.fulfill(
      masteryCalls === 1
        ? emptyMastery
        : {
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              data: [
                {
                  topic_id: "topic-fractions",
                  topic: "fractions",
                  score: 1,
                  attempts: 1,
                },
              ],
            }),
          },
    );
  });
  await page.route("**/api/v1/assessments/generate", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        assessment_id: "assessment-1",
        items: [
          { id: "q1", question_text: "What is 1 + 1?", choices: ["2", "3"] },
        ],
      }),
    }),
  );
  await page.route("**/api/v1/assessments/assessment-1/submit", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        score: 1,
        total: 1,
        percentage: 1,
        results: [
          {
            item_id: "q1",
            topic_id: "topic-fractions",
            correct: true,
            correct_answer: "2",
          },
        ],
        mastery_updates: [{ topic_id: "topic-fractions", score: 1, attempts: 1 }],
      }),
    }),
  );

  await page.goto("/assess", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Generate 5 questions" }).click();
  await page.getByText("2", { exact: true }).click();
  await page.getByRole("button", { name: "Check answers" }).click();

  await expect(page.getByText(/100% correct/)).toBeVisible();
  await expect.poll(() => masteryCalls).toBeGreaterThanOrEqual(2);
});

test("tutor renders visual demonstrations from structured specs", async ({ page }) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { role: "user", content: "Help me solve for x" },
        {
          role: "assistant",
          content: "Let's balance both sides together.",
          visual: {
            type: "steps",
            steps: [
              {
                label: "Subtract 2",
                expression: "3/4 x + 2 = 8",
                note: "What remains on the left?",
              },
              {
                label: "Divide by 3/4",
                expression: "3/4 x = 6",
                note: "What do you get?",
              },
            ],
          },
        },
        { role: "user", content: "What is three quarters?" },
        {
          role: "assistant",
          content: "Three of the four equal parts:",
          visual: { type: "fraction", numerator: 3, denominator: 4 },
        },
        { role: "user", content: "Graph y = 2x + 1" },
        {
          role: "assistant",
          content: "Notice where it crosses the y-axis:",
          visual: {
            type: "graph",
            kind: "linear",
            m: 2,
            c: 1,
            x_min: -5,
            x_max: 5,
            points: [{ x: 0, y: 1, label: "(0, 1)" }],
          },
        },
        { role: "user", content: "What is 25 percent?" },
        {
          role: "assistant",
          content: "A quarter of the whole grid:",
          visual: { type: "percent", percent: 25 },
        },
        { role: "user", content: "No picture please" },
        {
          role: "assistant",
          content: "Plain words still work.",
          visual: { type: "bogus" },
        },
      ]),
    }),
  );

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });

  await expect(page.getByText("Visual working")).toHaveCount(4);
  await expect(page.getByText("Subtract 2")).toBeVisible();
  await expect(page.getByText("What remains on the left?")).toBeVisible();
  await expect(page.locator("svg").count()).resolves.toBeGreaterThanOrEqual(1);
  // Steps expressions, fraction label and percent label are typeset in KaTeX.
  expect(await page.locator(".katex").count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByText("Plain words still work.")).toBeVisible();

  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText).not.toContain("```visual");
});

test("tutor renders markdown emphasis instead of literal asterisks", async ({ page }) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { role: "user", content: "Help me solve an equation" },
        {
          role: "assistant",
          content: "Solve this **carefully**: 2x + 3 = 7 and check *each* step.",
        },
      ]),
    }),
  );

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });

  await expect(page.locator("strong").first()).toHaveText("carefully");
  await expect(page.locator("em").first()).toHaveText("each");
  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText).not.toContain("**carefully**");
  // The plain equation is typeset in KaTeX rather than left as raw text.
  await expect(page.locator(".katex").first()).toBeVisible();
});

test("submission feedback renders markdown emphasis instead of literal asterisks", async ({
  page,
}) => {
  await page.route("**/api/v1/submissions/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/mark")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          total_score: 8,
          max_score: 10,
          feedback: "**Good method** overall. *Check* the sign in 2 * 3.",
          scores: [
            { name: "Method", score: 4, max: 5, comment: "**Working** is clear." },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: "sub-1",
            topic_name: "Algebra",
            status: "graded",
            total_score: 8,
            max_score: 10,
            created_at: "2026-12-14T10:00:00Z",
          },
        ],
        pagination: { page: 1, total_pages: 1, total_items: 1 },
      }),
    });
  });

  await page.goto("/submissions", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Algebra/ }).click();

  await expect(page.locator("strong").first()).toHaveText("Good method");
  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText).not.toContain("**Good method**");
  expect(bodyText).toContain("2 * 3");
});

test("tutor renders undelimited LaTeX readably across topic areas", async ({ page }) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { role: "user", content: "Help with algebra" },
        {
          role: "assistant",
          content: "Solve \\frac{3}{4}x + 2 = 8 one step at a time.",
        },
        { role: "user", content: "And geometry?" },
        { role: "assistant", content: "The area is A = \\pi r^2." },
        { role: "user", content: "What about graphs?" },
        { role: "assistant", content: "Shade where y \\leq 2x + 1." },
        { role: "user", content: "And percentages?" },
        { role: "assistant", content: "What is 25\\% of 80?" },
      ]),
    }),
  );

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });

  await expect(page.locator(".katex").first()).toBeVisible();
  expect(await page.locator(".katex").count()).toBeGreaterThanOrEqual(4);

  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText).not.toContain("\\frac");
  expect(bodyText).not.toContain("\\pi");
  expect(bodyText).not.toContain("\\leq");
  expect(bodyText).not.toContain("\\%");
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

test("tutor shows a replying status while waiting and restores focus after reply", async ({
  page,
}) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  let releaseReply!: () => void;
  const replyGate = new Promise<void>((resolve) => {
    releaseReply = resolve;
  });
  await page.route("**/api/v1/tutor/chat", async (route) => {
    await replyGate;
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body:
        'data: {"token":"What is left after that step?"}\n\ndata: {"done":true}\n\n',
    });
  });

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });
  const composer = page.getByLabel("Message the tutor");
  await composer.fill("x + 2 = 5");
  await composer.press("Enter");

  await expect(page.getByRole("button", { name: /Replying/ })).toBeVisible();
  await expect(page.getByText("Thinking")).toBeVisible();
  releaseReply();
  await expect(page.getByText(/What is left after that step/)).toBeVisible();
  await expect(composer).toBeFocused();
});

test("tutor voice input appends recognized speech to the draft without auto-sending", async ({
  page,
}) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  await page.addInitScript(() => {
    type MockResultEvent = {
      resultIndex: number;
      results: ArrayLike<{ isFinal: boolean; 0: { transcript: string }; length: number }>;
    };
    type MockSpeechRecognitionInstance = {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((event: MockResultEvent) => void) | null;
      onerror: ((event: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    };
    class MockSpeechRecognition implements MockSpeechRecognitionInstance {
      continuous = false;
      interimResults = false;
      lang = "en-US";
      onresult: ((event: MockResultEvent) => void) | null = null;
      onerror: ((event: { error?: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        (window as Window & { __mockSpeechRecognition?: MockSpeechRecognitionInstance }).__mockSpeechRecognition = this;
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    const win = window as Window & {
      SpeechRecognition?: typeof MockSpeechRecognition;
      webkitSpeechRecognition?: typeof MockSpeechRecognition;
    };
    win.SpeechRecognition = MockSpeechRecognition;
    win.webkitSpeechRecognition = MockSpeechRecognition;
  });

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });
  const composer = page.getByLabel("Message the tutor");
  await composer.fill("Solve");

  await page.getByRole("button", { name: "Start voice input" }).click();
  await expect(page.getByText("Listening")).toBeVisible();

  await page.evaluate(() => {
    type MockResultEvent = {
      resultIndex: number;
      results: ArrayLike<{ isFinal: boolean; 0: { transcript: string }; length: number }>;
    };
    const recognition = (
      window as Window & {
        __mockSpeechRecognition?: {
          onresult?: ((event: MockResultEvent) => void) | null;
        };
      }
    ).__mockSpeechRecognition;
    recognition?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: " 3x plus 5 equals 20" }, length: 1 }],
    });
  });

  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(composer).toHaveValue("Solve 3x plus 5 equals 20");
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("tutor does not duplicate the same equation when model repeats it", async ({ page }) => {
  await page.route("**/api/v1/mastery/**", (route) => route.fulfill(emptyMastery));
  await page.route("**/api/v1/tutor/history", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { role: "user", content: "Help me solve 3x + 5 = 20" },
        {
          role: "assistant",
          content:
            "What would you try first to get x by itself? $3x + 5 = 20$ 3x + 5 = 20",
        },
      ]),
    }),
  );

  await page.goto("/tutor", { waitUntil: "domcontentloaded" });

  await expect(page.getByText(/What would you try first/)).toBeVisible();
  await expect(page.locator(".katex")).toHaveCount(1);
  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText).not.toContain("$");
  expect(bodyText).not.toContain("\\frac");
  // The same equation should not appear as a duplicated rendered/plain copy.
  expect(bodyText).not.toContain("3x + 5 = 20 3x + 5 = 20");
});
