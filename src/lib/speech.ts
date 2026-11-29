// Plays spoken segments with the browser's speech synthesis, pausing between
// them. Free, works offline, and runs in the iOS app's web view.
//
// Which voice and how fast are chosen per device (a voice on someone's phone
// doesn't exist on their laptop), so they live in this browser's storage,
// not the account. See voice.ts for how the default voice is picked.
import type { Segment } from "./spoken";
import { chunkForSpeech, clampRate, pickVoice, speakable, DEFAULT_RATE } from "./voice";

const VOICE_KEY = "neuron.voice.v1";
const RATE_KEY = "neuron.rate.v1";

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export interface VoiceChoice {
  voiceName: string | null; // null = pick the best automatically
  rate: number;
}

export function readVoiceChoice(): VoiceChoice {
  try {
    return { voiceName: localStorage.getItem(VOICE_KEY), rate: clampRate(localStorage.getItem(RATE_KEY) ?? DEFAULT_RATE) };
  } catch {
    return { voiceName: null, rate: DEFAULT_RATE };
  }
}

export function saveVoiceChoice(choice: Partial<VoiceChoice>): void {
  try {
    if (choice.voiceName !== undefined) {
      if (choice.voiceName) localStorage.setItem(VOICE_KEY, choice.voiceName);
      else localStorage.removeItem(VOICE_KEY);
    }
    if (choice.rate !== undefined) localStorage.setItem(RATE_KEY, String(clampRate(choice.rate)));
  } catch {}
}

/** The reader's language for choosing a voice (the app's content is English). */
export function speechLang(): string {
  if (typeof navigator === "undefined") return "en-US";
  const pref = (navigator.languages ?? [navigator.language]).find((l) => /^en\b/i.test(l));
  return pref ?? "en-US";
}

/**
 * The device's voices. Some browsers (Chrome) load them a moment after the
 * page, so this waits briefly for the list rather than reading it empty.
 */
export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return Promise.resolve([]);
  const now = window.speechSynthesis.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", done);
      clearTimeout(timer);
      resolve(window.speechSynthesis.getVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    window.speechSynthesis.addEventListener?.("voiceschanged", done);
  });
}

/** The voice Listen mode will use right now on this device, or null for the browser default. */
export function currentVoice(): SpeechSynthesisVoice | null {
  if (!speechSupported()) return null;
  return pickVoice(window.speechSynthesis.getVoices(), speechLang(), readVoiceChoice().voiceName);
}

/**
 * Speaks the segments in order. Returns a cancel function; `onDone` runs only
 * when the last segment finishes (not on cancel). Each segment is spoken in
 * sentence-sized pieces with no gap between them, then its pause.
 */
export function speakSegments(segments: Segment[], onDone: () => void, rateOverride?: number): () => void {
  if (!speechSupported()) return () => {};
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  window.speechSynthesis.cancel();
  const voice = currentVoice();
  const rate = rateOverride ?? readVoiceChoice().rate;

  // Flatten to utterances, remembering the pause after each segment's last piece.
  const pieces: { text: string; pauseAfterMs: number }[] = [];
  for (const s of segments) {
    const chunks = chunkForSpeech(speakable(s.text));
    chunks.forEach((text, i) => pieces.push({ text, pauseAfterMs: i === chunks.length - 1 ? s.pauseAfterMs : 0 }));
  }

  const play = (i: number) => {
    if (cancelled) return;
    if (i >= pieces.length) {
      onDone();
      return;
    }
    const u = new SpeechSynthesisUtterance(pieces[i].text);
    u.rate = rate;
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    const next = () => {
      if (cancelled) return;
      const pause = pieces[i].pauseAfterMs;
      if (pause > 0) timer = setTimeout(() => play(i + 1), pause);
      else play(i + 1);
    };
    u.onend = next;
    // A failed utterance (e.g. interrupted by the OS) shouldn't stall the mode.
    u.onerror = (e) => {
      if ((e as SpeechSynthesisErrorEvent).error !== "interrupted" && (e as SpeechSynthesisErrorEvent).error !== "canceled") next();
    };
    window.speechSynthesis.speak(u);
  };
  play(0);

  return () => {
    cancelled = true;
    if (timer) clearTimeout(timer);
    window.speechSynthesis.cancel();
  };
}
