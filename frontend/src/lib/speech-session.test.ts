import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MICROPHONE_BLOCKED_MESSAGE,
  NO_MICROPHONE_MESSAGE,
  SPEECH_NETWORK_MESSAGE,
  SPEECH_RESTART_DELAY_MS,
  SPEECH_START_FAILED_MESSAGE,
  createSpeechSession,
  type SpeechRecognizer,
  type SpeechSessionHandlers,
} from "./speech-session";

type FakeRecognition = SpeechRecognizer & {
  emitEnd: () => void;
  emitError: (code: string) => void;
  start: ReturnType<typeof vi.fn<() => void>>;
  abort: ReturnType<typeof vi.fn<() => void>>;
};

function fakeRecognition(): FakeRecognition {
  let onend: SpeechRecognizer["onend"] = null;
  let onerror: SpeechRecognizer["onerror"] = null;
  return {
    start: vi.fn(),
    abort: vi.fn(),
    get onend() {
      return onend;
    },
    set onend(handler) {
      onend = handler;
    },
    get onerror() {
      return onerror;
    },
    set onerror(handler) {
      onerror = handler;
    },
    emitEnd() {
      onend?.();
    },
    emitError(code: string) {
      onerror?.({ error: code });
    },
  };
}

function harness() {
  const recognition = fakeRecognition();
  const errors: string[] = [];
  let listening = false;
  let commits = 0;
  let fallbacks = 0;
  const handlers: SpeechSessionHandlers = {
    onListeningChange: (next) => {
      listening = next;
    },
    onError: (message) => {
      errors.push(message);
    },
    onCommitInterim: () => {
      commits += 1;
    },
    onFallbackToMediaRecorder: () => {
      fallbacks += 1;
    },
  };
  const session = createSpeechSession(recognition, handlers);
  return {
    recognition,
    session,
    errors,
    fallbacks: () => fallbacks,
    commits: () => commits,
    listening: () => listening,
  };
}

describe("speech session", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts listening and calls start once", () => {
    const { recognition, session, listening, errors } = harness();

    session.start();

    expect(recognition.start).toHaveBeenCalledTimes(1);
    expect(listening()).toBe(true);
    expect(errors).toEqual([]);
  });

  it("reconnects after a browser end without dropping the listening state", () => {
    const { recognition, session, listening } = harness();
    session.start();

    recognition.emitEnd();

    expect(listening()).toBe(true);
    expect(recognition.start).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS - 1);
    expect(recognition.start).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(recognition.start).toHaveBeenCalledTimes(2);
    expect(listening()).toBe(true);
  });

  it("treats no-speech as non-fatal and still reconnects once", () => {
    const { recognition, session, listening, errors } = harness();
    session.start();

    recognition.emitError("no-speech");

    expect(listening()).toBe(true);
    expect(errors).toEqual([]);
    expect(recognition.start).toHaveBeenCalledTimes(1);

    recognition.emitEnd();
    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

    expect(listening()).toBe(true);
    expect(recognition.start).toHaveBeenCalledTimes(2);
    expect(errors).toEqual([]);
  });

  it("stays listening when onend arrives before no-speech", () => {
    const { recognition, session, listening, errors } = harness();
    session.start();

    recognition.emitEnd();
    recognition.emitError("no-speech");
    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

    expect(listening()).toBe(true);
    expect(recognition.start).toHaveBeenCalledTimes(2);
    expect(errors).toEqual([]);
  });

  it("stops on pointerdown and ignores a later end or a queued restart", () => {
    const { recognition, session, listening, commits, errors } = harness();
    session.start();
    recognition.emitEnd();

    session.stop();
    recognition.emitEnd();
    recognition.emitError("aborted");
    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

    expect(listening()).toBe(false);
    expect(commits()).toBe(1);
    expect(recognition.abort).toHaveBeenCalledTimes(1);
    expect(recognition.start).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
  });

  it("does not restart when stop happens during the reconnect delay", () => {
    const { recognition, session, listening } = harness();
    session.start();
    recognition.emitEnd();

    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS / 2);
    session.stop();
    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

    expect(listening()).toBe(false);
    expect(recognition.start).toHaveBeenCalledTimes(1);
  });

  it("starts a new session after a clean stop", () => {
    const { recognition, session, listening, commits } = harness();
    session.start();
    session.stop();

    session.start();

    expect(listening()).toBe(true);
    expect(commits()).toBe(1);
    expect(recognition.start).toHaveBeenCalledTimes(2);
    expect(recognition.abort).toHaveBeenCalledTimes(1);
  });

  it("stops with the existing message for fatal recognition errors", () => {
    const cases = [
      ["not-allowed", MICROPHONE_BLOCKED_MESSAGE],
      ["audio-capture", NO_MICROPHONE_MESSAGE],
      ["network", SPEECH_NETWORK_MESSAGE],
      ["", "Voice input error (unknown). Try again."],
      ["bad-grammar", "Voice input error (bad-grammar). Try again."],
    ] as const;

    for (const [code, message] of cases) {
      const { recognition, session, listening, errors } = harness();
      session.start();

      recognition.emitError(code);
      recognition.emitEnd();
      vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

      expect(listening()).toBe(false);
      expect(errors).toEqual([message]);
      expect(recognition.start).toHaveBeenCalledTimes(1);
    }
  });

  it("falls back to the media recorder when the speech service is blocked", () => {
    const { recognition, session, listening, errors, fallbacks } = harness();
    session.start();

    recognition.emitError("service-not-allowed");
    recognition.emitEnd();
    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

    expect(fallbacks()).toBe(1);
    expect(listening()).toBe(false);
    expect(errors).toEqual([]);
    expect(recognition.start).toHaveBeenCalledTimes(1);
  });

  it("reports a start failure and does not stay listening", () => {
    const { recognition, session, listening, errors } = harness();
    recognition.start.mockImplementation(() => {
      throw new Error("already started");
    });

    session.start();

    expect(listening()).toBe(false);
    expect(errors).toEqual([SPEECH_START_FAILED_MESSAGE]);
  });

  it("does not surface an abort error after the user has stopped", () => {
    const { recognition, session, errors } = harness();
    recognition.abort.mockImplementation(() => {
      recognition.emitError("aborted");
      recognition.emitEnd();
    });
    session.start();

    session.stop();
    vi.advanceTimersByTime(SPEECH_RESTART_DELAY_MS);

    expect(errors).toEqual([]);
    expect(recognition.start).toHaveBeenCalledTimes(1);
  });
});
