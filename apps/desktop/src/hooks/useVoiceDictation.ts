import * as React from "react";

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike | undefined;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as WindowWithSpeechRecognition;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatSpeechError(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "no-speech":
      return "No speech detected";
    case "audio-capture":
      return "No microphone found";
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission denied";
    case "network":
      return "Speech recognition network error";
    case "language-not-supported":
      return "Speech recognition language not supported";
    default:
      return `Voice dictation error (${code})`;
  }
}

export interface UseVoiceDictationOptions {
  /** Called whenever a finalized speech segment is recognized. */
  onTranscript: (text: string) => void;
  /** Optional callback invoked as live interim text updates (and cleared with ""). */
  onInterim?: (text: string) => void;
  /** BCP-47 language tag (defaults to browser language or "en-US"). */
  lang?: string;
  /** Keep listening across pauses until stopped (defaults to true). */
  continuous?: boolean;
}

export interface UseVoiceDictationResult {
  supported: boolean;
  listening: boolean;
  interimText: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  toggle: () => void;
}

export function useVoiceDictation({
  onTranscript,
  onInterim,
  lang,
  continuous = true,
}: UseVoiceDictationOptions): UseVoiceDictationResult {
  const supported = React.useMemo(() => getSpeechRecognitionConstructor() !== null, []);
  const [listening, setListening] = React.useState(false);
  const [interimText, setInterimText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const recognitionRef = React.useRef<SpeechRecognitionInstance | null>(null);
  const mountedRef = React.useRef(true);
  const manualStopRef = React.useRef(false);

  const onTranscriptRef = React.useRef(onTranscript);
  const onInterimRef = React.useRef(onInterim);
  React.useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);
  React.useEffect(() => {
    onInterimRef.current = onInterim;
  }, [onInterim]);

  const stop = React.useCallback(() => {
    manualStopRef.current = true;
    const active = recognitionRef.current;
    if (active) {
      try {
        active.stop();
      } catch {
        // Ignore if recognition already stopped.
      }
    }
    if (mountedRef.current) {
      setListening(false);
      setInterimText("");
    }
    onInterimRef.current?.("");
  }, []);

  const start = React.useCallback(() => {
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setError("Voice input unavailable in this environment");
      return;
    }
    if (recognitionRef.current) {
      return;
    }

    manualStopRef.current = false;
    setError(null);
    setInterimText("");

    const recognition = new SpeechRec();
    recognition.continuous = continuous;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang =
      lang ?? (typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US");

    recognition.onstart = () => {
      if (!mountedRef.current) return;
      setListening(true);
      setError(null);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (!mountedRef.current) return;
      let finalChunk = "";
      let interimChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result) continue;
        const transcript = result[0]?.transcript ?? "";
        if (!transcript) continue;
        if (result.isFinal) {
          finalChunk += transcript;
        } else {
          interimChunk += transcript;
        }
      }

      const trimmedFinal = finalChunk.trim();
      if (trimmedFinal) {
        onTranscriptRef.current(trimmedFinal);
      }

      const trimmedInterim = interimChunk.trim();
      setInterimText(trimmedInterim);
      onInterimRef.current?.(trimmedInterim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      if (!mountedRef.current) return;
      if (!manualStopRef.current) {
        const friendly = formatSpeechError(event.error);
        if (friendly) {
          setError(friendly);
        }
      }
      setListening(false);
      setInterimText("");
      onInterimRef.current?.("");
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      if (!mountedRef.current) return;
      setListening(false);
      setInterimText("");
      onInterimRef.current?.("");
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (err) {
      recognitionRef.current = null;
      setListening(false);
      setError(
        err instanceof Error ? err.message : "Unable to start voice dictation",
      );
    }
  }, [continuous, lang]);

  const toggle = React.useCallback(() => {
    if (listening || recognitionRef.current) {
      stop();
    } else {
      start();
    }
  }, [listening, start, stop]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const active = recognitionRef.current;
      recognitionRef.current = null;
      if (active) {
        active.onstart = null;
        active.onresult = null;
        active.onerror = null;
        active.onend = null;
        try {
          active.abort();
        } catch {
          // Ignore teardown errors if recognition is not active.
        }
      }
    };
  }, []);

  return {
    supported,
    listening,
    interimText,
    error,
    start,
    stop,
    toggle,
  };
}
