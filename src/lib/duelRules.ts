// Pure parts of friend duels (client-safe; unit-tested in tests/duels.test.ts).

export const DUEL_SIZE = 5;
export const DUEL_MIN = 3;

export interface DuelQuestion {
  cardId: number;
  question: string;
  options: string[];
  interestName: string | null;
}

export interface DuelEntrySummary {
  id: number;
  name: string;
  score: number;
  total: number;
  isCreator: boolean;
  isYou: boolean;
}

export interface DuelView {
  code: string;
  creatorName: string;
  isCreator: boolean; // the viewer made this duel
  groupName: string | null; // set when this is a study group's weekly quiz
  questions: DuelQuestion[]; // no answers until you've played
  entries: DuelEntrySummary[];
}

export interface DuelReview {
  score: number;
  total: number;
  items: { cardId: number; question: string; options: string[]; picked: number; correctIndex: number; correct: boolean; explanation: string }[];
}

/** Pure: grades one set of answers against the questions. */
export function scoreDuel(
  questions: (DuelQuestion & { correctIndex: number; explanation: string })[],
  answers: number[]
): DuelReview {
  const items = questions.map((q, i) => {
    const picked = answers[i] ?? -1;
    return { cardId: q.cardId, question: q.question, options: q.options, picked, correctIndex: q.correctIndex, correct: picked === q.correctIndex, explanation: q.explanation };
  });
  return { score: items.filter((x) => x.correct).length, total: items.length, items };
}

/** Pure: a display name a person typed, tidied; null if there's nothing usable. */
export function cleanName(raw: string): string | null {
  const s = raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
  return s.length > 0 ? s : null;
}

/** Pure: one line comparing a result with the person who sent the duel. */
export function versusLine(you: { score: number; total: number }, creator: { name: string; score: number } | null): string {
  if (!creator) return `You got ${you.score} of ${you.total}.`;
  if (you.score > creator.score) return `You got ${you.score} of ${you.total}, ahead of ${creator.name}'s ${creator.score}.`;
  if (you.score === creator.score) return `You got ${you.score} of ${you.total}, level with ${creator.name}.`;
  return `You got ${you.score} of ${you.total}. ${creator.name} got ${creator.score}.`;
}
