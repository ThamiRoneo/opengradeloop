"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import api from "@/lib/api";
import MasteryTrack, { type TrackTopic } from "@/components/MasteryTrack";
import { FigureStrip, Notice, PageHead, PanelHead, btn } from "@/components/ui";
import { pctValue, titleCase } from "@/lib/format";

type TopicSummary = {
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
  threshold?: number;
  recommended_action?: string;
  recommended_topic_id?: string;
  recommended_topic?: string;
};

const asTopics = (value: unknown): TopicSummary[] => {
  if (Array.isArray(value)) return value as TopicSummary[];
  if (
    value &&
    typeof value === "object" &&
    Array.isArray((value as { data?: unknown }).data)
  ) {
    return (value as { data: TopicSummary[] }).data;
  }
  return [];
};

function normalise(row: TopicSummary): TrackTopic {
  return {
    id: row.topic_id ?? row.id ?? "",
    name: row.topic ?? row.name ?? "Topic",
    score: row.score ?? 0,
    attempts: row.attempts,
    gap: row.gap,
    mastered: row.mastered,
    prerequisites: row.prerequisites,
    missing_prerequisites: row.missing_prerequisites,
    ready: row.ready,
  };
}

export default function Mastery() {
  const [topics, setTopics] = useState<TopicSummary[] | null>(null);
  const [gaps, setGaps] = useState<TopicSummary[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.get("/mastery/").then((r) => r.data).catch(() => null),
      api.get("/mastery/gaps").then((r) => r.data).catch(() => null),
    ])
      .then(([d, g]) => {
        if (!alive) return;
        if (d === null) {
          setError(true);
          setTopics([]);
          return;
        }
        setTopics(asTopics(d));
        setGaps(asTopics(g));
      });
    return () => {
      alive = false;
    };
  }, []);

  const loading = topics === null;
  const rows = topics ?? [];
  const track = rows
    .map(normalise)
    .sort((a, b) => a.name.localeCompare(b.name));
  const mastered = track.filter((t) => t.score >= 0.75).length;
  const overall = track.length
    ? track.reduce((sum, t) => sum + t.score, 0) / track.length
    : 0;
  const gapsSorted = [...(gaps.length ? gaps : rows.filter((t) => t.gap))].sort(
    (a, b) => (a.score ?? 0) - (b.score ?? 0)
  );
  const ready = track
    .filter((t) => t.ready && t.score < 0.75)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return (
    <div className="space-y-5">
      <PageHead
        title="Mastery"
        sub={
          track.length
            ? `${mastered} of ${track.length} topics are at mastery. The tick on each bar marks the 75% line.`
            : "Scores update after every graded submission."
        }
        actions={
          <Link href="/assess" className={btn("primary")}>
            Practise
          </Link>
        }
      />

      {error ? (
        <Notice tone="negative">
          Couldn&apos;t load mastery right now. Refresh to try again.
        </Notice>
      ) : null}

      {loading ? (
        <div className="space-y-5" aria-hidden="true">
          <div className="h-[97px] rounded-lg border border-line bg-surface" />
          <div className="grid gap-4 xl:grid-cols-3">
            <div className="h-96 rounded-lg border border-line bg-surface xl:col-span-2" />
            <div className="h-72 rounded-lg border border-line bg-surface" />
          </div>
        </div>
      ) : track.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface px-5 py-10">
          <h2 className="text-sm font-semibold text-ink">No mastery record yet</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">
            Submit a solution or take a practice test. The first grade sets the
            starting score for that topic.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/submit" className={btn("primary")}>
              Submit work
            </Link>
            <Link href="/assess" className={btn("secondary")}>
              Take a practice test
            </Link>
          </div>
        </div>
      ) : (
        <>
          <FigureStrip
            items={[
              {
                label: "Overall mastery",
                value: pctValue(overall),
                suffix: "%",
                lead: true,
                note: "across tracked topics",
              },
              {
                label: "Topics mastered",
                value: mastered,
                suffix: `of ${track.length}`,
                note: "at or above 75%",
              },
              {
                label: "Focus areas",
                value: gapsSorted.length,
                note: "below the 60% gap line",
              },
              {
                label: "Topics tracked",
                value: track.length,
                note: "with a graded attempt",
              },
            ]}
          />

          <div className="grid items-start gap-4 xl:grid-cols-3">
            <section className="overflow-hidden rounded-lg border border-line bg-surface xl:col-span-2">
              <div className="flex items-center justify-between gap-4 border-b border-rule px-5 py-3">
                <PanelHead
                  title="Topic mastery"
                  meta={`${track.length} topics · tick at 75%`}
                />
                <Link
                  href="/assess"
                  className="-my-1 inline-flex min-h-8 shrink-0 items-center text-[13px] font-medium text-ink hover:underline"
                >
                  Generate practice
                </Link>
              </div>
              <MasteryTrack topics={track} showPrerequisites />
            </section>

            <div className="space-y-4">
              <section className="overflow-hidden rounded-lg border border-line bg-surface">
                <div className="border-b border-rule px-5 py-3">
                  <PanelHead
                    title="Focus areas"
                    meta={gapsSorted.length ? "lowest first" : "none below 60%"}
                  />
                </div>
                {gapsSorted.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">
                    No gaps found. Keep submitting work to keep this true.
                  </p>
                ) : (
                  <ul className="divide-y divide-rule">
                    {gapsSorted.slice(0, 4).map((gap) => {
                      const id = gap.topic_id ?? gap.id ?? "";
                      const missing = gap.missing_prerequisites ?? [];
                      const recommendedId = missing[0]?.topic_id;
                      const recommendedName =
                        missing[0]?.name ?? gap.recommended_topic;
                      return (
                        <li key={id} className="px-5 py-3.5">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-sm font-medium text-ink">
                              {titleCase(gap.topic ?? gap.name)}
                            </span>
                            <span className="num shrink-0 text-[13px] text-faint">
                              {pctValue(gap.score)}%
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] text-faint">
                            {recommendedId && recommendedName
                              ? `Start with ${titleCase(recommendedName)}, the prerequisite holding this topic back.`
                              : "Prerequisites are met. Practise to raise the score."}
                          </p>
                          <div className="mt-2 flex items-center gap-2">
                            <Link
                              href={`/assess?topic_id=${encodeURIComponent(
                                recommendedId ?? id
                              )}`}
                              className={btn("secondary", "h-7 px-2.5 text-[13px]")}
                            >
                              Practise
                            </Link>
                            <Link
                              href={`/tutor?topic_id=${encodeURIComponent(
                                recommendedId ?? id
                              )}`}
                              className={btn("quiet", "h-7 px-2 text-[13px]")}
                            >
                              Tutor
                            </Link>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="overflow-hidden rounded-lg border border-line bg-surface">
                <div className="border-b border-rule px-5 py-3">
                  <PanelHead title="Ready to study" meta="prerequisites met" />
                </div>
                {ready.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">
                    Nothing is waiting on practice. Every topic is either
                    mastered or blocked by a prerequisite.
                  </p>
                ) : (
                  <ul className="divide-y divide-rule">
                    {ready.map((topic) => (
                      <li
                        key={topic.id}
                        className="flex items-center justify-between gap-3 px-5 py-2.5"
                      >
                        <span className="truncate text-sm text-ink">
                          {titleCase(topic.name)}
                        </span>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="num text-[13px] text-faint">
                            {pctValue(topic.score)}%
                          </span>
                          <Link
                            href={`/assess?topic_id=${encodeURIComponent(topic.id)}`}
                            className="-my-1 inline-flex min-h-8 items-center px-1 text-[13px] font-medium text-ink hover:underline"
                          >
                            Practise
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
