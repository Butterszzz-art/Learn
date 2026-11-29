"use client";

import { useEffect, useState } from "react";
import { loadVoices, readVoiceChoice, saveVoiceChoice, speakSegments, speechLang, speechSupported } from "@/lib/speech";
import { rankVoices, voiceLabel, RATE_OPTIONS } from "@/lib/voice";

const SAMPLE =
  "Neurons fire all or nothing. Once the membrane crosses about minus 55 millivolts, the spike runs the full length of the axon.";

/**
 * Listen mode's voice and speed. Saved on this device only, because the
 * voices available differ between a person's phone and their computer.
 */
export function VoiceSettings() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  const [rate, setRate] = useState(1);
  const [playing, setPlaying] = useState<(() => void) | null>(null);

  useEffect(() => {
    const ok = speechSupported();
    setSupported(ok);
    if (!ok) return;
    const saved = readVoiceChoice();
    setVoiceName(saved.voiceName);
    setRate(saved.rate);
    loadVoices().then((all) => setVoices(rankVoices(all, speechLang())));
  }, []);
  useEffect(() => () => playing?.(), [playing]);

  if (supported === null) return null;
  if (!supported) return <p className="text-sm text-neuron-muted">This browser can&apos;t read cards aloud.</p>;

  const best = voices[0];
  function preview() {
    if (playing) {
      playing();
      setPlaying(null);
      return;
    }
    const stop = speakSegments([{ text: SAMPLE, pauseAfterMs: 0 }], () => setPlaying(null));
    setPlaying(() => stop);
  }

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor="voice-pick" className="label">Voice</label>
        <select
          id="voice-pick"
          className="field"
          value={voiceName ?? ""}
          onChange={(e) => {
            const v = e.target.value || null;
            setVoiceName(v);
            saveVoiceChoice({ voiceName: v });
          }}
        >
          <option value="">Best available{best ? ` (${voiceLabel(best)})` : ""}</option>
          {voices.map((v) => (
            <option key={v.voiceURI || v.name} value={v.name}>
              {voiceLabel(v)}
            </option>
          ))}
        </select>
        <p className="mt-1 text-sm text-neuron-muted">
          {voices.length === 0
            ? "No English voices found on this device yet."
            : "Voices come with your device, so the list is different on your phone and computer. Natural-sounding ones are listed first."}
        </p>
      </div>
      <div>
        <p className="label" id="rate-label">Speed</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="rate-label">
          {RATE_OPTIONS.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={rate === r}
              onClick={() => {
                setRate(r);
                saveVoiceChoice({ rate: r });
              }}
              className={`pill min-h-[40px] !px-4 ${rate === r ? "!border-neuron-accent !bg-neuron-accent/15 !text-neuron-text" : ""}`}
            >
              {r === 1 ? "Normal" : `${r}×`}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="btn-secondary" onClick={preview}>
        {playing ? "Stop" : "Play a sample"}
      </button>
      <details className="text-sm text-neuron-muted">
        <summary className="cursor-pointer font-bold">Getting a better voice</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>iPhone and iPad: Settings → Accessibility → Spoken Content → Voices → English. Download an “Enhanced” or “Premium” voice, then pick it here.</li>
          <li>Mac: System Settings → Accessibility → Spoken Content → System Voice → Manage Voices.</li>
          <li>Android: Settings → Accessibility → Text-to-speech output, and install a higher-quality voice.</li>
          <li>Windows: Microsoft Edge includes natural-sounding “Online (Natural)” voices.</li>
        </ul>
      </details>
    </div>
  );
}
