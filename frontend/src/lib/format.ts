import type { Tone } from "@/components/ui";

/** 0.92 -> "92" (a score's percent, without the sign; the caller sets "%"). */
export function pctValue(score?: number | null): string {
  return String(Math.round((score ?? 0) * 100));
}

/** 0.9234 -> "92.3%" */
export function pct(score?: number | null, digits = 0): string {
  const value = (score ?? 0) * 100;
  return `${value.toFixed(digits)}%`;
}

/** 4.5 of 6 -> "4.5" — one decimal only when the mark has one. */
export function markValue(value?: number | null): string {
  if (value == null) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

const DAY = 86_400_000;

/** Recency in words, for rows read in a stream ("Today", "3 days"). */
export function relativeDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const then = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((start - then) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days`;
  return isoDate(iso);
}

/** ISO date, right-aligned in tables where rows are compared. */
export function isoDate(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

type Status = "pending" | "grading" | "graded" | "failed" | "needs_review" | string;

/** States are words, with one pale pill at most per row. */
export function statusTone(status?: Status): Tone {
  if (status === "graded") return "positive";
  if (status === "failed") return "negative";
  if (status === "needs_review") return "warning";
  return "neutral";
}

export function statusLabel(status?: Status): string {
  switch (status) {
    case "graded":
      return "Graded";
    case "failed":
      return "Failed";
    case "needs_review":
      return "Needs review";
    case "grading":
      return "Grading";
    case "pending":
      return "Queued";
    default:
      return status ? status.replace(/_/g, " ") : "Queued";
  }
}

export function titleCase(name?: string | null): string {
  if (!name) return "General";
  return name.charAt(0).toUpperCase() + name.slice(1);
}
