// Choosing and feeding the device's built-in voices for Listen mode.
// Pure functions only (unit-tested in tests/voice.test.ts); speech.ts does
// the playing and voicePrefs.ts remembers a person's choice on this device.
//
// Most phones and computers ship a few good, natural-sounding voices next to
// many robotic or novelty ones, and the browser's default is often one of
// the worst. Picking well costs nothing and needs no account.

/** The parts of a SpeechSynthesisVoice this file looks at (so tests can fake them). */
export interface VoiceInfo {
  name: string;
  lang: string; // BCP 47, e.g. "en-GB"
  localService: boolean;
  default?: boolean;
}

// macOS and iOS novelty voices, and old robotic ones nobody should get by default.
const NOVELTY =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|princess|grandma|grandpa|rocko|shelley|sandy|flo|eddy|reed)\b/i;
// Words that mark a higher-quality voice on the platforms that have them.
const QUALITY: [RegExp, number][] = [
  [/\b(premium|neural|natural)\b/i, 40], // Apple premium, Microsoft Edge "Online (Natural)"
  [/\benhanced\b/i, 30], // Apple enhanced
  [/\bsiri\b/i, 30],
  [/^google\b/i, 25], // Chrome's network voices: much better than the OS default on desktop
  [/\b(samantha|daniel|karen|moira|serena|ava|allison|susan|tom|evan|nathan|zoe)\b/i, 10], // decent Apple defaults
];
const LOW = /\b(compact|espeak|robot)\b/i;

/** Pure: a quality score for a voice when reading text in `lang` (higher is better; below 0 means unusable). */
export function scoreVoice(v: VoiceInfo, lang: string): number {
  const want = lang.toLowerCase();
  const have = v.lang.toLowerCase().replace("_", "-");
  const wantBase = want.split("-")[0];
  if (have.split("-")[0] !== wantBase) return -1;
  let score = 10;
  if (have === want) score += 15; // same regional accent as the reader
  if (NOVELTY.test(v.name)) score -= 100;
  if (LOW.test(v.name)) score -= 20;
  for (const [re, pts] of QUALITY) if (re.test(v.name)) score += pts;
  if (v.default) score += 2;
  return score;
}

/** Pure: voices worth offering for a language, best first. */
export function rankVoices<T extends VoiceInfo>(voices: T[], lang: string): T[] {
  return voices
    .map((v) => ({ v, s: scoreVoice(v, lang) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name))
    .map((x) => x.v);
}

/** Pure: the voice to use — the saved one if this device still has it, else the best ranked. */
export function pickVoice<T extends VoiceInfo>(voices: T[], lang: string, savedName?: string | null): T | null {
  if (savedName) {
    const saved = voices.find((v) => v.name === savedName);
    if (saved) return saved;
  }
  return rankVoices(voices, lang)[0] ?? null;
}

/** Pure: a short label for a voice in a picker ("Ava (Premium) · US"). */
export function voiceLabel(v: VoiceInfo): string {
  const region = v.lang.split(/[-_]/)[1]?.toUpperCase();
  return region ? `${v.name} · ${region}` : v.name;
}

/**
 * Pure: splits text into pieces of at most `max` characters at sentence
 * boundaries (then commas, then spaces). Chrome stops speaking a single
 * utterance after roughly 15 seconds, so a paragraph has to go in pieces.
 */
export function chunkForSpeech(text: string, max = 220): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  const sentences = t.match(/[^.!?]+(?:[.!?]+["”’)\]]*|$)\s*/g) ?? [t];
  const out: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = "";
  };
  for (const s of sentences) {
    if ((cur + s).length <= max) {
      cur += s;
      continue;
    }
    flush();
    if (s.length <= max) {
      cur = s;
      continue;
    }
    // One very long sentence: break at commas or semicolons, then at spaces.
    let rest = s.trim();
    while (rest.length > max) {
      const window = rest.slice(0, max);
      let at = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "));
      if (at < max / 3) at = window.lastIndexOf(" ");
      if (at <= 0) at = max;
      out.push(rest.slice(0, at + 1).trim());
      rest = rest.slice(at + 1).trim();
    }
    cur = rest + " ";
  }
  flush();
  return out;
}

const SAY: [RegExp, string][] = [
  [/\be\.g\.,?/gi, "for example,"],
  [/\bi\.e\.,?/gi, "that is,"],
  [/\bet al\./gi, "and colleagues"],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\bcf\.\s/gi, "compare "],
  [/\bapprox\.\s/gi, "about "],
  [/~\s?(?=\d)/g, "about "],
  [/≈\s?/g, "about "],
  [/(\d)\s?°C\b/g, "$1 degrees Celsius"],
  [/(\d)\s?°F\b/g, "$1 degrees Fahrenheit"],
  [/(\d)\s?μm\b/g, "$1 micrometres"],
  [/(\d)\s?nm\b/g, "$1 nanometres"],
  [/(\d)\s?mV\b/g, "$1 millivolts"],
  [/(\d)\s?ms\b/g, "$1 milliseconds"],
  [/(\d)\s?–\s?(\d)/g, "$1 to $2"], // en dash ranges: "3–5"
  [/\*\*|__|`/g, ""], // leftover Markdown emphasis
  [/\s?\[\d+(?:[,–-]\s?\d+)*\]/g, ""], // citation markers like [3] or [2, 5]
];

/** Pure: rewrites text so a speech engine reads it naturally ("e.g." → "for example"). */
export function speakable(text: string): string {
  let t = text;
  for (const [re, to] of SAY) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

export const RATE_OPTIONS = [0.85, 1, 1.15, 1.3, 1.5] as const;
export const DEFAULT_RATE = 1;

/** Pure: a saved rate, clamped to something speech engines handle well. */
export function clampRate(r: unknown): number {
  const n = Number(r);
  if (!Number.isFinite(n)) return DEFAULT_RATE;
  return Math.min(2, Math.max(0.6, n));
}
