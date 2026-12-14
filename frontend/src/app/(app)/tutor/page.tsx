"use client";

import { useEffect, useRef, useState } from "react";
import api, { API_BASE, getAuthHeaders } from "@/lib/api";
import TutorMessage from "@/components/TutorMessage";
import TutorVisual, { type VisualSpec } from "@/components/TutorVisual";
import { Notice, PageHead, btn } from "@/components/ui";
import { pctValue, titleCase } from "@/lib/format";

type Topic = {
  topic_id?: string;
  topic?: string;
  name?: string;
  score?: number;
  ready?: boolean;
  missing_prerequisites?: { name: string }[];
};

const WELCOME_MESSAGE =
  "I'm your math tutor. Bring me a problem and I'll ask the questions that get you to the answer yourself.";

const SUGGESTIONS = [
  "Help me solve 3x + 5 = 20",
  "Explain how to add fractions with different denominators",
  "I got 6 for a ratio problem. Is that right?",
  "Walk me through finding the area of a circle",
];

export default function Tutor() {
  const [messages, setMessages] = useState<
    { role: "user" | "assistant"; content: string; visual?: VisualSpec }[]
  >([
    {
      role: "assistant",
      content: WELCOME_MESSAGE,
    },
  ]);
  const [msg, setMsg] = useState("");
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicId, setTopicId] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const requestedTopicId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("topic_id")
        : null;
    api
      .get("/mastery/")
      .then((res) => {
        if (!alive) return;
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
        // Topic selection is optional; the tutor still works without it.
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .get("/tutor/history")
      .then((res) => {
        if (!alive) return;
        const raw: unknown = Array.isArray(res.data) ? res.data : res.data?.messages;
        const cleaned: { role: "user" | "assistant"; content: string; visual?: VisualSpec }[] =
          Array.isArray(raw)
            ? raw.flatMap((item) => {
                if (!item || typeof item !== "object") return [];
                const { role, content, visual } = item as {
                  role?: unknown;
                  content?: unknown;
                  visual?: unknown;
                };
                if (!((role === "user" || role === "assistant") && typeof content === "string")) {
                  return [];
                }
                const message: { role: "user" | "assistant"; content: string; visual?: VisualSpec } = {
                  role,
                  content,
                };
                if (visual && typeof visual === "object") {
                  message.visual = visual as VisualSpec;
                }
                return [message];
              })
          : [];
        if (cleaned.length > 0) {
          setMessages(cleaned);
        }
      })
      .catch(() => {
        // Keep the welcome state if history is unavailable; sending still
        // uses the backend's server-side session memory.
      })
      .finally(() => {
        if (alive) setHistoryLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  async function send() {
    if (!msg.trim() || loading || !historyLoaded) return;
    const userMsg = msg.trim();
    setMessages((m) => [...m, { role: "user", content: userMsg }]);
    setMsg("");
    setLoading(true);
    setStreaming(true);

    const assistantIdx = messages.length + 1;
    setMessages((m) => [...m, { role: "assistant", content: "" }]);

    try {
      const res = await fetch(`${API_BASE}/tutor/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({
          message: userMsg,
          ...(topicId ? { topic_id: topicId } : {}),
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        let detail = body;
        try {
          const parsed = JSON.parse(body);
          if (typeof parsed.detail === "string") detail = parsed.detail;
        } catch {}
        throw new Error(
          detail
            ? `Tutor request failed (${res.status}): ${detail}`
            : `Tutor request failed (${res.status})`
        );
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let full = "";
      let buffer = "";
      let receivedVisual = false;

      const handleEvent = (event: string) => {
        if (!event.startsWith("data: ")) return;
        const data = event.slice(6);
        if (data === "[DONE]") return;
        try {
          const j = JSON.parse(data);
          if (typeof j.token === "string") {
            full += j.token;
            setMessages((m) => {
              const next = [...m];
              next[assistantIdx] = {
                role: "assistant",
                content: full,
                visual: next[assistantIdx]?.visual,
              };
              return next;
            });
          } else if (j.visual && typeof j.visual === "object") {
            receivedVisual = true;
            const visual = j.visual as VisualSpec;
            setMessages((m) => {
              const next = [...m];
              next[assistantIdx] = {
                role: "assistant",
                content: next[assistantIdx]?.content ?? full,
                visual,
              };
              return next;
            });
          }
        } catch {}
      };

      while (reader) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const event of events) handleEvent(event);
        if (done) break;
      }
      handleEvent(buffer);

      if (!full && !receivedVisual) {
        throw new Error("The tutor returned an empty response. Please try again.");
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "The tutor is unavailable. Please try again.";
      setMessages((m) => {
        const next = [...m];
        next[assistantIdx] = {
          role: "assistant",
          content: message,
          visual: next[assistantIdx]?.visual,
        };
        return next;
      });
    } finally {
      setLoading(false);
      setStreaming(false);
    }
  }

  const activeTopic = topics.find((t) => t.topic_id === topicId);
  const missing = activeTopic?.missing_prerequisites ?? [];
  const untouched =
    messages.length === 1 && messages[0].content === WELCOME_MESSAGE;

  return (
    <div className="space-y-4">
      <PageHead
        title="Tutor"
        sub="Socratic guidance: questions first, answers when you have earned them."
        actions={<span className="text-[13px] text-faint">Socratic mode</span>}
      />

      {missing.length > 0 ? (
        <Notice tone="warning">
          {titleCase(activeTopic?.topic ?? activeTopic?.name)} is still blocked by{" "}
          {missing.map((p) => titleCase(p.name)).join(", ")}. The tutor works at
          the level your record shows.
        </Notice>
      ) : null}

      <section className="flex h-[calc(100dvh-12rem)] min-h-[460px] flex-col overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule px-5 py-2.5">
          <div className="flex items-center gap-2.5">
            <label htmlFor="tutor-topic" className="text-[13px] text-faint">
              Topic
            </label>
            <select
              id="tutor-topic"
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="h-8 max-w-[220px] rounded-md border border-control bg-surface px-2 text-[13px] text-ink outline-none focus-visible:outline-2 focus-visible:outline-ink"
            >
              <option value="">General mathematics</option>
              {topics.map((t) => (
                <option key={t.topic_id} value={t.topic_id}>
                  {titleCase(t.topic ?? t.name)}
                </option>
              ))}
            </select>
          </div>
          <span className="text-[13px] text-faint">
            {activeTopic ? (
              <>
                Mastery <span className="num text-ink">{pctValue(activeTopic.score)}%</span>
                {missing.length > 0 ? " · prerequisite open" : " · one step at a time"}
              </>
            ) : (
              "One step at a time"
            )}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4">
          <div
            className={`flex min-h-full flex-col gap-4 ${
              untouched ? "justify-center" : "justify-end"
            }`}
          >
            <div className="space-y-3">
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {m.role === "assistant" ? (
                    <div className="max-w-[88%]">
                      <div className="mb-1 text-[13px] font-medium text-faint">Tutor</div>
                      <div className="whitespace-pre-wrap rounded-lg border border-line bg-raised px-3.5 py-2.5 text-sm leading-6 text-ink">
                        {m.content ? (
                          <TutorMessage content={m.content} />
                        ) : m.visual ? null : (
                          <span className="text-faint">Writing a reply…</span>
                        )}
                        {m.visual ? <TutorVisual spec={m.visual} /> : null}
                      </div>
                    </div>
                  ) : (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-ink px-3.5 py-2.5 text-sm leading-6 text-surface">
                      {m.content}
                    </div>
                  )}
                </div>
              ))}
              <div ref={endRef} />
            </div>

            {untouched ? (
              <div className="mx-auto w-full max-w-lg border-t border-rule pt-4">
                <p className="text-[13px] font-medium text-muted">
                  Start with the step you are stuck on
                </p>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setMsg(s)}
                      className="rounded-md border border-line bg-surface px-3 py-2 text-left text-[13px] leading-5 text-muted transition-colors hover:border-control hover:text-ink"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-[13px] leading-5 text-faint">
                  Bring your working, not only the final answer. The tutor reads
                  it before replying.
                </p>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-end gap-2 border-t border-rule px-4 py-3">
          <input
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Ask about the step you're stuck on…"
            disabled={loading || !historyLoaded}
            aria-label="Message the tutor"
            className="h-10 min-w-0 flex-1 rounded-md border border-control bg-surface px-3 text-sm text-ink outline-none placeholder:text-faint focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-60"
          />
          <button
            type="button"
            onClick={send}
            disabled={loading || !historyLoaded || !msg.trim()}
            className={btn("primary", "h-10 px-4")}
          >
            {streaming ? "Replying…" : "Send"}
          </button>
        </div>
      </section>
    </div>
  );
}
