"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import api, { apiErrorMessage } from "@/lib/api";
import TutorMessage from "@/components/TutorMessage";
import { Notice, PageHead, PanelHead, Pill, btn } from "@/components/ui";
import { pctValue, titleCase } from "@/lib/format";

type Question = {
  id: string;
  question_text: string;
  choices: string[];
};

type Result = {
  item_id: string;
  topic_id?: string | null;
  correct: boolean;
  correct_answer: string;
  explanation?: string;
};

type MasteryUpdate = {
  topic_id: string;
  score: number;
  attempts: number;
};

type SubmitResponse = {
  score: number;
  total: number;
  percentage: number;
  results: Result[];
  mastery_updates?: MasteryUpdate[];
};

type Topic = {
  topic_id?: string;
  topic?: string;
  name?: string;
  score?: number;
  ready?: boolean;
  missing_prerequisites?: { name: string; score?: number }[];
};

const QUESTION_COUNT = 5;
const ERROR_DISMISS_MS = 15_000;

const SET_STEPS = [
  {
    title: "Answer five questions",
    body: "Multiple choice, one answer each, marked the moment you submit.",
  },
  {
    title: "Read the marked set",
    body: "A wrong answer shows the correct working, not only the letter.",
  },
  {
    title: "Watch the topic move",
    body: "The score updates that topic, not the whole average. 75% is mastery.",
  },
];

export default function Assess() {
  const [items, setItems] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState<SubmitResponse | null>(null);
  const [error, setError] = useState<{ id: number; message: string } | null>(null);
  const errorSeqRef = useRef(0);
  const [assessmentId, setAssessmentId] = useState<string | null>(null);
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [topicId, setTopicId] = useState("");

  useEffect(() => {
    const requestedTopicId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("topic_id")
        : null;
    api
      .get("/mastery/")
      .then((res) => {
        const rows: Topic[] = Array.isArray(res.data?.data) ? res.data.data : [];
        setTopics(rows);
        if (
          requestedTopicId &&
          rows.some((row) => row.topic_id === requestedTopicId)
        ) {
          setTopicId(requestedTopicId);
        }
      })
      .catch(() => {
        setTopics([]);
      });
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), ERROR_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [error]);

  function showError(message: string) {
    errorSeqRef.current += 1;
    setError({ id: errorSeqRef.current, message });
  }

  const selectedTopic = useMemo(
    () => (topics ?? []).find((topic) => topic.topic_id === topicId),
    [topics, topicId]
  );

  // Weakest first: the picker answers "what should I practise next".
  const orderedTopics = useMemo(
    () =>
      [...(topics ?? [])].sort(
        (a, b) => (a.score ?? 2) - (b.score ?? 2)
      ),
    [topics]
  );

  const answered = Object.keys(answers).length;
  const missing = selectedTopic?.missing_prerequisites ?? [];
  const chosenName = selectedTopic
    ? titleCase(selectedTopic.topic ?? selectedTopic.name)
    : "Mixed set";

  async function generate() {
    setLoading(true);
    setError(null);
    setResult(null);
    setSubmitted(false);
    setAnswers({});
    try {
      const res = await api.post("/assessments/generate", {
        count: QUESTION_COUNT,
        ...(topicId ? { topic_id: topicId } : {}),
      });
      const incoming = res.data?.items;
      setItems(Array.isArray(incoming) ? incoming : []);
      setAssessmentId(
        typeof res.data?.assessment_id === "string" ? res.data.assessment_id : null
      );
    } catch (e: unknown) {
      showError(apiErrorMessage(e, "Couldn't generate practice questions. Try again."));
      setItems([]);
      setAssessmentId(null);
    } finally {
      setLoading(false);
    }
  }

  async function refreshTopics() {
    try {
      const res = await api.get("/mastery/");
      setTopics(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      // Keep the topics already on screen if the refresh fails.
    }
  }

  async function submit() {
    if (!assessmentId || answered < items.length) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post(`/assessments/${assessmentId}/submit`, {
        answers,
      });
      setResult(res.data as SubmitResponse);
      setSubmitted(true);
      void refreshTopics();
    } catch (e: unknown) {
      showError(apiErrorMessage(e, "Couldn't submit your answers. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  function changeTopic() {
    setItems([]);
    setAnswers({});
    setResult(null);
    setSubmitted(false);
    setAssessmentId(null);
  }

  const resultByItem = new Map(result?.results.map((r) => [r.item_id, r]) ?? []);
  const hasSet = items.length > 0;

  return (
    <div className="space-y-5">
      <PageHead
        title="Practice"
        sub="Five questions at the level your record says you can work at. Every answer moves that topic's mastery score."
      />

      {error ? <Notice tone="negative">{error.message}</Notice> : null}

      {!hasSet ? (
        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-rule px-5 py-3">
            <PanelHead
              title="Choose a topic"
              meta={`${QUESTION_COUNT} questions · about 5 minutes`}
            />
            <button
              type="button"
              onClick={generate}
              disabled={loading}
              className={btn("primary")}
            >
              {loading
                ? "Writing questions…"
                : `Generate ${QUESTION_COUNT} questions`}
            </button>
          </div>

          <ul className="divide-y divide-rule">
            <li>
              <TopicRow
                name="Mixed set"
                note="Every topic, at your current level"
                score={null}
                selected={topicId === ""}
                missing={0}
                disabled={loading}
                onSelect={() => setTopicId("")}
              />
            </li>
            {topics === null
              ? [0, 1, 2, 3, 4].map((row) => (
                  <li key={row} aria-hidden="true">
                    <div className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <span className="flex min-w-0 flex-col gap-1.5">
                        <span className="h-5 w-40 rounded-sm bg-active" />
                        <span className="h-4 w-28 rounded-sm bg-active/60" />
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span className="hidden h-1.5 w-24 rounded-full bg-track sm:block" />
                        <span className="h-4 w-9 rounded-sm bg-active" />
                      </span>
                    </div>
                  </li>
                ))
              : null}
            {orderedTopics.map((topic) => {
              const id = topic.topic_id ?? "";
              const missingCount = topic.missing_prerequisites?.length ?? 0;
              return (
                <li key={id}>
                  <TopicRow
                    name={titleCase(topic.topic ?? topic.name)}
                    note={
                      missingCount > 0
                        ? `Needs ${topic.missing_prerequisites
                            ?.map((p) => titleCase(p.name))
                            .join(", ")}`
                        : "Prerequisites met"
                    }
                    score={typeof topic.score === "number" ? topic.score : null}
                    selected={topicId === id}
                    missing={missingCount}
                    disabled={loading}
                    onSelect={() => setTopicId(id)}
                  />
                </li>
              );
            })}
            {topics !== null && topics.length === 0 ? (
              <li className="px-5 py-6">
                <p className="text-sm text-muted">
                  No mastery record yet. A mixed set starts the record for the
                  topics it covers.
                </p>
              </li>
            ) : null}
          </ul>

          <div className="grid gap-x-8 gap-y-5 border-t border-rule bg-raised px-5 py-4 sm:grid-cols-3">
            {SET_STEPS.map((row) => (
              <div key={row.title}>
                <div className="text-[13px] font-medium text-ink">{row.title}</div>
                <p className="mt-1 text-[13px] leading-5 text-muted">{row.body}</p>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <>
          <section className="rounded-lg border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink">{chosenName}</h2>
                  {missing.length > 0 ? (
                    <Pill tone="warning">prerequisite open</Pill>
                  ) : null}
                </div>
                <p className="mt-0.5 text-[13px] text-faint">
                  {items.length} questions ·{" "}
                  {submitted
                    ? `${result?.score ?? 0} correct`
                    : `${answered} answered`}{" "}
                  ·{" "}
                  {selectedTopic
                    ? `mastery ${pctValue(selectedTopic.score)}%`
                    : "mixed topics"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={changeTopic}
                  className={btn("quiet", "h-7 px-2 text-[13px]")}
                >
                  Change topic
                </button>
                <button
                  type="button"
                  onClick={generate}
                  disabled={loading || submitting}
                  className={btn("secondary", "h-7 px-2.5 text-[13px]")}
                >
                  {loading ? "Writing…" : "New set"}
                </button>
              </div>
            </div>
            {missing.length > 0 ? (
              <p className="border-t border-rule bg-raised px-5 py-3 text-[13px] leading-5 text-muted">
                This topic is still blocked by{" "}
                <span className="font-medium text-ink">
                  {missing.map((p) => titleCase(p.name)).join(", ")}
                </span>
                . The set stays at your current level instead of jumping ahead.
              </p>
            ) : null}
            {result ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-5 py-2.5">
                <span className="text-[13px] text-faint">
                  {pctValue(result.percentage)}% correct. The mastery record is
                  already updated.
                </span>
                <div className="num flex items-baseline gap-1 text-ink">
                  <span className="text-xl font-medium">{result.score}</span>
                  <span className="text-[13px] text-faint">/ {result.total}</span>
                </div>
              </div>
            ) : null}
          </section>

          <div className="space-y-3">
            {items.map((item, idx) => {
              const itemResult = resultByItem.get(item.id);
              return (
                <section
                  key={item.id}
                  className="rounded-lg border border-line bg-surface px-5 py-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-faint">
                        Question {idx + 1}
                      </div>
                      <div className="mt-1 text-[15px] font-medium leading-6 text-ink">
                        <TutorMessage content={item.question_text} />
                      </div>
                    </div>
                    <span className="num shrink-0 text-[13px] text-faint">
                      {idx + 1}/{items.length}
                    </span>
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {item.choices.map((choice, i) => {
                      const selected = answers[item.id] === choice;
                      const isCorrectAnswer =
                        submitted && itemResult?.correct_answer === choice;
                      const isWrong =
                        submitted && selected && itemResult?.correct_answer !== choice;
                      const state = isCorrectAnswer
                        ? "border-positive/40 bg-positive-soft/60"
                        : isWrong
                          ? "border-negative/30 bg-negative-soft"
                          : selected
                            ? "border-ink bg-raised"
                            : "border-line hover:border-control hover:bg-raised";
                      return (
                        <label
                          key={i}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors ${state} ${
                            submitted ? "cursor-default" : ""
                          }`}
                        >
                          <input
                            type="radio"
                            name={item.id}
                            value={choice}
                            checked={selected}
                            disabled={submitted}
                            onChange={() =>
                              setAnswers((a) => ({ ...a, [item.id]: choice }))
                            }
                            className="sr-only"
                          />
                          <span
                            className={`num flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border text-[11px] ${
                              isCorrectAnswer
                                ? "border-positive/40 text-positive"
                                : isWrong
                                  ? "border-negative/30 text-negative"
                                  : "border-line text-faint"
                            }`}
                          >
                            {String.fromCharCode(65 + i)}
                          </span>
                          <span className="flex-1 text-ink">
                            <TutorMessage content={choice} />
                          </span>
                          {isCorrectAnswer ? (
                            <Pill tone="positive">Correct</Pill>
                          ) : null}
                          {isWrong ? <Pill tone="negative">Your answer</Pill> : null}
                        </label>
                      );
                    })}
                  </div>
                  {submitted && itemResult && !itemResult.correct ? (
                    <div className="mt-2.5 border-t border-rule pt-2 text-[13px] leading-5 text-muted">
                      <span>Correct answer: </span>
                      <TutorMessage content={itemResult.correct_answer} />
                      {itemResult.explanation ? (
                        <>
                          <span> — </span>
                          <TutorMessage content={itemResult.explanation} />
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <span className="text-[13px] text-faint">
                {submitted
                  ? "Answers checked."
                  : `${answered} of ${items.length} answered`}
              </span>
              <button
                type="button"
                onClick={submit}
                disabled={submitting || submitted || answered < items.length}
                className={btn("primary")}
              >
                {submitting ? "Checking…" : submitted ? "Checked" : "Check answers"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function TopicRow({
  name,
  note,
  score,
  selected,
  missing,
  disabled,
  onSelect,
}: {
  name: string;
  note: string;
  score: number | null;
  selected: boolean;
  missing: number;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      aria-pressed={selected}
      className={`flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors ${
        selected ? "bg-raised" : "hover:bg-raised"
      }`}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span
          className={`h-3.5 w-px shrink-0 ${selected ? "bg-ink" : "bg-transparent"}`}
          aria-hidden="true"
        />
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-ink">{name}</span>
            {selected ? (
              <span className="shrink-0 text-[13px] text-faint">Selected</span>
            ) : null}
          </span>
          <span
            className={`mt-0.5 block truncate text-[13px] ${
              missing > 0 ? "text-warning" : "text-faint"
            }`}
          >
            {note}
          </span>
        </span>
      </span>

      <span className="flex shrink-0 items-center gap-3">
        {score !== null ? (
          <>
            <span
              className="relative hidden h-1.5 w-24 rounded-full bg-track sm:block"
              aria-hidden="true"
            >
              <span
                className="block h-full rounded-full bg-accent"
                style={{ width: `${Math.max(score * 100, score > 0 ? 1 : 0)}%` }}
              />
              <span className="absolute -top-1 h-3.5 w-px bg-ink/35" style={{ left: "75%" }} />
            </span>
            <span className="num w-10 text-right text-[13px] text-ink">
              {pctValue(score)}%
            </span>
          </>
        ) : (
          <span className="text-[13px] text-faint">All topics</span>
        )}
      </span>
    </button>
  );
}
