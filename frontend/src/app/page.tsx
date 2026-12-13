import Link from "next/link";
import Footer from "@/components/Footer";
import BrandLogo from "@/components/BrandLogo";
import { btn } from "@/components/ui";

const PREVIEW = [
  { label: "Fractions", pct: 92, mastered: true },
  { label: "Geometry", pct: 81, mastered: true },
  { label: "Algebra", pct: 68, mastered: false },
  { label: "Ratios", pct: 58, mastered: false },
  { label: "Graphs", pct: 30, mastered: false },
];

const STEPS = [
  {
    kicker: "Grade",
    title: "Submit a solution",
    body: "Type the working or photograph the page. The grader marks method, accuracy and explanation against the curriculum rubric.",
  },
  {
    kicker: "Learn",
    title: "Read the feedback",
    body: "Criterion-level marks show what held the score back, and the tutor asks the next question instead of handing over the answer.",
  },
  {
    kicker: "Close the gap",
    title: "Practise what is ready",
    body: "Mastery updates after every grade. Prerequisites keep the next practice set at the level you can actually work at.",
  },
];

export default function Landing() {
  return (
    <main className="min-h-screen bg-ground">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-6">
          <BrandLogo />
          <nav className="flex items-center gap-1 sm:gap-2" aria-label="Site">
            <Link
              href="/sign-in"
              className="inline-flex h-8 items-center rounded-md px-3 text-sm text-muted hover:bg-active hover:text-ink"
            >
              Sign in
            </Link>
            <Link href="/dashboard" className={btn("primary")}>
              Open the app
            </Link>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-[1120px] px-6 pb-16 pt-14 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <h1 className="text-balance text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-ink sm:text-5xl">
              Every answer marked. Every gap named.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted sm:text-lg">
              opengradeloop marks K-12 math against the curriculum rubric,
              tracks mastery topic by topic, and points to the next thing worth
              practising.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/sign-up" className={btn("primary", "h-10 px-5")}>
                Start learning free
              </Link>
              <Link href="#how-it-works" className={btn("secondary", "h-10 px-5")}>
                See how it works
              </Link>
            </div>
            <p className="mt-4 text-sm text-faint">
              No credit card. Built for learners and the adults helping them.
            </p>
          </div>

          <figure className="overflow-hidden rounded-lg border border-line bg-surface">
            <figcaption className="flex items-center justify-between border-b border-rule px-5 py-3 text-[13px] text-faint">
              <span>Sample record</span>
              <span className="num">6 topics</span>
            </figcaption>
            <div className="px-5 pb-5 pt-4">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[13px] text-faint">Overall mastery</span>
                <span className="num text-3xl font-medium text-ink">
                  62<span className="text-sm text-faint">%</span>
                </span>
              </div>
              <ul className="mt-4 space-y-3">
                {PREVIEW.map((topic) => (
                  <li key={topic.label}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-ink">{topic.label}</span>
                      <span className="num text-[13px] text-muted">
                        {topic.pct}%
                      </span>
                    </div>
                    <div className="relative mt-1.5 h-1.5 rounded-full bg-track">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${topic.pct}%` }}
                      />
                      <span
                        className="absolute -top-1 h-3.5 w-px bg-ink/35"
                        style={{ left: "75%" }}
                        aria-hidden="true"
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-rule px-5 py-3 text-[13px]">
              <span className="text-faint">Focus area</span>
              <span className="text-ink">Graphs · blocked by Algebra</span>
            </div>
          </figure>
        </div>
      </section>

      <section id="how-it-works" className="border-y border-line bg-surface">
        <div className="mx-auto max-w-[1120px] px-6 py-14">
          <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
            One loop: mark, learn, close the gap
          </h2>
          <div className="mt-8 grid gap-8 border-t border-line pt-8 md:grid-cols-3">
            {STEPS.map((step, index) => (
              <div
                key={step.kicker}
                className={index > 0 ? "md:border-l md:border-line md:pl-8" : ""}
              >
                <div className="text-[13px] font-medium text-faint">{step.kicker}</div>
                <h3 className="mt-1 text-base font-medium text-ink">
                  {step.title}
                </h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-muted">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1120px] px-6 py-16">
        <div className="flex flex-wrap items-end justify-between gap-6 border-t border-line pt-10">
          <div>
            <h2 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
              Start with one solution.
            </h2>
            <p className="mt-2 max-w-lg text-sm leading-6 text-muted">
              The first grade sets the baseline. From there, every submission
              moves one topic and shows the next step.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/sign-up" className={btn("primary", "h-10 px-5")}>
              Start learning free
            </Link>
            <Link href="/dashboard" className={btn("secondary", "h-10 px-5")}>
              Open the app
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </main>
  );
}
