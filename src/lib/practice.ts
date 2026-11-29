// Pure helpers for the practice cards cut from an entry ("Put it in order",
// "Match it up"). No database access, so they're unit-testable on their own.
import type { OrderPayload, MatchPayload } from "./cardTypes";

/** What the model returns for a put-it-in-order card (see the expansion schema in engine/expand.ts). */
export interface SequenceDraft {
  applicable: boolean;
  prompt: string;
  steps: string[];
  explanation: string;
  conceptIndex: number;
}

const ORDER_GIVEAWAY = /^(?:(?:first|firstly|second|secondly|third|then|next|after that|afterwards|finally|lastly|last)\b|step\s*\d+\b|\d+\s*[.):])/i;

/**
 * A put-it-in-order card is only kept with 3-6 distinct, short steps that
 * don't announce their own position ("First…", "Finally…", "2.").
 */
export function validSequence(e: SequenceDraft | undefined): OrderPayload | null {
  if (!e?.applicable || !Array.isArray(e.steps) || !e.prompt?.trim()) return null;
  const steps = e.steps.map((x) => (typeof x === "string" ? x.trim().replace(/\s+/g, " ") : ""));
  if (steps.length < 3 || steps.length > 6) return null;
  if (steps.some((x) => x.length < 3 || x.length > 140 || ORDER_GIVEAWAY.test(x))) return null;
  if (new Set(steps.map((x) => x.toLowerCase())).size !== steps.length) return null;
  return { steps, explanation: (e.explanation ?? "").trim() };
}

/** Replaces the term (and its plural) in a definition, so the match isn't given away by the wording. */
export function maskTerm(definition: string, term: string): string {
  const t = term.trim();
  if (!t) return definition;
  const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Lookarounds rather than \b, so terms that start or end with a symbol ("C++") still match.
  return definition.replace(new RegExp(`(?<![\\w])${escaped}(?:s|es)?(?![\\w])`, "gi"), "___");
}

/** Pure: matching pairs from an entry's concepts, or null if there aren't enough distinct ones. */
export function matchPairs(concepts: { name: string; definition: string }[]): MatchPayload | null {
  const seen = new Set<string>();
  const pairs: MatchPayload["pairs"] = [];
  for (const c of concepts) {
    const term = c.name?.trim();
    const def = c.definition?.trim();
    if (!term || !def || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    pairs.push({ term, definition: maskTerm(def, term).slice(0, 220) });
  }
  if (pairs.length < 3) return null;
  return { pairs: pairs.slice(0, 4) };
}
