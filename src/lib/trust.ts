// "How we know this": the trust panel behind every feed card. Client-safe
// types and pure helpers only; the database side is in provenance.ts.
//
// Everything shown here is something the app already recorded when the
// card was made (its sources, the source check's score and notes, the
// evidence type of a research item). Nothing is estimated after the fact.
import type { CardType } from "@/db/schema";
import type { SourceBadge } from "./cardTypes";

/** The small label on a card's header that opens the panel. */
export interface TrustChip {
  label: string;
  tone: "strong" | "neutral" | "caution";
}

/** Kinds that are cut from a deep dive, so their trust is the entry's. */
export const ENTRY_KINDS: CardType[] = ["bite", "quiz", "visual", "myth", "estimate", "insight", "order", "match"];

const BADGE_CHIP: Record<SourceBadge, TrustChip> = {
  "peer-reviewed": { label: "Peer-reviewed", tone: "strong" },
  preprint: { label: "Preprint", tone: "caution" },
  journalism: { label: "Journalism", tone: "neutral" },
  "ai-roundup": { label: "Web-sourced", tone: "neutral" },
};

export const BADGE_EXPLAINERS: Record<SourceBadge, string> = {
  "peer-reviewed":
    "Published in a journal after other researchers reviewed it. Peer review catches many problems but not all, and single studies are often refined or overturned by later ones.",
  preprint:
    "Shared publicly before peer review. Treat the findings as preliminary: they may change, or not hold up.",
  journalism:
    "A news or magazine article about research. It's a step away from the study itself, so check the original for details.",
  "ai-roundup":
    "Found by a web search and summarised by AI, with no single journal behind it. Follow the link before relying on it.",
};

export interface ChipInput {
  kind: CardType;
  badge?: SourceBadge | null; // research items
  sourceCount?: number | null; // the deep dive behind entry cards
  qualityScore?: number | null;
}

/** Pure: the header chip for a card, or null when there is nothing worth saying. */
export function trustChip(input: ChipInput): TrustChip | null {
  const { kind } = input;
  if (kind === "paper") return input.badge ? BADGE_CHIP[input.badge] : { label: "1 source", tone: "neutral" };
  if (kind === "debate") return { label: "The case against", tone: "neutral" };
  if (kind === "fact") return { label: "Curated fact", tone: "neutral" };
  if (kind === "model") return { label: "Thinking tool", tone: "neutral" };
  if (kind === "game") return null;
  if (!ENTRY_KINDS.includes(kind) || input.sourceCount === undefined || input.sourceCount === null) return null;
  const n = input.sourceCount;
  if (n === 0) return { label: "No sources cited", tone: "caution" };
  const sources = `${n} source${n === 1 ? "" : "s"}`;
  const score = input.qualityScore ?? null;
  if (score !== null && score >= 4) return { label: `${sources} · checked`, tone: "strong" };
  if (score !== null && score < 3) return { label: `${sources} · under review`, tone: "caution" };
  return { label: sources, tone: "neutral" };
}

/** Plain-language reading of the source check's 1-5 score. */
export function checkVerdict(score: number | null): string {
  if (score === null) return "Not checked yet";
  if (score >= 5) return "Every checkable claim matched its sources";
  if (score >= 4) return "Matched its sources, with minor imprecision";
  if (score >= 3) return "Some claims couldn't be confirmed from the sources, but nothing looked wrong";
  return "Held back: claims didn't match the sources";
}

export interface ParsedQualityNotes {
  summary: string | null;
  unconfirmed: string[]; // claims the checker couldn't confirm
  deadLinks: string | null; // e.g. "1 of 4 links dead"
  unsourced: boolean; // written without web search
}

/**
 * Pure: splits the notes written by the source check (engine/quality.ts)
 * back into their parts. Shapes it produces:
 *   "<summary>[ Unsupported: a | b][ (x of y links dead)]"
 *   "Written without web search. <summary>[ Doubtful: a | b]"
 *   "Automated review unavailable. x of y links dead."
 */
export function parseQualityNotes(notes: string | null | undefined): ParsedQualityNotes {
  const out: ParsedQualityNotes = { summary: null, unconfirmed: [], deadLinks: null, unsourced: false };
  if (!notes) return out;
  let rest = notes.trim();
  if (rest.startsWith("Written without web search.")) {
    out.unsourced = true;
    rest = rest.slice("Written without web search.".length).trim();
  }
  const dead = rest.match(/\(?(\d+ of \d+ links dead)\)?\.?\s*$/);
  if (dead) {
    out.deadLinks = dead[1];
    rest = rest.slice(0, dead.index).trim();
  }
  const claimsAt = rest.search(/\s?(Unsupported|Doubtful): /);
  if (claimsAt >= 0) {
    const claims = rest.slice(claimsAt).replace(/^\s?(Unsupported|Doubtful): /, "");
    out.unconfirmed = claims
      .split(" | ")
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 5);
    rest = rest.slice(0, claimsAt).trim();
  }
  out.summary = rest || null;
  return out;
}

/** "nature.com" from a URL, for showing where a source lives. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export interface ProvenanceSource {
  title: string;
  url: string;
  host: string;
}

/** Everything the "How we know this" sheet shows. */
export interface Provenance {
  cardId: number;
  kind: CardType;
  /** One or two sentences: how this card came to exist. */
  howMade: string;
  basis: "sourced" | "single-source" | "synthesis" | "curated";
  sources: ProvenanceSource[];
  primary: {
    title: string;
    url: string;
    sourceName: string;
    badge: SourceBadge;
    badgeLabel: string;
    badgeExplainer: string;
    authors: string | null;
    publishedAt: string | null;
    journal: string | null;
    doi: string | null;
  } | null;
  check: {
    score: number | null;
    verdict: string;
    summary: string | null;
    unconfirmed: string[];
    deadLinks: string | null;
  } | null;
  entry: { id: number; topic: string; writtenAt: string } | null;
  writtenAt: string;
  aiWritten: boolean;
  caveats: string[];
  openReports: number;
}

/** Pure: the per-kind caveats, said once and plainly. */
export function caveatsFor(kind: CardType, opts: { unsourced?: boolean } = {}): string[] {
  const out: string[] = [];
  if (ENTRY_KINDS.includes(kind)) {
    out.push("AI cut this card from the full entry. The entry, not each card, is what was checked against the sources.");
  }
  if (opts.unsourced) out.push("This entry was written without a web search, from the model's own knowledge.");
  switch (kind) {
    case "visual":
      out.push("Diagrams simplify: they show the main steps, not every factor.");
      break;
    case "estimate":
      out.push("The answer is the number the entry itself states.");
      break;
    case "order":
      out.push("The steps are the entry's own account of the process, in its order. Real processes can overlap or loop.");
      break;
    case "match":
      out.push("The definitions are the ones this field's knowledge map holds for each idea. An idea first met in an earlier entry keeps that entry's definition.");
      break;
    case "insight":
      out.push("A practical takeaway drawn from the entry, not a tested claim in its own right. It isn't medical advice.");
      break;
    case "debate":
      out.push("This is the strongest good-faith case against the claim that we could build. It isn't a verdict on who is right.");
      break;
    case "paper":
      out.push("The summary was written by AI from the abstract. Summaries that contain numbers not in the source are thrown out, and the original abstract is shown instead.");
      break;
    case "game":
      out.push("Puzzles like this are a fun break, not a proven way to get smarter in general.");
      break;
  }
  return out;
}
