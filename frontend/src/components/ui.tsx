import type { ReactNode } from "react";

/* --------------------------------------------------------------------------
 * Class contracts. One height for every control (32px), one radius pair
 * (8 for cards, 6 for controls, 4 for chips), one primary per screen.
 * ------------------------------------------------------------------------ */

const BUTTON_BASE =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-45";

const BUTTON_VARIANTS = {
  primary: "bg-ink text-surface hover:bg-[#2a2f37]",
  secondary: "border border-control bg-surface text-ink hover:bg-raised",
  quiet: "text-muted hover:bg-active hover:text-ink",
} as const;

export type ButtonVariant = keyof typeof BUTTON_VARIANTS;

export function btn(variant: ButtonVariant = "secondary", extra = ""): string {
  return [BUTTON_BASE, BUTTON_VARIANTS[variant], extra].filter(Boolean).join(" ");
}

export type Tone = "positive" | "negative" | "warning" | "neutral" | "accent";

const TONE_CLASS: Record<Tone, string> = {
  positive: "bg-positive-soft text-positive-ink",
  negative: "bg-negative-soft text-negative-ink",
  warning: "border border-warning-line bg-warning-soft text-warning",
  neutral: "bg-active text-muted",
  accent: "bg-accent/10 text-accent",
};

export function pill(tone: Tone = "neutral", extra = ""): string {
  return [
    "inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-[13px] font-medium",
    TONE_CLASS[tone],
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

export function Pill({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={pill(tone, className)}>{children}</span>;
}

/** Page title row: one h1 per screen, an optional sentence about the data,
 *  and at most one filled action. */
export function PageHead({
  title,
  sub,
  actions,
}: {
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">{title}</h1>
        {sub ? <p className="mt-1.5 text-sm leading-5 text-muted">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export type Figure = {
  label: string;
  value: ReactNode;
  suffix?: string;
  note?: ReactNode;
  /** The screen's answer: set once, at 30px; siblings stay at 22px. */
  lead?: boolean;
};

/** One container split by hairlines. No icon, no sparkline, no tint. */
export function FigureStrip({ items }: { items: Figure[] }) {
  return (
    <div
      className="figures overflow-hidden rounded-lg border border-line bg-surface"
      style={{ ["--figures" as string]: items.length }}
    >
      {items.map((item) => (
        <div key={item.label}>
          <div className="text-[13px] font-medium text-muted">{item.label}</div>
          <div
            className={[
              "num mt-2 flex items-baseline gap-1 leading-none text-ink",
              item.lead ? "text-3xl font-medium" : "text-[22px]",
            ].join(" ")}
          >
            {item.value}
            {item.suffix ? (
              <span className="ml-0.5 text-[13px] font-normal text-faint">
                {item.suffix}
              </span>
            ) : null}
          </div>
          {item.note ? <div className="mt-1.5 text-[13px] text-faint">{item.note}</div> : null}
        </div>
      ))}
    </div>
  );
}

/** A section inside a card: title, optional right-hand meta, then content. */
export function PanelHead({
  title,
  meta,
  action,
}: {
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {action ?? (meta ? <div className="text-[13px] text-faint">{meta}</div> : null)}
    </div>
  );
}

/** Inline notice for a block that failed or a state that needs a sentence. */
export function Notice({
  tone = "neutral",
  children,
  action,
}: {
  tone?: "neutral" | "warning" | "negative";
  children: ReactNode;
  action?: ReactNode;
}) {
  const cls =
    tone === "warning"
      ? "border-warning-line bg-warning-soft text-warning"
      : tone === "negative"
        ? "border-negative/25 bg-negative-soft text-negative-ink"
        : "border-line bg-raised text-muted";
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm ${cls}`}>
      <div>{children}</div>
      {action}
    </div>
  );
}
