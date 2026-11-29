// Client-safe types for feed cards. No server imports here — client
// components import this file directly.
import type { CardType, Level } from "@/db/schema";
import type { TrustChip } from "./trust";
import type { PathPosition } from "./path";

export type SourceBadge = "peer-reviewed" | "preprint" | "journalism" | "ai-roundup";

export const SOURCE_BADGE_LABELS: Record<SourceBadge, string> = {
  "peer-reviewed": "Peer-reviewed",
  preprint: "Preprint · not yet peer-reviewed",
  journalism: "Journalism",
  "ai-roundup": "Web-sourced summary",
};

export interface BitePayload {
  // puzzle = the headline is a question; the text (the answer) stays hidden until the reader taps.
  kind: "hook" | "idea" | "number" | "why" | "puzzle";
  highlight?: string; // the key term or number to call out
  takeaway?: string; // one line, shown bold under the body
  detail?: string; // the in-depth length (220-350 words); older cards get it on first request
}
export interface PaperPayload {
  url: string;
  sourceName: string;
  badge: SourceBadge;
  authors?: string | null;
  publishedAt?: string | null;
  takeaway?: string;
}
export interface QuizPayload {
  options: string[];
  correctIndex: number;
  explanation: string;
  kind: "selfcheck" | "drill";
  drillLabel?: string;
}
export interface DebatePayload {
  claim: string;
  url?: string;
  sourceName?: string;
}
export interface VisualPayload {
  mermaid: string;
  caption: string;
}
export interface MythPayload {
  myth: string;
  fact: string;
}
export interface EstimatePayload {
  answer: number; // taken from the deep dive's own text
  unit: string; // e.g. "%", "years", "neurons" — may be empty
  min: number; // slider range; answer lies strictly inside it
  max: number;
  explanation: string;
}
export interface OrderPayload {
  steps: string[]; // in the correct order; the card shuffles them
  explanation: string;
}
export interface MatchPayload {
  pairs: { term: string; definition: string }[]; // the definitions are shuffled on the card
}

/**
 * Practice kinds: they test an entry rather than teach it, so the feed only
 * shows them once the reader has met that entry, and never two in a row.
 */
export const PRACTICE_KINDS: readonly CardType[] = ["quiz", "order", "match"];

/** What other readers said on an interactive card. */
export interface CrowdStats {
  responses: number;
  medianGuess?: number | null; // estimate cards
  withinQuarter?: number | null; // share of guesses within 25% of the answer
  agreeShare?: number | null; // debate cards
}
export interface ModelPayload {
  category: string;
}
export interface GamePayload {
  answer: string;
  gameType: string;
}

/** Kinds that exist only in a person's feed, built on the fly. */
export type SyntheticKind = "review" | "recap" | "chapter" | "brewing" | "caughtup" | "dailydone" | "milestone";

export interface FeedCard {
  key: string; // unique within a feed session
  kind: CardType | SyntheticKind;
  cardId: number | null; // null for synthetic cards
  interestId: number | null;
  interestName: string | null;
  level: Level | null;
  title: string;
  body: string;
  payload: Record<string, any>;
  conceptId: number | null;
  conceptName: string | null;
  deepDiveId: number | null;
  deepDiveTopic: string | null;
  explore: boolean; // from outside the reader's chosen interests
  saved: boolean;
  aiGenerated: boolean;
  /** Header label for the "How we know this" panel; absent on synthetic cards. */
  trust?: TrustChip | null;
  /** Where this card's entry sits on the reader's path through its series. */
  path?: PathPosition | null;
}

export const CARD_KIND_LABELS: Record<FeedCard["kind"], string> = {
  bite: "Bite",
  paper: "Research",
  quiz: "Quick check",
  debate: "The other side",
  insight: "Try this",
  visual: "Diagram",
  myth: "Myth vs fact",
  model: "Mental model",
  fact: "Fact",
  game: "Brain game",
  estimate: "Guess the number",
  order: "Put it in order",
  match: "Match it up",
  review: "Remember this?",
  recap: "Recap",
  chapter: "From your library",
  brewing: "On its way",
  caughtup: "All caught up",
  dailydone: "Today's set done",
  milestone: "Part complete",
};

/** Events the client reports about a card. */
export type CardEventName =
  | "impression"
  | "dwell" // value = milliseconds
  | "completed"
  | "expanded"
  | "saved"
  | "unsaved"
  | "shared"
  | "skipped_fast"
  | "quiz_correct"
  | "quiz_incorrect"
  | "go_deeper"
  | "revisit"; // scrolled back up to a card already passed

export interface CardEvent {
  cardId: number;
  event: CardEventName;
  value?: number;
}

export type Mastery = "unseen" | "seen" | "learning" | "recalled" | "mastered";

export const MASTERY_LABELS: Record<Mastery, string> = {
  unseen: "Not yet seen",
  seen: "Seen",
  learning: "Learning",
  recalled: "Recalled",
  mastered: "Mastered",
};
