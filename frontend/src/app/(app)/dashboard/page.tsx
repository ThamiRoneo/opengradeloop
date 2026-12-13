"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import api from "@/lib/api";
import MasteryTrack, { type TrackTopic } from "@/components/MasteryTrack";
import { FigureStrip, Notice, PageHead, PanelHead, Pill, btn } from "@/components/ui";
import {
  pctValue,
  relativeDate,
  statusLabel,
  statusTone,
  titleCase,
} from "@/lib/format";

type SummaryTopic = {
  id?: string;
  topic_id?: string;
  name?: string;
  topic?: string;
  score?: number;
  attempts?: number;
  gap?: boolean;
  mastered?: boolean;
  prerequisites?: TrackTopic["prerequisites"];
  missing_prerequisites?: TrackTopic["missing_prerequisites"];
  ready?: boolean;
};

type RecentSubmission = {
  id: string;
  topic_name?: string | null;
  topic_id?: string | null;
  status?: string;
  total_score?: number | null;
  max_score?: number | null;
  created_at?: string | null;
};

type DashboardSummary = {
  overall_mastery: number;
  topics_mastered: number;
  topics_tracked: number;
  gap_count: number;
  submissions_graded: number;
  topics: SummaryTopic[];
  recent_submissions: RecentSubmission[];
};

export default function Dashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get("/dashboard/summary")
      .then((res) => {
        if (!alive) return;
        setSummary(res.data as DashboardSummary);
      })
      .catch(() => {
        if (!alive) return;
        setError("Couldn't load your progress. Check your connection and try again.");
      });
    return () => {
      alive = false;
    };
  }, []);

  const loading = summary === null && !error;
  const topics: TrackTopic[] = (summary?.topics ?? [])
    .map((t) => ({
      id: t.id ?? t.topic_id ?? t.name ?? t.topic ?? "",
      name: t.name ?? t.topic ?? "Topic",
      score: t.score ?? 0,
      attempts: t.attempts,
      gap: t.gap,
      mastered: t.mastered,
      prerequisites: t.prerequisites,
      missing_prerequisites: t.missing_prerequisites,
      ready: t.ready,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const recent = summary?.recent_submissions ?? [];
  const gaps = topics.filter((t) => t.gap).sort((a, b) => a.score - b.score);
  const tracked = summary?.topics_tracked ?? topics.length;

  return (
    <div className="space-y-5">
      <PageHead
        title="Overview"
        sub={
          summary
            ? `${tracked} ${tracked === 1 ? "topic" : "topics"} tracked · ${
                summary.topics_mastered
              } at mastery · ${summary.gap_count} ${
                summary.gap_count === 1 ? "area needs" : "areas need"
              } attention.`
            : "Where you stand across the curriculum today."
        }
        actions={
          <Link href="/submit" className={btn("primary")}>
            Submit work
          </Link>
        }
      />

      {error ? (
        <Notice
          tone="negative"
          action={
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={btn("quiet", "h-7 px-2 text-[13px]")}
            >
              Retry
            </button>
          }
        >
          {error}
        </Notice>
      ) : null}

      {loading ? <DashboardSkeleton /> : null}

      {summary ? (
        <>
          <FigureStrip
            items={[
              {
                label: "Overall mastery",
                value: pctValue(summary.overall_mastery),
                suffix: "%",
                lead: true,
                note: "weighted across tracked topics",
              },
              {
                label: "Topics mastered",
                value: summary.topics_mastered,
                suffix: `of ${tracked}`,
                note: "at or above 75%",
              },
              {
                label: "Focus areas",
                value: summary.gap_count,
                note: "below the mastery line",
              },
              {
                label: "Submissions graded",
                value: summary.submissions_graded,
                note: "against the rubric",
              },
            ]}
          />

          <div className="grid items-start gap-4 xl:grid-cols-3">
            <section className="overflow-hidden rounded-lg border border-line bg-surface xl:col-span-2">
              <div className="flex items-center justify-between gap-4 border-b border-rule px-5 py-3">
                <PanelHead
                  title="Curriculum mastery"
                  meta={
                    <span>
                      {summary.topics_mastered} of {tracked} mastered · tick at 75%
                    </span>
                  }
                />
                <Link
                  href="/mastery"
                  className="-my-1 inline-flex min-h-8 shrink-0 items-center text-[13px] font-medium text-ink hover:underline"
                >
                  Details
                </Link>
              </div>
              <MasteryTrack topics={topics} />
            </section>

            <div className="space-y-4">
              <section className="overflow-hidden rounded-lg border border-line bg-surface">
                <div className="flex items-center justify-between gap-4 border-b border-rule px-5 py-3">
                  <PanelHead title="Focus now" meta="lowest mastery first" />
                  <Link
                    href="/mastery"
                    className="-my-1 inline-flex min-h-8 shrink-0 items-center px-1 text-[13px] font-medium text-ink hover:underline"
                  >
                    All topics
                  </Link>
                </div>
                {gaps.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">
                    Every tracked topic is at or above the mastery line. Keep
                    submitting work to hold it there.
                  </p>
                ) : (
                  <ul className="divide-y divide-rule">
                    {gaps.slice(0, 3).map((topic) => {
                      const missing = topic.missing_prerequisites ?? [];
                      const targetId = missing[0]?.topic_id ?? topic.id;
                      return (
                        <li
                          key={topic.id}
                          className="flex items-start justify-between gap-4 px-5 py-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="truncate text-sm font-medium text-ink">
                                {titleCase(topic.name)}
                              </span>
                              <span className="num text-[13px] text-faint">
                                {pctValue(topic.score)}%
                              </span>
                            </div>
                            <p className="mt-0.5 text-[13px] leading-5 text-faint">
                              {missing.length > 0
                                ? `Blocked by ${missing
                                    .map((p) => titleCase(p.name))
                                    .join(", ")}. Start there, then return.`
                                : "Prerequisites are met. Practise to raise the score."}
                            </p>
                          </div>
                          <Link
                            href={`/assess?topic_id=${encodeURIComponent(targetId)}`}
                            className="-my-1 inline-flex min-h-8 shrink-0 items-center text-[13px] font-medium text-ink hover:underline"
                          >
                            Practise
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="overflow-hidden rounded-lg border border-line bg-surface">
                <div className="flex items-center justify-between gap-4 border-b border-rule px-5 py-3">
                  <PanelHead title="Recent submissions" />
                  <Link
                    href="/submissions"
                    className="-my-1 inline-flex min-h-8 shrink-0 items-center text-[13px] font-medium text-ink hover:underline"
                  >
                    View all
                  </Link>
                </div>
                {recent.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">
                    Nothing submitted yet. Your first grade appears here.
                  </p>
                ) : (
                  <ul className="divide-y divide-rule">
                    {recent.slice(0, 3).map((row) => (
                      <li key={row.id}>
                        <Link
                          href="/submissions"
                          className="block px-5 py-3 transition-colors hover:bg-raised"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="truncate text-sm text-ink">
                              {titleCase(row.topic_name)}
                            </span>
                            <Pill tone={statusTone(row.status)}>
                              {statusLabel(row.status)}
                            </Pill>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-3 text-[13px] text-faint">
                            <span className="num">
                              {row.total_score != null
                                ? `${row.total_score} / ${row.max_score ?? "—"}`
                                : "—"}
                            </span>
                            <span className="num">{relativeDate(row.created_at)}</span>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`px-5 py-4 ${
              i % 2 === 1 ? "border-l border-line" : ""
            } ${i > 1 ? "border-t border-line lg:border-t-0 lg:border-l" : ""}`}
          >
            <div className="h-3 w-24 rounded-sm bg-active" />
            <div className="mt-3 h-6 w-14 rounded-sm bg-active" />
          </div>
        ))}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="h-80 rounded-lg border border-line bg-surface xl:col-span-2" />
        <div className="h-64 rounded-lg border border-line bg-surface" />
      </div>
    </div>
  );
}
