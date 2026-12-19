"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Paperclip, SendHorizontal, Square, X } from "lucide-react";
import api, { API_BASE, getAuthHeaders } from "@/lib/api";
import TutorMessage from "@/components/TutorMessage";
import TutorVisual, { type VisualSpec } from "@/components/TutorVisual";
import { PageHead, btn } from "@/components/ui";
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

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

type SpeechRecognitionAlternativeLike = {
  transcript: string;
};

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
};

type SpeechRecognitionResultListLike = {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
};

type SpeechRecognitionEventLike = Event & {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
};

type SpeechRecognitionErrorEventLike = Event & {
  error: string;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

async function downscaleImage(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.type === "image/jpeg") {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
      type: "image/jpeg",
    });
  } catch {
    return file;
  }
}

function ThinkingDots() {
  return (
    <span className="tutor-thinking-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function ListeningBars() {
  return (
    <span className="tutor-listen-bars" aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

function TutorReplyStatus({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-faint" role="status" aria-live="polite">
      <span>{label}</span>
      <ThinkingDots />
    </span>
  );
}

export default function Tutor() {
  type ChatMessage = {
    role: "user" | "assistant";
    content: string;
    image?: string;
    visual?: VisualSpec;
    error?: boolean;
    retryText?: string;
    retryImageKey?: string;
  };
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [msg, setMsg] = useState("");
  const [pendingImage, setPendingImage] = useState<{
    key: string;
    previewUrl: string;
  } | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [attachError, setAttachError] = useState("");
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [topicId, setTopicId] = useState("");
  const [speechSupported] = useState(() => {
    if (typeof window === "undefined") return false;
    return getSpeechRecognitionCtor() !== null || typeof MediaRecorder !== "undefined";
  });
  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [speechError, setSpeechError] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restoreFocusRef = useRef(false);
  const msgRef = useRef("");
  const endRef = useRef<HTMLDivElement>(null);
  const interimRef = useRef("");
  const finalSpeechRef = useRef("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const userStoppedSpeechRef = useRef(false);

  useEffect(() => {
    msgRef.current = msg;
  }, [msg]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    api
      .get("/mastery/")
      .then((r) => {
        const raw = r.data?.data ?? r.data ?? [];
        const loaded = Array.isArray(raw) ? raw : [];
        setTopics(loaded);
        const ready = loaded.filter((t: Topic) => t.ready && t.topic_id);
        if (ready.length > 0) {
          ready.sort((a: Topic, b: Topic) => (a.score ?? 1) - (b.score ?? 1));
          if (ready[0].topic_id) setTopicId(ready[0].topic_id);
        }
      })
      .catch(() => setTopics([]));
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get("/tutor/history")
      .then(async (r) => {
        const history = (r.data ?? []) as {
          role: "user" | "assistant";
          content: string;
          image_key?: string;
          visual?: unknown;
        }[];
        const hydrated = await Promise.all(
          history.map(async (message) => {
            let image: string | undefined;
            if (message.image_key) {
              try {
                const access = await api.get("/uploads/access", {
                  params: { key: message.image_key },
                });
                image = access.data?.url as string | undefined;
              } catch {
                image = undefined;
              }
            }
            return {
              role: message.role,
              content: message.content,
              image,
              visual: (message.visual ?? undefined) as VisualSpec | undefined,
            };
          }),
        );
        if (active) setMessages(hydrated);
      })
      .catch(() => {
        if (active) setMessages([]);
      })
      .finally(() => {
        if (active) setHistoryLoaded(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  useEffect(() => {
    return () => {
      if (pendingImage?.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(pendingImage.previewUrl);
      }
    };
  }, [pendingImage]);

  async function onPickImage(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setAttachError("Use a PNG, JPG, or WebP photo.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setAttachError("Photo is too large (10 MB max).");
      return;
    }
    setAttachError("");
    setUploadingImage(true);
    try {
      const prepared = await downscaleImage(file);
      const presign = await api.post("/uploads/presigned", {
        filename: prepared.name,
        content_type: prepared.type || "image/jpeg",
      });
      const { upload_url, key } = presign.data as {
        upload_url: string;
        key: string;
      };
      const upload = await fetch(upload_url, {
        method: "PUT",
        headers: {
          "Content-Type": prepared.type || "image/jpeg",
          ...(await getAuthHeaders()),
        },
        body: prepared,
      });
      if (!upload.ok) throw new Error("Upload failed");
      if (pendingImage?.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(pendingImage.previewUrl);
      }
      setPendingImage({ key, previewUrl: URL.createObjectURL(prepared) });
    } catch {
      setAttachError("Photo upload did not go through. Try again.");
    } finally {
      setUploadingImage(false);
    }
  }

  function commitInterimTranscript() {
    const cleaned = interimRef.current.trim();
    interimRef.current = "";
    setInterimTranscript("");
    if (!cleaned) return;
    setMsg((prev) => {
      const base = prev.trimEnd();
      return base ? `${base} ${cleaned}` : cleaned;
    });
  }

  function stopListening(commitInterim = true) {
    userStoppedSpeechRef.current = true;
    if (mediaRecorderRef.current) {
      void stopMediaRecording();
      return;
    }
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onend = () => {
        if (commitInterim) commitInterimTranscript();
        setListening(false);
        setInterimTranscript("");
      };
      recognition.onerror = () => {
        if (commitInterim) commitInterimTranscript();
        setListening(false);
        setInterimTranscript("");
      };
      try {
        recognition.stop();
      } catch {
        if (commitInterim) commitInterimTranscript();
        setListening(false);
        setInterimTranscript("");
      }
    } else {
      if (commitInterim) commitInterimTranscript();
      setListening(false);
    }
  }

  async function transcribeBlob(blob: Blob) {
    const form = new FormData();
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('wav') ? 'wav' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    form.append('file', blob, `speech.${ext}`);
    const authHeaders = await getAuthHeaders();
    if (!('Authorization' in authHeaders)) {
      throw new Error('You need to be signed in before using voice input.');
    }
    const response = await fetch(`${API_BASE}/tutor/transcribe`, {
      method: 'POST',
      headers: { ...authHeaders },
      body: form,
    });
    if (!response.ok) {
      let detail = '';
      try {
        const data = (await response.clone().json()) as { detail?: string; message?: string; error?: { message?: string } };
        detail = data?.error?.message || data?.detail || data?.message || '';
      } catch {}
      throw new Error(detail || `Transcription failed (${response.status})`);
    }
    const data = (await response.json()) as { text?: string };
    return (data.text || '').trim();
  }

  async function stopMediaRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      setListening(false);
      return;
    }
    mediaRecorderRef.current = null;
    await new Promise<void>((resolve) => {
      recorder.onstop = async () => {
        try {
          const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          mediaChunksRef.current = [];
          if (blob.size > 0) {
            setSpeechError('');
            const text = await transcribeBlob(blob);
            if (text) {
              setMsg((prev) => {
                const base = prev.trimEnd();
                return base ? `${base} ${text}` : text;
              });
            } else {
              setSpeechError('No speech was detected. Try again.');
            }
          }
        } catch (err) {
          setSpeechError(err instanceof Error ? err.message : 'Could not transcribe audio. Please type your message instead.');
        } finally {
          mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
          mediaStreamRef.current = null;
          setListening(false);
          setInterimTranscript('');
          interimRef.current = '';
        }
        resolve();
      };
      try {
        if (recorder.state !== 'inactive') recorder.stop();
        else resolve();
      } catch {
        setListening(false);
        resolve();
      }
    });
  }

  async function startMediaRecording() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setSpeechError('Voice input is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) mediaChunksRef.current.push(e.data);
      };
      recorder.onerror = () => {
        setSpeechError('Could not record audio. Try again.');
        setListening(false);
      };
      recorder.onstart = () => {
        setListening(true);
        setSpeechError('');
        setInterimTranscript('');
      };
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recorder.start();
      composerRef.current?.focus({ preventScroll: true });
    } catch {
      setSpeechError('Microphone access was blocked. Allow microphone access for this site in your browser settings and try again.');
      setListening(false);
    }
  }

  async function startListening() {
    if (loading || uploadingImage || listening) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      await startMediaRecording();
      return;
    }

    setSpeechError("");
    setInterimTranscript("");
    interimRef.current = "";
    finalSpeechRef.current = "";

    // Request microphone permission only when needed to avoid startup delay.
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        let needsPrompt = true;
        const permission = (navigator as Navigator & { permissions?: { query: (d: { name: "microphone" }) => Promise<{ state: string }> } }).permissions;
        if (permission?.query) {
          try {
            const status = await permission.query({ name: "microphone" as PermissionName });
            needsPrompt = status.state === "prompt";
            if (status.state === "denied") {
              setSpeechError("Microphone access was blocked. Allow microphone access for this site in your browser settings and try again.");
              return;
            }
          } catch {
            // Permissions API unsupported for microphone; fall back to getUserMedia.
          }
        }
        if (needsPrompt) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((track) => track.stop());
        }
      } catch {
        setSpeechError("Microphone access was blocked. Allow microphone access for this site in your browser settings and try again.");
        return;
      }
    }

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalText += transcript;
        else interimText += transcript;
      }
      const cleanedFinal = finalText.trim();
      if (cleanedFinal && cleanedFinal !== finalSpeechRef.current) {
        const previous = finalSpeechRef.current;
        finalSpeechRef.current = cleanedFinal;
        interimRef.current = "";
        setInterimTranscript("");
        setMsg((prev) => {
          const base = prev.trimEnd();
          if (previous && base.endsWith(previous)) {
            const trimmedBase = base.slice(0, base.length - previous.length).trimEnd();
            return trimmedBase ? `${trimmedBase} ${cleanedFinal}` : cleanedFinal;
          }
          if (base.endsWith(cleanedFinal)) return prev;
          return base ? `${base} ${cleanedFinal}` : cleanedFinal;
        });
        return;
      }
      const cleanedInterim = interimText.trim();
      interimRef.current = cleanedInterim;
      setInterimTranscript(cleanedInterim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      const code = event.error;
      if (code === "not-allowed") {
        setSpeechError("Microphone access was blocked. Allow microphone access for this site in your browser settings and try again.");
      } else if (code === "service-not-allowed") {
        // Fallback to server-side transcription when browser speech service is blocked.
        recognitionRef.current = null;
        interimRef.current = "";
        setListening(false);
        setInterimTranscript("");
        void startMediaRecording();
        return;
      } else if (code === "no-speech") {
        setSpeechError("No speech was detected. Try again.");
      } else if (code === "audio-capture") {
        setSpeechError("No microphone was found. Check your microphone and try again.");
      } else if (code === "network") {
        setSpeechError("Voice input needs an internet connection. Check your connection and try again.");
      } else if (code === "aborted") {
        setSpeechError("");
      } else {
        setSpeechError(`Voice input error (${code || "unknown"}). Try again.`);
      }
      recognitionRef.current = null;
      interimRef.current = "";
      setListening(false);
      setInterimTranscript("");
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        if (!userStoppedSpeechRef.current) {
          // Some browsers end continuous recognition after silence; restart.
          try {
            recognition.start();
            return;
          } catch {
            // fall through to cleanup
          }
        }
        recognitionRef.current = null;
        commitInterimTranscript();
        setListening(false);
      }
    };

    recognitionRef.current = recognition;
    userStoppedSpeechRef.current = false;
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setSpeechError("Voice input could not start. Try again.");
    }
  }

  function toggleListening() {
    if (listening) {
      stopListening();
      return;
    }
    void startListening();
  }

  async function retrySend(index: number) {
    const failed = messages[index];
    if (!failed || failed.role !== "assistant" || !failed.error) return;
    const text = failed.retryText ?? "";
    const imageKey = failed.retryImageKey;
    // Remove failed assistant message and resend.
    setMessages((p) => p.filter((_, i) => i !== index));
    await sendInternal(text, imageKey);
  }

  async function send(text?: string) {
    const content = (text ?? msg).trim();
    if ((!content && !pendingImage) || loading || !historyLoaded || uploadingImage || listening) return;

    const active = typeof document !== "undefined" ? document.activeElement : null;
    restoreFocusRef.current =
      active === composerRef.current ||
      (active instanceof HTMLElement && active.dataset.tutorSend === "true");

    const imageKey = pendingImage?.key;
    const imagePreview = pendingImage?.previewUrl;
    const userMsg = {
      role: "user" as const,
      content,
      image: imagePreview,
    };
    setMessages((p) => [...p, userMsg]);
    setMsg("");
    setPendingImage(null);
    setAttachError("");
    setSpeechError("");
    await sendInternal(content, imageKey, imagePreview);
  }

  async function sendInternal(content: string, imageKey?: string, _imagePreview?: string) {
    if (loading || !historyLoaded || uploadingImage || listening) return;
    setLoading(true);
    setStreaming(true);
    setMessages((p) => [...p, { role: "assistant", content: "" }]);

    try {
      const authHeaders = await getAuthHeaders();
      if (!("Authorization" in authHeaders)) {
        throw new Error("You need to be signed in before using the tutor.");
      }
      const response = await fetch(`${API_BASE}/tutor/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders,
        },
        body: JSON.stringify({
          message: content,
          ...(imageKey ? { image_key: imageKey } : {}),
          ...(topicId ? { topic_id: topicId } : {}),
        }),
      });
      if (!response.ok || !response.body) {
        let detail = "";
        try {
          const data = (await response.clone().json()) as { detail?: string; message?: string; error?: { message?: string } };
          detail =
            data?.error?.message ||
            data?.detail ||
            data?.message ||
            "";
        } catch {
          // ignore parse errors
        }
        throw new Error(detail || `Tutor request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let sawAssistantText = false;
      let sawVisual = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const event of events) {
          const line = event
            .split("\n")
            .find((entry) => entry.startsWith("data: "));
          if (!line) continue;
          const raw = line.slice(6).trim();
          if (raw === "[DONE]") break;
          let payload: {
            token?: string;
            visual?: unknown;
            error?: string;
            done?: boolean;
          };
          try {
            payload = JSON.parse(raw) as typeof payload;
          } catch {
            continue;
          }
          if (payload.error) throw new Error(payload.error);
          if (payload.token) {
            sawAssistantText = true;
            const token = payload.token;
            setMessages((p) => {
              const next = [...p];
              const last = next[next.length - 1];
              if (last?.role === "assistant") {
                next[next.length - 1] = {
                  ...last,
                  content: last.content + token,
                };
              }
              return next;
            });
          }
          if (Object.prototype.hasOwnProperty.call(payload, "visual")) {
            const visual = payload.visual as VisualSpec | null;
            if (visual) sawVisual = true;
            setMessages((p) => {
              const next = [...p];
              const last = next[next.length - 1];
              if (last?.role === "assistant") {
                next[next.length - 1] = {
                  ...last,
                  visual: visual ?? undefined,
                };
              }
              return next;
            });
          }
          if (payload.done) break;
        }
      }

      if (!sawAssistantText && !sawVisual) {
        throw new Error("Tutor returned an empty response");
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Something went wrong. Try again in a moment.";
      setMessages((p) => {
        const next = [...p];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = {
            ...last,
            content: message === "Tutor request failed" ? "Something went wrong. Try again in a moment." : message,
            error: true,
            retryText: content,
            retryImageKey: imageKey,
          };
        }
        return next;
      });
    } finally {
      setLoading(false);
      setStreaming(false);
      if (restoreFocusRef.current) {
        requestAnimationFrame(() => {
          const activeEl = document.activeElement;
          const movedAway =
            activeEl &&
            activeEl !== document.body &&
            activeEl !== document.documentElement &&
            activeEl !== composerRef.current;
          if (!movedAway) {
            composerRef.current?.focus({ preventScroll: true });
          }
        });
      }
    }
  }

  const hasStarted = messages.length > 0;
  const composerDisabled = loading || !historyLoaded || uploadingImage || listening;
  const canSend = !composerDisabled && (!!msg.trim() || !!pendingImage);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHead
        title="Tutor"
        sub="A place to think through a problem, not a place to collect an answer."
      />

      <section className="mt-6 flex h-[calc(100dvh-11rem)] min-h-[32rem] flex-col overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
          <div className="text-[13px] text-muted">Socratic mode, on by default</div>
          <label className="flex items-center gap-2 text-[13px] text-muted">
            <span>Topic</span>
            <select
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              aria-label="Tutor topic"
              className="h-8 max-w-[16rem] rounded-md border border-control bg-surface px-2 text-sm text-ink"
            >
              <option value="">General</option>
              {topics
                .filter((t) => t.ready && t.topic_id)
                .map((t) => (
                  <option key={t.topic_id} value={t.topic_id}>
                    {titleCase(t.topic || t.name || "Topic")} (
                    {pctValue(t.score ?? 0)}%)
                  </option>
                ))}
            </select>
          </label>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-2xl space-y-4">
            {!hasStarted ? (
              <div className="pt-10">
                <div className="max-w-[36rem] text-[15px] leading-7 text-ink">
                  {WELCOME_MESSAGE}
                </div>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      disabled={!historyLoaded || loading || uploadingImage || listening}
                      className="rounded-md border border-line bg-surface px-3 py-2.5 text-left text-[13px] leading-5 text-muted hover:border-control hover:bg-raised hover:text-ink disabled:opacity-60"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="mt-6 text-[13px] leading-5 text-faint">
                  Bring your working, not only the final answer. The tutor reads
                  it before replying.
                </p>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  className={
                    m.role === "user"
                      ? "flex justify-end"
                      : "border-l-2 border-line pl-4"
                  }
                >
                  {m.role === "user" ? (
                    <div className="max-w-[85%] rounded-lg border border-line bg-raised px-3.5 py-2.5 text-sm leading-6 text-ink">
                      {m.image ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- user upload/local preview */
                        <img
                          src={m.image}
                          alt="Your uploaded working"
                          className="mb-2 max-h-56 rounded-md object-contain"
                        />
                      ) : null}
                      {m.content ? <div>{m.content}</div> : null}
                    </div>
                  ) : (
                    <div className="max-w-[42rem] text-[15px] leading-7 text-muted">
                      {m.content ? (
                        <TutorMessage content={m.content} />
                      ) : m.visual ? null : (
                        <TutorReplyStatus label="Thinking" />
                      )}
                      {m.visual ? <TutorVisual spec={m.visual} /> : null}
                      {m.error ? (
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() => void retrySend(i)}
                            disabled={loading}
                            className="text-[13px] font-medium text-ink underline-offset-2 hover:underline disabled:opacity-50"
                          >
                            Retry
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>
        </div>

        <div className="border-t border-rule px-4 py-3">
          {pendingImage ? (
            <div className="mb-2 flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
              <img
                src={pendingImage.previewUrl}
                alt="Attached working"
                className="h-12 w-12 rounded-md object-cover"
              />
              <span className="text-[13px] text-muted">
                {uploadingImage ? "Uploading photo…" : "Photo attached"}
              </span>
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => setPendingImage(null)}
                className="grid h-7 w-7 place-items-center rounded-md border border-line text-muted transition-colors hover:bg-raised hover:text-ink"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {attachError ? (
            <p className="mb-2 text-[13px] text-negative">{attachError}</p>
          ) : null}

          {speechError ? (
            <p className="mb-2 text-[13px] text-negative" role="status" aria-live="polite">
              {speechError}
            </p>
          ) : null}

          {listening ? (
            <div className="mb-2 flex items-center gap-2 text-[13px] text-muted" role="status" aria-live="polite">
              <span className="relative inline-flex h-2 w-2">
                <span className="tutor-listen-ring absolute inset-0 rounded-full bg-negative/40" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-negative" />
              </span>
              <span>Listening</span>
              <ListeningBars />
              {interimTranscript ? (
                <span className="truncate text-faint">“{interimTranscript}”</span>
              ) : (
                <span className="text-faint">Speak, then stop when you’re done.</span>
              )}
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label="Attach a photo of your working"
              onChange={(e) => {
                void onPickImage(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Attach a photo of your working"
              title="Attach a photo of your working"
              disabled={loading || uploadingImage || !!pendingImage || listening}
              onClick={() => fileInputRef.current?.click()}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-control text-muted transition-colors hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-50"
            >
              <Paperclip className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>

            {speechSupported ? (
              <button
                type="button"
                aria-label={listening ? "Stop recording" : "Start voice input"}
                title={listening ? "Stop recording" : "Voice input"}
                aria-pressed={listening}
                disabled={loading || uploadingImage || !historyLoaded}
                onMouseDown={(e) => e.preventDefault()}
                onClick={toggleListening}
                className={
                  listening
                    ? "relative grid h-10 w-10 shrink-0 place-items-center rounded-md border border-negative/30 bg-negative-soft text-negative transition-colors hover:bg-negative-soft/80 disabled:pointer-events-none disabled:opacity-50"
                    : "grid h-10 w-10 shrink-0 place-items-center rounded-md border border-control text-muted transition-colors hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-50"
                }
              >
                {listening ? (
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
                )}
              </button>
            ) : null}

            <input
              ref={composerRef}
              value={msg}
              onChange={(e) => {
                setMsg(e.target.value);
                if (speechError) setSpeechError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={listening ? "Listening… you can also type here" : "Ask about the step you're stuck on…"}
              disabled={loading || !historyLoaded || uploadingImage}
              aria-label="Message the tutor"
              className="h-10 min-w-0 flex-1 rounded-md border border-control bg-surface px-3 text-sm text-ink outline-none placeholder:text-faint transition-colors focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-60"
            />
            <button
              type="button"
              data-tutor-send="true"
              onClick={() => void send()}
              disabled={!canSend}
              className={btn("primary", "h-10 min-w-[5.5rem] px-4")}
            >
              {streaming ? (
                <span className="inline-flex items-center gap-2">
                  <ThinkingDots />
                  <span>Replying</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <SendHorizontal className="h-4 w-4" aria-hidden="true" />
                  <span>Send</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
