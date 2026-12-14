"use client";

import { useEffect, useRef, useState } from "react";
import api from "@/lib/api";
import TutorMessage from "@/components/TutorMessage";
import { Notice, PageHead, PanelHead, btn } from "@/components/ui";
import { markValue, titleCase } from "@/lib/format";

type Topic = {
  topic_id?: string;
  topic?: string;
  name?: string;
  score?: number;
};

type Mark = {
  total_score?: number | null;
  max_score?: number | null;
  feedback?: string | null;
  graded_by?: string | null;
  scores?: { name?: string; score?: number; max?: number; comment?: string }[] | null;
};

type UploadedImage = { name: string; key: string };

const MAX_IMAGES = 5;

const TERMINAL_STATUSES = new Set(["graded", "failed", "needs_review"]);

function errorMessage(error: unknown, fallback: string): string {
  const detail =
    typeof error === "object" && error !== null && "response" in error
      ? (error as { response?: { data?: { detail?: string } } }).response?.data?.detail
      : undefined;
  return detail || (error instanceof Error ? error.message : fallback);
}

function statusText(status: string): string {
  if (status === "graded") return "Graded. Your mastery record has been updated.";
  if (status === "failed") return "Grading failed. Check the submission later or try again.";
  if (status === "needs_review") return "Needs review. A person will look at this one.";
  return "Grading. This usually takes a few seconds…";
}

export default function Submit() {
  const [text, setText] = useState("");
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicId, setTopicId] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [mark, setMark] = useState<Mark | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;
    api
      .get("/mastery/")
      .then((res) => {
        const rows: Topic[] = Array.isArray(res.data?.data) ? res.data.data : [];
        if (!activeRef.current) return;
        setTopics(rows);
        if (rows[0]?.topic_id) setTopicId(rows[0].topic_id);
      })
      .catch(() => {
        // Topic selection is optional; the submission still works without it.
      });
    return () => {
      activeRef.current = false;
    };
  }, []);

  async function pollForGrade(submissionId: string) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (!activeRef.current) return;

      const res = await api.get(`/submissions/${submissionId}`);
      const current = String(res.data?.status ?? "pending");
      if (!TERMINAL_STATUSES.has(current)) continue;

      setStatus(current === "graded" ? null : statusText(current));
      try {
        const markRes = await api.get(`/submissions/${submissionId}/mark`);
        if (activeRef.current) setMark(markRes.data as Mark);
      } catch {
        // Failed submissions may not have a mark.
      }
      return;
    }
    setStatus("Still grading. Check the submissions page again shortly.");
  }

  async function uploadFile(file: File): Promise<UploadedImage> {
    const presign = await api.post("/uploads/presigned", {
      filename: file.name,
      content_type: file.type,
    });
    const { upload_url: uploadUrl, key } = presign.data as {
      upload_url: string;
      key: string;
    };
    const put = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!put.ok) throw new Error(`Upload failed for ${file.name} (${put.status})`);
    return { name: file.name, key };
  }

  async function onFilesSelected(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    try {
      const room = Math.max(0, MAX_IMAGES - images.length);
      const chosen = Array.from(files).slice(0, room);
      const uploaded: UploadedImage[] = [];
      let uploadError: unknown = null;
      for (const file of chosen) {
        try {
          uploaded.push(await uploadFile(file));
        } catch (e: unknown) {
          uploadError = e;
        }
      }
      if (uploaded.length > 0) {
        setImages((prev) => [...prev, ...uploaded].slice(0, MAX_IMAGES));
      }
      if (uploadError) {
        setError(errorMessage(uploadError, "Unable to upload this photo."));
      } else if (files.length > room) {
        setError(`Up to ${MAX_IMAGES} images per submission.`);
      }
    } finally {
      setUploading(false);
    }
  }

  function removeImage(key: string) {
    setImages((prev) => prev.filter((img) => img.key !== key));
  }

  async function submit() {
    if (uploading) return;
    if (!text.trim() && images.length === 0) return;
    setLoading(true);
    setStatus("Submitted. The grader is working…");
    setMark(null);
    setError(null);
    try {
      const res = await api.post("/submissions/", {
        content_text: text,
        image_keys: images.map((img) => img.key),
        ...(topicId ? { topic_id: topicId } : {}),
      });
      setText("");
      setImages([]);
      await pollForGrade(String(res.data.id));
    } catch (submitError: unknown) {
      setStatus(null);
      setError(errorMessage(submitError, "Couldn't submit this work. Try again."));
    } finally {
      if (activeRef.current) setLoading(false);
    }
  }

  const canSubmit = !loading && !uploading && Boolean(text.trim() || images.length > 0);

  return (
    <div className="space-y-5">
      <PageHead
        title="Submit work"
        sub="Type a solution or add a photo. The grader marks it against the curriculum rubric and updates mastery."
      />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
      <section className="rounded-lg border border-line bg-surface">
        <div className="space-y-5 px-5 py-5">
          <div>
            <label
              htmlFor="topic"
              className="block text-sm font-medium text-ink"
            >
              Topic
            </label>
            <select
              id="topic"
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="mt-1.5 h-9 w-full rounded-md border border-control bg-surface px-2.5 text-sm text-ink outline-none focus-visible:outline-2 focus-visible:outline-ink sm:max-w-xs"
            >
              {topics.length === 0 && <option value="">General</option>}
              {topics.map((topic) => (
                <option key={topic.topic_id} value={topic.topic_id}>
                  {titleCase(topic.topic ?? topic.name)}
                  {typeof topic.score === "number"
                    ? ` · ${Math.round(topic.score * 100)}%`
                    : ""}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="solution"
              className="block text-sm font-medium text-ink"
            >
              Your solution
            </label>
            <textarea
              id="solution"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Show your working. For example: To solve 3x + 5 = 20, subtract 5 from both sides…"
              rows={10}
              className="mt-1.5 w-full resize-y rounded-md border border-control bg-surface p-3 text-sm leading-6 text-ink outline-none placeholder:text-faint focus-visible:outline-2 focus-visible:outline-ink"
            />
          </div>

          {images.length > 0 ? (
            <ul className="divide-y divide-line rounded-md border border-line">
              {images.map((img) => (
                <li
                  key={img.key}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
                >
                  <span className="truncate text-ink">{img.name}</span>
                  <button
                    type="button"
                    onClick={() => removeImage(img.key)}
                    className="shrink-0 text-[13px] font-medium text-muted hover:text-negative"
                    aria-label={`Remove ${img.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(e) => {
                  void onFilesSelected(e.currentTarget.files);
                  e.currentTarget.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading || images.length >= MAX_IMAGES}
                className={btn("secondary", "h-8")}
              >
                <PhotoIcon />
                {uploading ? "Uploading…" : "Add photos"}
              </button>
              <span className="text-[13px] text-faint">
                {images.length}/{MAX_IMAGES} added · graded with the rubric
              </span>
            </div>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className={btn("primary", "h-9 px-4")}
            >
              {loading ? "Grading…" : "Submit for grading"}
            </button>
          </div>
        </div>
      </section>

      {status ? <Notice>{status}</Notice> : null}
      {error ? <Notice tone="negative">{error}</Notice> : null}

      {mark ? (
        <section className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-ink">Grade</h2>
              <p className="mt-0.5 text-[13px] text-faint">Against the rubric</p>
            </div>
            <div className="num flex items-baseline gap-1 text-ink">
              <span className="text-3xl font-medium">
                {markValue(mark.total_score)}
              </span>
              <span className="text-sm text-faint">/ {markValue(mark.max_score)}</span>
            </div>
          </div>

          {mark.graded_by === "unavailable" ? (
            <div className="px-5 pb-4">
              <Notice tone="warning">
                <TutorMessage content={mark.feedback ?? ""} />
              </Notice>
            </div>
          ) : mark.feedback ? (
            <p className="max-w-prose whitespace-pre-wrap px-5 pb-4 text-sm leading-6 text-muted">
              <TutorMessage content={mark.feedback} />
            </p>
          ) : null}

          {Array.isArray(mark.scores) && mark.scores.length > 0 ? (
            <div className="border-t border-rule px-5 py-4">
              <PanelHead title="Criteria" />
              <ul className="mt-3 divide-y divide-line border-t border-line">
                {mark.scores.map((s, i) => (
                  <li
                    key={`${s.name ?? "criterion"}-${i}`}
                    className="flex items-start justify-between gap-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm text-ink">
                        {s.name ?? "Criterion"}
                      </div>
                      {s.comment ? (
                        <p className="mt-0.5 text-[13px] leading-5 text-faint">
                          <TutorMessage content={s.comment} />
                        </p>
                      ) : null}
                    </div>
                    <span className="num shrink-0 text-sm text-ink">
                      {markValue(s.score)}
                      <span className="text-faint"> / {markValue(s.max)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}
        </div>

        <aside className="space-y-4">
          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <div className="border-b border-rule px-5 py-3">
              <PanelHead title="What gets marked" />
            </div>
            <ul className="divide-y divide-rule">
              {[
                { label: "Method", body: "The steps that lead to the answer." },
                { label: "Accuracy", body: "The final answer against the topic." },
                {
                  label: "Explanation",
                  body: "Why each step follows from the one before it.",
                },
              ].map((row) => (
                <li key={row.label} className="px-5 py-3">
                  <div className="text-sm font-medium text-ink">{row.label}</div>
                  <p className="mt-0.5 text-[13px] leading-5 text-faint">{row.body}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="overflow-hidden rounded-lg border border-line bg-surface">
            <div className="border-b border-rule px-5 py-3">
              <PanelHead title="After grading" />
            </div>
            <div className="space-y-3 px-5 py-4 text-[13px] leading-5 text-muted">
              <p>The mark updates the topic&apos;s mastery score, not the whole average.</p>
              <p>75% is the line where a topic counts as mastered.</p>
              <p>The graded work stays in Submissions, with its rubric.</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function PhotoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <rect x="1" y="2" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="5" cy="5.5" r="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2 10l3-3 2.5 2.5L10 6l2 2" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}
