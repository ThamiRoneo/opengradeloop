/** Chrome ends a continuous session on its own. Wait before reconnecting so a
 * stop on pointerdown can cancel the restart. Calling start() inside onend
 * makes Chrome end again immediately and drops the click on the stop button.
 */
export const SPEECH_RESTART_DELAY_MS = 200;

export const MICROPHONE_BLOCKED_MESSAGE =
  "Microphone access was blocked. Allow microphone access for this site in your browser settings and try again.";

export const NO_MICROPHONE_MESSAGE =
  "No microphone was found. Check your microphone and try again.";

export const SPEECH_NETWORK_MESSAGE =
  "Voice input needs an internet connection. Check your connection and try again.";

export const SPEECH_START_FAILED_MESSAGE = "Voice input could not start. Try again.";

export function speechErrorForCode(code: string): string {
  switch (code) {
    case "not-allowed":
      return MICROPHONE_BLOCKED_MESSAGE;
    case "audio-capture":
      return NO_MICROPHONE_MESSAGE;
    case "network":
      return SPEECH_NETWORK_MESSAGE;
    default:
      return `Voice input error (${code || "unknown"}). Try again.`;
  }
}

export type SpeechRecognizer = {
  start: () => void;
  abort: () => void;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
};

export type SpeechSessionHandlers = {
  onListeningChange: (listening: boolean) => void;
  onError: (message: string) => void;
  onCommitInterim: () => void;
  onFallbackToMediaRecorder: () => void;
};

export type SpeechSession = {
  start: () => void;
  stop: () => void;
  dispose: () => void;
};

type SessionPhase = "idle" | "listening" | "stopped" | "failed";

export function createSpeechSession(
  recognition: SpeechRecognizer,
  handlers: SpeechSessionHandlers,
  options?: { restartDelayMs?: number },
): SpeechSession {
  const restartDelayMs = options?.restartDelayMs ?? SPEECH_RESTART_DELAY_MS;
  let phase: SessionPhase = "idle";
  let restartTimer: ReturnType<typeof setTimeout> | null = null;

  const clearRestart = () => {
    if (restartTimer === null) return;
    clearTimeout(restartTimer);
    restartTimer = null;
  };

  const fail = (message: string) => {
    phase = "failed";
    clearRestart();
    handlers.onListeningChange(false);
    handlers.onError(message);
  };

  const restart = () => {
    restartTimer = null;
    if (phase !== "listening") return;
    try {
      recognition.start();
    } catch {
      fail(SPEECH_START_FAILED_MESSAGE);
    }
  };

  recognition.onerror = (event) => {
    if (phase !== "listening") return;
    const code = event.error ?? "";
    if (code === "no-speech" || code === "aborted") return;
    if (code === "service-not-allowed") {
      phase = "stopped";
      clearRestart();
      handlers.onListeningChange(false);
      handlers.onFallbackToMediaRecorder();
      return;
    }
    fail(speechErrorForCode(code));
  };

  recognition.onend = () => {
    if (phase !== "listening") return;
    clearRestart();
    restartTimer = setTimeout(restart, restartDelayMs);
  };

  return {
    start() {
      if (phase === "listening") return;
      clearRestart();
      phase = "listening";
      try {
        recognition.start();
      } catch {
        fail(SPEECH_START_FAILED_MESSAGE);
        return;
      }
      handlers.onListeningChange(true);
    },
    stop() {
      if (phase !== "listening") return;
      phase = "stopped";
      clearRestart();
      handlers.onCommitInterim();
      handlers.onListeningChange(false);
      try {
        recognition.abort();
      } catch {
        // The session is already stopped. A throw from abort must not restart it.
      }
    },
    dispose() {
      phase = "stopped";
      clearRestart();
      try {
        recognition.abort();
      } catch {
        // Unmount only needs the recognizer to release the microphone.
      }
    },
  };
}
