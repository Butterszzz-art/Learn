import { describe, expect, it } from "vitest";
import { chunkForSpeech, clampRate, pickVoice, rankVoices, scoreVoice, speakable, voiceLabel } from "@/lib/voice";
import type { VoiceInfo } from "@/lib/voice";

const v = (name: string, lang = "en-US", over: Partial<VoiceInfo> = {}): VoiceInfo => ({ name, lang, localService: true, ...over });

describe("voice ranking", () => {
  const voices = [
    v("Albert"),
    v("Fred"),
    v("Samantha"),
    v("Ava (Premium)"),
    v("Daniel", "en-GB"),
    v("Google UK English Female", "en-GB", { localService: false }),
    v("Thomas", "fr-FR"),
    v("Microsoft Aria Online (Natural) - English (United States)"),
    v("Samantha (Compact)"),
  ];

  it("puts natural voices first, novelty and other languages out", () => {
    const ranked = rankVoices(voices, "en-US").map((x) => x.name);
    expect(ranked[0]).toBe("Ava (Premium)");
    expect(ranked.slice(0, 2)).toContain("Microsoft Aria Online (Natural) - English (United States)");
    expect(ranked).not.toContain("Albert");
    expect(ranked).not.toContain("Fred");
    expect(ranked).not.toContain("Thomas");
    expect(ranked.indexOf("Samantha")).toBeLessThan(ranked.indexOf("Samantha (Compact)"));
  });

  it("prefers the reader's own accent among equals", () => {
    expect(scoreVoice(v("Daniel", "en-GB"), "en-GB")).toBeGreaterThan(scoreVoice(v("Daniel", "en-GB"), "en-US"));
    expect(scoreVoice(v("Daniel", "en_GB"), "en-GB")).toBeGreaterThan(0); // Android writes en_GB
  });

  it("keeps a saved voice if the device still has it, else picks the best", () => {
    expect(pickVoice(voices, "en-US", "Daniel")?.name).toBe("Daniel");
    expect(pickVoice(voices, "en-US", "A voice from another device")?.name).toBe("Ava (Premium)");
    expect(pickVoice([], "en-US")).toBeNull();
    expect(pickVoice([v("Albert")], "en-US")).toBeNull();
  });

  it("labels voices with their region", () => {
    expect(voiceLabel(v("Daniel", "en-GB"))).toBe("Daniel · GB");
    expect(voiceLabel(v("Plain", "en"))).toBe("Plain");
  });
});

describe("chunkForSpeech", () => {
  it("keeps short text whole and joins short sentences", () => {
    expect(chunkForSpeech("One. Two. Three.")).toEqual(["One. Two. Three."]);
    expect(chunkForSpeech("   ")).toEqual([]);
  });

  it("splits at sentence ends under the limit", () => {
    const text = "A".repeat(100) + ". " + "B".repeat(100) + ". " + "C".repeat(100) + ".";
    const chunks = chunkForSpeech(text, 220);
    expect(chunks.length).toBe(2);
    expect(chunks.every((c) => c.length <= 220)).toBe(true);
    expect(chunks.join(" ")).toBe(text);
  });

  it("breaks one very long sentence at commas, then spaces, losing nothing", () => {
    const long = Array.from({ length: 30 }, (_, i) => `clause number ${i}`).join(", ") + ".";
    const chunks = chunkForSpeech(long, 120);
    expect(chunks.every((c) => c.length <= 120)).toBe(true);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(long);
    const words = Array.from({ length: 80 }, () => "word").join(" ");
    expect(chunkForSpeech(words, 50).every((c) => c.length <= 50)).toBe(true);
  });
});

describe("speakable", () => {
  it("expands what speech engines read badly", () => {
    expect(speakable("Some drugs, e.g. caffeine, work fast.")).toBe("Some drugs, for example, caffeine, work fast.");
    expect(speakable("Smith et al. found ~40% at 37°C.")).toBe("Smith and colleagues found about 40% at 37 degrees Celsius.");
    expect(speakable("It fires at -55 mV within 2 ms, in 3–5 cases [2].")).toBe("It fires at -55 millivolts within 2 milliseconds, in 3 to 5 cases.");
    expect(speakable("Nature vs. nurture")).toBe("Nature versus nurture");
    expect(speakable("**Bold** text")).toBe("Bold text");
  });

  it("leaves ordinary text alone", () => {
    expect(speakable("Neurons fire all or nothing.")).toBe("Neurons fire all or nothing.");
  });

  it("clamps the rate", () => {
    expect(clampRate("1.3")).toBe(1.3);
    expect(clampRate(9)).toBe(2);
    expect(clampRate("nonsense")).toBe(1);
  });
});
