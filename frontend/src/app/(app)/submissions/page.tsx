"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import api from "@/lib/api";
import TutorMessage from "@/components/TutorMessage";
import { FigureStrip, Notice, PageHead, PanelHead, Pill, btn } from "@/components/ui";
import {
  isoDate,
  markValue,
  pctValue,
  statusLabel,
  statusTone,
  titleCase,
} from "@/lib/format";

type Criterion = {
  name?: string;
  score?: number;
  max?: number;
  comment?: string;
};

type SubmissionRow = {
  id: string;
  topic_id?: string | null;
  topic_name?: string | null;
  status?: string;
  total_score?: number | null;
  max_score?: number | null;
  created_at?: string | null;
};

type Mark = {
  total_score?: number | null;
  max_score?: number | null;
  feedback?: string | null;
  scores?: Criterion[] | null;
};

type Pagination = {
  page: number;
  total_pages: number;
  total_items: number;
};

function errorStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "response" in error) {
    return (error as { response?: { status?: number } }).response?.status;
  }
  return undefined;
}

export default function Submissions() {
  const [rows, setRows] = useState<SubmissionRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [mark, setMark] = useState<Mark | null>(null);
  const [markLoading, setMarkLoading] = useState(false);
  const [markNotFound, setMarkNotFound] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get("/submissions/", { params: { page, page_size: 20 } })
      .then((res) => {
        if (!alive) return;
        setError(null);
        const data = Array.isArray(res.data?.data)
          ? (res.data.data as SubmissionRow[])
          : [];
        const pagination = (res.data?.pagination ?? {}) as Partial<Pagination>;
        setRows(data);
        setTotalPages(
          typeof pagination.total_pages === "number" ? pagination.total_pages : 1
        );
        setTotalItems(
          typeof pagination.total_items === "number"
            ? pagination.total_items
            : data.length
        );
        if (typeof pagination.page === "number") setPage(pagination.page);
      })
      .catch(() => {
        if (!alive) return;
        setError("Couldn't load your submissions. Refresh to try again.");
        setRows([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [page]);

  function goToPage(next: number) {
    setLoading(true);
    setError(null);
    setPage(next);
  }

  async function toggleRow(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setMark(null);
      setMarkNotFound(false);
      setMarkError(null);
      return;
    }
    setExpandedId(id);
    setMark(null);
    setMarkNotFound(false);
    setMarkError(null);
    setMarkLoading(true);
    try {
      const res = await api.get(`/submissions/${id}/mark`);
      setMark(res.data as Mark);
    } catch (e: unknown) {
      if (errorStatus(e) === 404) {
        setMarkNotFound(true);
      } else {
        setMarkError("Couldn't load grading details for this submission.");
      }
    } finally {
      setMarkLoading(false);
    }
  }

  const gradedRows = useMemo(
    () => rows.filter((row) => row.status === "graded"),
    [rows]
  );
  const reviewRows = useMemo(
    () => rows.filter((row) => row.status === "needs_review"),
    [rows]
  );
  const averageScore = useMemo(() => {
    const scored = gradedRows.filter(
      (row) => row.total_score != null && row.max_score
    );
    if (scored.length === 0) return null;
    const total = scored.reduce(
      (sum, row) => sum + (row.total_score as number) / (row.max_score as number),
      0
    );
    return total / scored.length;
  }, [gradedRows]);
  const scope = totalPages > 1 ? "on this page" : "across the record";

  return (
    <div className="space-y-5">
      <PageHead
        title="Submissions"
        sub={
          totalItems > 0
            ? `${totalItems} ${
                totalItems === 1 ? "submission" : "submissions"
              } on record · select a row for its rubric.`
            : "Submitted work and grading results appear here."
        }
        actions={
          <Link href="/submit" className={btn("primary")}>
            Submit work
          </Link>
        }
      />

      {error ? <Notice tone="negative">{error}</Notice> : null}

      {!loading && rows.length > 0 ? (
        <FigureStrip
          items={[
            {
              label: "Average score",
              value: averageScore != null ? pctValue(averageScore) : "—",
              suffix: averageScore != null ? "%" : undefined,
              lead: true,
              note: scope,
            },
            {
              label: "On record",
              value: totalItems,
              note: totalItems === 1 ? "submission" : "submissions",
            },
            {
              label: "Graded",
              value: gradedRows.length,
              note: "with a rubric",
            },
            {
              label: "Needs review",
              value: reviewRows.length,
              note: "waiting on a person",
            },
          ]}
        />
      ) : null}

      {loading ? (
        <div
          className="overflow-hidden rounded-lg border border-line bg-surface"
          aria-hidden="true"
        >
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center justify-between border-b border-rule px-5 py-4 last:border-0"
            >
              <div className="space-y-2">
                <div className="h-3 w-32 rounded-sm bg-active" />
                <div className="h-2.5 w-20 rounded-sm bg-active" />
              </div>
              <div className="h-5 w-16 rounded-sm bg-active" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface px-5 py-10">
          <h2 className="text-sm font-semibold text-ink">Nothing submitted yet</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">
            Type a solution or upload a photo. The grader returns a score,
            criterion feedback and a mastery update.
          </p>
          <Link href="/submit" className={btn("primary", "mt-4")}>
            Submit your first piece
          </Link>
        </div>
      ) : (
        <>
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <div className="hidden grid-cols-[minmax(0,1fr)_112px_96px_112px] items-center gap-3 border-b border-rule px-5 py-2.5 text-[13px] text-faint sm:grid">
              <span>Topic</span>
              <span>Submitted</span>
              <span className="text-right">Score</span>
              <span className="text-right">Status</span>
            </div>
            <ul className="divide-y divide-rule">
              {rows.map((row) => {
                const expanded = expandedId === row.id;
                const scoreLabel =
                  row.total_score != null
                    ? `${markValue(row.total_score)} / ${markValue(row.max_score)}`
                    : "—";
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => toggleRow(row.id)}
                      aria-expanded={expanded}
                      className="w-full px-5 py-3 text-left transition-colors hover:bg-raised"
                    >
                      <span className="flex items-center justify-between gap-3 sm:hidden">
                        <span className="truncate text-sm text-ink">
                          {titleCase(row.topic_name ?? row.topic_id)}
                        </span>
                        <Pill tone={statusTone(row.status)}>
                          {statusLabel(row.status)}
                        </Pill>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-3 text-[13px] text-faint sm:hidden">
                        <span className="num">{isoDate(row.created_at)}</span>
                        <span className="num text-ink">{scoreLabel}</span>
                      </span>

                      <span className="hidden grid-cols-[minmax(0,1fr)_112px_96px_112px] items-center gap-3 sm:grid">
                        <span className="truncate text-sm text-ink">
                          {titleCase(row.topic_name ?? row.topic_id)}
                        </span>
                        <span className="num text-[13px] text-faint">
                          {isoDate(row.created_at)}
                        </span>
                        <span className="num text-right text-sm text-ink">
                          {scoreLabel}
                        </span>
                        <span className="justify-self-end">
                          <Pill tone={statusTone(row.status)}>
                            {statusLabel(row.status)}
                          </Pill>
                        </span>
                      </span>
                    </button>

                    {expanded ? (
                      <div className="border-t border-rule bg-raised px-5 py-4">
                        {markLoading ? (
                          <p className="text-sm text-muted">Loading grading details…</p>
                        ) : markNotFound ? (
                          <p className="text-sm text-muted">
                            This submission has not been graded yet.
                          </p>
                        ) : markError ? (
                          <p className="text-sm text-negative">{markError}</p>
                        ) : mark ? (
                          <div className="space-y-4">
                            <PanelHead
                              title="Rubric"
                              meta={
                                mark.total_score != null
                                  ? `${markValue(mark.total_score)} of ${markValue(
                                      mark.max_score
                                    )}`
                                  : undefined
                              }
                            />
                            {mark.feedback ? (
                              <p className="max-w-prose whitespace-pre-wrap text-sm leading-6 text-muted">
                                <TutorMessage content={mark.feedback} />
                              </p>
                            ) : null}
                            {Array.isArray(mark.scores) && mark.scores.length > 0 ? (
                              <ul className="divide-y divide-line border-t border-line">
                                {mark.scores.map((criterion, idx) => (
                                  <li
                                    key={`${criterion.name ?? "criterion"}-${idx}`}
                                    className="flex items-start justify-between gap-4 py-2.5"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-sm text-ink">
                                        {criterion.name ?? `Criterion ${idx + 1}`}
                                      </div>
                                      {criterion.comment ? (
                                        <p className="mt-0.5 text-[13px] leading-5 text-faint">
                                          <TutorMessage content={criterion.comment} />
                                        </p>
                                      ) : null}
                                    </div>
                                    <span className="num shrink-0 text-sm text-ink">
                                      {markValue(criterion.score)}
                                      <span className="text-faint">
                                        {" "}
                                        / {markValue(criterion.max)}
                                      </span>
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        ) : (
                          <p className="text-sm text-muted">
                            This submission has not been graded yet.
                          </p>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[13px] text-faint">
              {totalPages > 1
                ? `Page ${page} of ${totalPages} · ${totalItems} on record`
                : `${rows.length} rows shown · every submission fits on one page`}
            </span>
            {totalPages > 1 ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => goToPage(Math.max(1, page - 1))}
                  disabled={loading || page <= 1}
                  className={btn("secondary", "h-8")}
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => goToPage(page + 1)}
                  disabled={loading || page >= totalPages}
                  className={btn("secondary", "h-8")}
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
