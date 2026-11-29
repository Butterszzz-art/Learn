// Friend duels: five quick checks from what someone read this week, played
// by them and anyone they send the link to, with or without an account.
// Everyone sees the same questions, answers are checked here on the server,
// and the results page shows each person's score and every explanation.
//
// No streaks, no rankings beyond the one duel, nothing that nags.
import { createHash, randomBytes } from "node:crypto";
import { client } from "@/db";
import { scoreDuel, cleanName, DUEL_SIZE, DUEL_MIN } from "./duelRules";
import type { DuelQuestion, DuelReview, DuelView } from "./duelRules";

const MAX_ENTRIES_PER_DUEL = 100;
const MAX_ENTRIES_PER_IP_HOUR = 30;
const MAX_DUELS_PER_USER_DAY = 20;

function marks(n: number): string {
  return Array.from({ length: n }, () => "?").join(",");
}

/** A short, unguessable code for the link: /d/<code>. */
export function newDuelCode(): string {
  return randomBytes(6).toString("base64url");
}

function ipHash(ip: string): string {
  return createHash("sha256").update(`duel:${ip}`).digest("hex").slice(0, 32);
}

/**
 * Up to five quick checks for this person's duel: ones they met in the last
 * seven days first, then ones from entries they've started. Only published,
 * well-formed four-option questions.
 */
export async function pickDuelCards(userId: number): Promise<number[]> {
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const recent = await client.execute({
    sql: `SELECT c.id, c.payload FROM user_cards uc JOIN cards c ON c.id = uc.card_id
          WHERE uc.user_id = ? AND uc.seen_at >= ? AND c.type = 'quiz' AND c.status = 'published'
          ORDER BY uc.seen_at DESC LIMIT 40`,
    args: [userId, weekAgo],
  });
  const met = await client.execute({
    sql: `SELECT c.id, c.payload FROM cards c
          WHERE c.type = 'quiz' AND c.status = 'published' AND c.deep_dive_id IN (
            SELECT DISTINCT c2.deep_dive_id FROM user_cards uc JOIN cards c2 ON c2.id = uc.card_id
            WHERE uc.user_id = ? AND uc.seen_at >= ? AND c2.deep_dive_id IS NOT NULL)
          ORDER BY c.id DESC LIMIT 40`,
    args: [userId, weekAgo],
  });
  const ok = (payload: string) => {
    try {
      const p = JSON.parse(payload);
      return Array.isArray(p.options) && p.options.length === 4 && Number.isInteger(p.correctIndex) && p.correctIndex >= 0 && p.correctIndex <= 3;
    } catch {
      return false;
    }
  };
  const ids: number[] = [];
  for (const r of [...recent.rows, ...met.rows] as any[]) {
    const id = Number(r.id);
    if (!ids.includes(id) && ok(r.payload)) ids.push(id);
    if (ids.length === DUEL_SIZE) break;
  }
  return ids;
}

export type CreateResult = { ok: true; code: string } | { ok: false; error: string };

export async function createDuel(userId: number): Promise<CreateResult> {
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const recentCount = await client.execute({
    sql: "SELECT COUNT(*) AS n FROM duels WHERE creator_user_id = ? AND created_at >= ? AND group_id IS NULL",
    args: [userId, dayAgo],
  });
  if (Number((recentCount.rows[0] as any)?.n ?? 0) >= MAX_DUELS_PER_USER_DAY) return { ok: false, error: "That's plenty of duels for today. Try again tomorrow." };
  const cardIds = await pickDuelCards(userId);
  if (cardIds.length < DUEL_MIN) {
    return { ok: false, error: `A duel needs at least ${DUEL_MIN} quick checks from this week. Answer a few more in the feed first.` };
  }
  const code = newDuelCode();
  await client.execute({
    sql: "INSERT INTO duels (code, creator_user_id, card_ids, created_at) VALUES (?, ?, ?, ?)",
    args: [code, userId, JSON.stringify(cardIds), new Date().toISOString()],
  });
  return { ok: true, code };
}

interface DuelRow {
  id: number;
  creatorUserId: number;
  cardIds: number[];
  groupName: string | null; // set for a study group's weekly quiz
}

async function loadDuel(code: string): Promise<DuelRow | null> {
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(code)) return null;
  const res = await client.execute({
    sql: "SELECT d.id, d.creator_user_id, d.card_ids, g.name AS group_name FROM duels d LEFT JOIN study_groups g ON g.id = d.group_id WHERE d.code = ?",
    args: [code],
  });
  const r = res.rows[0] as any;
  if (!r) return null;
  let cardIds: number[] = [];
  try {
    cardIds = (JSON.parse(r.card_ids) as unknown[]).map(Number).filter((n) => Number.isInteger(n));
  } catch {}
  return { id: Number(r.id), creatorUserId: Number(r.creator_user_id), cardIds, groupName: r.group_name ?? null };
}

/** The questions with their answers, in the duel's order. Cards hidden since the duel began are left out. */
async function loadQuestions(cardIds: number[]): Promise<(DuelQuestion & { correctIndex: number; explanation: string })[]> {
  if (cardIds.length === 0) return [];
  const res = await client.execute({
    sql: `SELECT c.id, c.body, c.payload, i.name AS interest_name FROM cards c LEFT JOIN interests i ON i.id = c.interest_id
          WHERE c.id IN (${marks(cardIds.length)}) AND c.status = 'published' AND c.type = 'quiz'`,
    args: cardIds,
  });
  const byId = new Map((res.rows as any[]).map((r) => [Number(r.id), r]));
  const out: (DuelQuestion & { correctIndex: number; explanation: string })[] = [];
  for (const id of cardIds) {
    const r = byId.get(id);
    if (!r) continue;
    let p: any = {};
    try {
      p = JSON.parse(r.payload);
    } catch {}
    out.push({
      cardId: id,
      question: r.body,
      options: Array.isArray(p.options) ? p.options : [],
      interestName: r.interest_name ?? null,
      correctIndex: Number(p.correctIndex ?? 0),
      explanation: p.explanation ?? "",
    });
  }
  return out;
}

/** What anyone with the link sees: the questions (without answers) and everyone's scores so far. */
export async function getDuelView(code: string, viewerUserId: number | null): Promise<DuelView | null> {
  const duel = await loadDuel(code);
  if (!duel) return null;
  const [questions, creatorRes, entriesRes] = await Promise.all([
    loadQuestions(duel.cardIds),
    client.execute({ sql: "SELECT display_name FROM users WHERE id = ?", args: [duel.creatorUserId] }),
    client.execute({
      sql: "SELECT id, user_id, name, score, total, created_at FROM duel_entries WHERE duel_id = ? ORDER BY score DESC, created_at ASC LIMIT 100",
      args: [duel.id],
    }),
  ]);
  // A group quiz belongs to the group, not to whoever owns it.
  const group = duel.groupName !== null;
  const creatorName = group ? duel.groupName! : ((creatorRes.rows[0] as any)?.display_name as string | null) || "A friend";
  const entries = (entriesRes.rows as any[]).map((r) => ({
    id: Number(r.id),
    name: r.name,
    score: Number(r.score),
    total: Number(r.total),
    isCreator: !group && r.user_id !== null && Number(r.user_id) === duel.creatorUserId,
    isYou: viewerUserId !== null && r.user_id !== null && Number(r.user_id) === viewerUserId,
  }));
  return {
    code,
    creatorName,
    isCreator: !group && viewerUserId === duel.creatorUserId,
    groupName: duel.groupName,
    questions: questions.map(({ correctIndex: _c, explanation: _e, ...q }) => q),
    entries,
  };
}

export type SubmitResult = { ok: true; entryToken: string; review: DuelReview } | { ok: false; error: string; status?: number };

/** Checks one person's answers, stores their score, and returns the answers with explanations. */
export async function submitDuel(
  code: string,
  input: { name?: unknown; answers?: unknown },
  who: { userId: number | null; displayName: string | null; ip: string }
): Promise<SubmitResult> {
  const duel = await loadDuel(code);
  if (!duel) return { ok: false, error: "This duel doesn't exist.", status: 404 };
  const questions = await loadQuestions(duel.cardIds);
  if (questions.length === 0) return { ok: false, error: "This duel's questions are no longer available.", status: 410 };

  const answers = Array.isArray(input.answers) ? input.answers.map((a) => (Number.isInteger(a) ? Number(a) : -1)) : [];
  if (answers.length !== questions.length) return { ok: false, error: "Answer every question first." };
  const name = cleanName(typeof input.name === "string" ? input.name : "") ?? cleanName(who.displayName ?? "");
  if (!name) return { ok: false, error: "Add a name so your friend knows who played." };

  if (who.userId !== null) {
    const mine = await client.execute({ sql: "SELECT id FROM duel_entries WHERE duel_id = ? AND user_id = ?", args: [duel.id, who.userId] });
    if (mine.rows.length > 0) return { ok: false, error: "You've already played this duel.", status: 409 };
  }
  const [count, ipCount] = await Promise.all([
    client.execute({ sql: "SELECT COUNT(*) AS n FROM duel_entries WHERE duel_id = ?", args: [duel.id] }),
    client.execute({
      sql: "SELECT COUNT(*) AS n FROM duel_entries WHERE ip_hash = ? AND created_at >= ?",
      args: [ipHash(who.ip), new Date(Date.now() - 3600000).toISOString()],
    }),
  ]);
  if (Number((count.rows[0] as any)?.n ?? 0) >= MAX_ENTRIES_PER_DUEL) return { ok: false, error: "This duel is full.", status: 429 };
  if (Number((ipCount.rows[0] as any)?.n ?? 0) >= MAX_ENTRIES_PER_IP_HOUR) return { ok: false, error: "Too many duels from here just now. Try again later.", status: 429 };

  const review = scoreDuel(questions, answers);
  // A random token, not the row id, lets this browser see its answers again later
  // without letting anyone read another player's (and so the answers) by guessing.
  const entryToken = randomBytes(16).toString("base64url");
  await client.execute({
    sql: `INSERT INTO duel_entries (duel_id, user_id, name, answers, score, total, ip_hash, entry_token, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [duel.id, who.userId, name, JSON.stringify(answers), review.score, review.total, ipHash(who.ip), entryToken, new Date().toISOString()],
  });
  return { ok: true, entryToken, review };
}

/**
 * The answer review for an entry already played, when someone comes back to
 * the link: found by the token this browser kept, or by the signed-in account.
 */
export async function getEntryReview(code: string, who: { token?: string | null; userId?: number | null }): Promise<DuelReview | null> {
  const duel = await loadDuel(code);
  if (!duel) return null;
  const token = typeof who.token === "string" && /^[A-Za-z0-9_-]{10,64}$/.test(who.token) ? who.token : null;
  if (!token && !who.userId) return null;
  const res = await client.execute(
    token
      ? { sql: "SELECT answers FROM duel_entries WHERE duel_id = ? AND entry_token = ?", args: [duel.id, token] }
      : { sql: "SELECT answers FROM duel_entries WHERE duel_id = ? AND user_id = ?", args: [duel.id, who.userId!] }
  );
  const r = res.rows[0] as any;
  if (!r) return null;
  let answers: number[] = [];
  try {
    answers = JSON.parse(r.answers);
  } catch {}
  const questions = await loadQuestions(duel.cardIds);
  if (answers.length !== questions.length) return null;
  return scoreDuel(questions, answers);
}
