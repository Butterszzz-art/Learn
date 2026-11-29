// Server side of the progress path (see path.ts): loads each series with
// this reader's activity, places entries on it, and notices when a part
// has just been finished.
import { client } from "@/db";
import type { Level } from "@/db/schema";
import { LEVELS } from "@/db/schema";
import { levelDistance } from "./rank";
import { masteryOf } from "./learning";
import { buildPath, newlyCompleteParts, positionOn, PART_SIZE } from "./path";
import type { EntryRow, PathPosition, SeriesPath } from "./path";

function marks(n: number): string {
  return Array.from({ length: n }, () => "?").join(",");
}

const key = (interestId: number, level: Level) => `${interestId}:${level}`;

/** Every published series entry for the given (interest, level) pairs, in reading order, with this reader's activity. */
async function loadRows(userId: number, pairs: { interestId: number; level: Level }[]): Promise<Map<string, EntryRow[]>> {
  const out = new Map<string, EntryRow[]>();
  if (pairs.length === 0) return out;
  const where = pairs.map(() => "(d.interest_id = ? AND d.level = ?)").join(" OR ");
  const res = await client.execute({
    sql: `SELECT d.id, d.interest_id, d.level, d.topic,
                 (SELECT COUNT(*) FROM cards c WHERE c.deep_dive_id = d.id AND c.type = 'bite' AND c.status = 'published') AS bites,
                 (SELECT COUNT(*) FROM cards c JOIN user_cards uc ON uc.card_id = c.id AND uc.user_id = ?
                   WHERE c.deep_dive_id = d.id AND c.type = 'bite' AND c.status = 'published' AND uc.completed = 1) AS bites_done,
                 (SELECT COUNT(*) FROM cards c JOIN user_cards uc ON uc.card_id = c.id AND uc.user_id = ?
                   WHERE c.deep_dive_id = d.id) AS touched,
                 (SELECT COUNT(*) FROM concepts k WHERE k.deep_dive_id = d.id) AS concepts
          FROM deep_dives d
          WHERE d.status = 'published' AND d.origin = 'syllabus' AND (${where})
          ORDER BY d.interest_id, d.level, COALESCE(d.seq, 1000000), d.id`,
    args: [userId, userId, ...pairs.flatMap((p) => [p.interestId, p.level])],
  });
  for (const r of res.rows as any[]) {
    const k = key(Number(r.interest_id), r.level as Level);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push({
      id: Number(r.id),
      topic: r.topic,
      bites: Number(r.bites ?? 0),
      bitesDone: Number(r.bites_done ?? 0),
      touched: Number(r.touched ?? 0),
      concepts: Number(r.concepts ?? 0),
    });
  }
  return out;
}

/**
 * The path for each followed field. Like the feed, a field whose own level
 * has nothing written yet shows the nearest level that does.
 */
export async function getSeriesPaths(userId: number, interests: { id: number; name: string; level: Level }[]): Promise<SeriesPath[]> {
  if (interests.length === 0) return [];
  const rows = await loadRows(
    userId,
    interests.flatMap((i) => LEVELS.map((level) => ({ interestId: i.id, level })))
  );
  return interests.map((i) => {
    const allowed: readonly Level[] = i.level === "research_level" ? LEVELS : LEVELS.filter((l) => l !== "research_level");
    const withContent = allowed.filter((l) => (rows.get(key(i.id, l)) ?? []).some((r) => r.bites > 0));
    const level = withContent.includes(i.level) || withContent.length === 0
      ? i.level
      : [...withContent].sort((a, b) => levelDistance(a, i.level) - levelDistance(b, i.level))[0];
    return buildPath({ interestId: i.id, interestName: i.name, level }, rows.get(key(i.id, level)) ?? []);
  });
}

/** Footer positions for the series entries behind a page of cards. */
export async function pathPositions(userId: number, deepDiveIds: number[]): Promise<Map<number, PathPosition>> {
  const out = new Map<number, PathPosition>();
  if (deepDiveIds.length === 0) return out;
  const res = await client.execute({
    sql: `SELECT id, interest_id, level FROM deep_dives WHERE id IN (${marks(deepDiveIds.length)}) AND origin = 'syllabus' AND interest_id IS NOT NULL`,
    args: deepDiveIds,
  });
  const pairs = new Map<string, { interestId: number; level: Level }>();
  for (const r of res.rows as any[]) pairs.set(key(Number(r.interest_id), r.level), { interestId: Number(r.interest_id), level: r.level });
  if (pairs.size === 0) return out;
  const rows = await loadRows(userId, [...pairs.values()]);
  for (const [k, pair] of pairs) {
    const path = buildPath({ ...pair, interestName: "" }, rows.get(k) ?? []);
    for (const id of deepDiveIds) {
      const pos = positionOn(path, id);
      if (pos) out.set(id, pos);
    }
  }
  return out;
}

export interface Milestone {
  interestId: number;
  interestName: string;
  level: Level;
  part: number;
  entries: number;
  conceptsMet: number;
  conceptsSolid: number;
  concepts: string[]; // a few names from the part, for the card
  nextTopic: string | null;
}

/**
 * Parts finished since the last check. Each is recorded once, so its
 * completion card appears once. When several finished parts are found at
 * the same time (the first check after this shipped), only the latest one
 * in each field gets a card; the rest are recorded quietly.
 */
export async function takeNewMilestones(userId: number, paths: SeriesPath[]): Promise<Milestone[]> {
  const candidates = paths.filter((p) => p.parts.some((x) => x.complete));
  if (candidates.length === 0) return [];
  const marked = await client.execute({
    sql: "SELECT interest_id, level, part FROM user_milestones WHERE user_id = ?",
    args: [userId],
  });
  const seen = new Set((marked.rows as any[]).map((r) => `${r.interest_id}:${r.level}:${r.part}`));
  const out: Milestone[] = [];
  for (const path of candidates) {
    const already = new Set(path.parts.filter((p) => seen.has(`${path.interestId}:${path.level}:${p.part}`)).map((p) => p.part));
    const fresh = newlyCompleteParts(path, already);
    if (fresh.length === 0) continue;
    const now = new Date().toISOString();
    for (const part of fresh) {
      await client.execute({
        sql: "INSERT OR IGNORE INTO user_milestones (user_id, interest_id, level, part, reached_at) VALUES (?, ?, ?, ?, ?)",
        args: [userId, path.interestId, path.level, part, now],
      });
    }
    const part = Math.max(...fresh);
    const slice = path.entries.slice((part - 1) * PART_SIZE, part * PART_SIZE);
    const ids = slice.map((e) => e.id);
    const conceptRes = await client.execute({
      sql: `SELECT k.name, uc.reps, uc.state, uc.stability, uc.user_id AS has_state
            FROM concepts k LEFT JOIN user_concepts uc ON uc.concept_id = k.id AND uc.user_id = ?
            WHERE k.deep_dive_id IN (${marks(ids.length)}) ORDER BY k.difficulty, k.id`,
      args: [userId, ...ids],
    });
    let met = 0;
    let solid = 0;
    const names: string[] = [];
    for (const r of conceptRes.rows as any[]) {
      const m = masteryOf(r.has_state === null ? null : { reps: Number(r.reps), state: Number(r.state), stability: Number(r.stability) });
      if (m !== "unseen") {
        met++;
        if (names.length < 6) names.push(r.name);
      }
      if (m === "recalled" || m === "mastered") solid++;
    }
    out.push({
      interestId: path.interestId,
      interestName: path.interestName,
      level: path.level,
      part,
      entries: slice.length,
      conceptsMet: met,
      conceptsSolid: solid,
      concepts: names,
      nextTopic: path.entries[part * PART_SIZE]?.topic ?? null,
    });
  }
  return out;
}

/** When each finished part was reached, for the path page. */
export async function milestoneDates(userId: number): Promise<Map<string, string>> {
  const res = await client.execute({ sql: "SELECT interest_id, level, part, reached_at FROM user_milestones WHERE user_id = ?", args: [userId] });
  return new Map((res.rows as any[]).map((r) => [`${r.interest_id}:${r.level}:${r.part}`, r.reached_at as string]));
}
