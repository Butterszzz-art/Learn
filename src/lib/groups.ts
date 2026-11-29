// Study groups: a handful of people following one field at one level
// together, such as a class or a reading group.
//
// What members share is deliberately narrow: the name they chose for the
// group, their progress in the group's field (entries finished, ideas solid,
// cards read this week) and their scores on the weekly group quiz. Nothing
// about other fields, their library, saved cards or anything they wrote.
//
// A group can carry one course syllabus, shared by its owner. Every member
// then gets the "not on your syllabus" / "newer than the assigned reading"
// notes on entries, exactly as if they had pasted it themselves.
import { randomBytes } from "node:crypto";
import { client } from "@/db";
import type { Level } from "@/db/schema";
import { LEVELS, LEVEL_LABELS } from "@/db/schema";
import { getSeriesPaths } from "./progress";
import { masteryOf } from "./learning";
import { cleanName, DUEL_MIN, DUEL_SIZE } from "./duelRules";
import { newDuelCode } from "./duels";
import { cleanGroupName, orderMembers, weekKey, MAX_GROUP_MEMBERS, MAX_GROUPS_OWNED } from "./groupRules";
import type { GroupMemberProgress, GroupView } from "./groupRules";

function marks(n: number): string {
  return Array.from({ length: n }, () => "?").join(",");
}

interface GroupRow {
  id: number;
  code: string;
  name: string;
  interestId: number;
  level: Level;
  ownerUserId: number;
  syllabusId: number | null;
}

function toGroup(r: any): GroupRow {
  return {
    id: Number(r.id),
    code: r.code,
    name: r.name,
    interestId: Number(r.interest_id),
    level: r.level as Level,
    ownerUserId: Number(r.owner_user_id),
    syllabusId: r.syllabus_id === null ? null : Number(r.syllabus_id),
  };
}

async function loadGroup(code: string): Promise<GroupRow | null> {
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(code)) return null;
  const res = await client.execute({ sql: "SELECT * FROM study_groups WHERE code = ?", args: [code] });
  return res.rows[0] ? toGroup(res.rows[0]) : null;
}

async function isMember(groupId: number, userId: number): Promise<boolean> {
  const res = await client.execute({ sql: "SELECT 1 FROM study_group_members WHERE group_id = ? AND user_id = ?", args: [groupId, userId] });
  return res.rows.length > 0;
}

/** Makes sure the person follows the group's field; someone new to it starts at the group's level. */
async function followField(userId: number, interestId: number, level: Level): Promise<void> {
  await client.execute({
    sql: `INSERT INTO user_interest_prefs (user_id, interest_id, level, enabled) VALUES (?, ?, ?, 1)
          ON CONFLICT(user_id, interest_id) DO UPDATE SET enabled = 1`,
    args: [userId, interestId, level],
  });
}

export type GroupResult<T> = ({ ok: true } & T) | { ok: false; error: string; status?: number };

export interface NewGroupInput {
  name: unknown;
  interestId: unknown;
  level?: unknown;
  memberName?: unknown;
  syllabusId?: unknown;
}

export async function createGroup(userId: number, displayName: string | null, input: NewGroupInput): Promise<GroupResult<{ code: string }>> {
  const name = cleanGroupName(typeof input.name === "string" ? input.name : "");
  if (!name) return { ok: false, error: "Give the group a name." };
  const interestId = Number(input.interestId);
  const interest = await client.execute({
    sql: "SELECT id FROM interests WHERE id = ? AND is_library_book = 0 AND (is_custom = 0 OR created_by_user_id = ?)",
    args: [Number.isInteger(interestId) ? interestId : -1, userId],
  });
  if (!interest.rows[0]) return { ok: false, error: "Pick a field for the group." };
  const pref = await client.execute({ sql: "SELECT level FROM user_interest_prefs WHERE user_id = ? AND interest_id = ?", args: [userId, interestId] });
  const level = (LEVELS as readonly string[]).includes(String(input.level))
    ? (input.level as Level)
    : ((pref.rows[0] as any)?.level as Level | undefined) ?? "some_background";
  const memberName = cleanName(typeof input.memberName === "string" ? input.memberName : "") ?? cleanName(displayName ?? "");
  if (!memberName) return { ok: false, error: "Add the name the group will see you as." };

  let syllabusId: number | null = null;
  if (input.syllabusId !== undefined && input.syllabusId !== null && input.syllabusId !== "") {
    const s = await client.execute({ sql: "SELECT id FROM syllabi WHERE id = ? AND user_id = ? AND interest_id = ?", args: [Number(input.syllabusId), userId, interestId] });
    if (!s.rows[0]) return { ok: false, error: "That syllabus isn't one of yours for this field." };
    syllabusId = Number((s.rows[0] as any).id);
  }

  const owned = await client.execute({ sql: "SELECT COUNT(*) AS n FROM study_groups WHERE owner_user_id = ?", args: [userId] });
  if (Number((owned.rows[0] as any)?.n ?? 0) >= MAX_GROUPS_OWNED) return { ok: false, error: `You can run up to ${MAX_GROUPS_OWNED} groups.` };

  const code = randomBytes(6).toString("base64url");
  const now = new Date().toISOString();
  const res = await client.execute({
    sql: `INSERT INTO study_groups (code, name, interest_id, level, owner_user_id, syllabus_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    args: [code, name, interestId, level, userId, syllabusId, now],
  });
  const groupId = Number((res.rows[0] as any).id);
  await client.execute({
    sql: "INSERT INTO study_group_members (group_id, user_id, member_name, joined_at) VALUES (?, ?, ?, ?)",
    args: [groupId, userId, memberName, now],
  });
  await followField(userId, interestId, level);
  return { ok: true, code };
}

export async function joinGroup(code: string, userId: number, displayName: string | null, memberNameRaw: unknown): Promise<GroupResult<{}>> {
  const g = await loadGroup(code);
  if (!g) return { ok: false, error: "This group doesn't exist.", status: 404 };
  if (await isMember(g.id, userId)) return { ok: true };
  const memberName = cleanName(typeof memberNameRaw === "string" ? memberNameRaw : "") ?? cleanName(displayName ?? "");
  if (!memberName) return { ok: false, error: "Add the name the group will see you as." };
  const count = await client.execute({ sql: "SELECT COUNT(*) AS n FROM study_group_members WHERE group_id = ?", args: [g.id] });
  if (Number((count.rows[0] as any)?.n ?? 0) >= MAX_GROUP_MEMBERS) return { ok: false, error: "This group is full.", status: 409 };
  await client.execute({
    sql: "INSERT OR IGNORE INTO study_group_members (group_id, user_id, member_name, joined_at) VALUES (?, ?, ?, ?)",
    args: [g.id, userId, memberName, new Date().toISOString()],
  });
  await followField(userId, g.interestId, g.level);
  return { ok: true };
}

/** Leaving a group. The owner leaving ends the group for everyone. */
export async function leaveGroup(code: string, userId: number): Promise<GroupResult<{ deleted: boolean }>> {
  const g = await loadGroup(code);
  if (!g) return { ok: false, error: "This group doesn't exist.", status: 404 };
  if (g.ownerUserId === userId) {
    await deleteGroupRows(g.id);
    return { ok: true, deleted: true };
  }
  await client.execute({ sql: "DELETE FROM study_group_members WHERE group_id = ? AND user_id = ?", args: [g.id, userId] });
  return { ok: true, deleted: false };
}

/** The owner removing someone. */
export async function removeMember(code: string, ownerId: number, memberUserId: number): Promise<GroupResult<{}>> {
  const g = await loadGroup(code);
  if (!g) return { ok: false, error: "This group doesn't exist.", status: 404 };
  if (g.ownerUserId !== ownerId) return { ok: false, error: "Only the person who started the group can do that.", status: 403 };
  if (memberUserId === ownerId) return { ok: false, error: "Leave the group instead." };
  await client.execute({ sql: "DELETE FROM study_group_members WHERE group_id = ? AND user_id = ?", args: [g.id, memberUserId] });
  return { ok: true };
}

async function deleteGroupRows(groupId: number): Promise<void> {
  await client.execute({ sql: "DELETE FROM duel_entries WHERE duel_id IN (SELECT id FROM duels WHERE group_id = ?)", args: [groupId] });
  await client.execute({ sql: "DELETE FROM duels WHERE group_id = ?", args: [groupId] });
  await client.execute({ sql: "DELETE FROM study_group_members WHERE group_id = ?", args: [groupId] });
  await client.execute({ sql: "DELETE FROM study_groups WHERE id = ?", args: [groupId] });
}

/** For account deletion: groups the person owns end; their memberships go. */
export async function deleteGroupsForUser(userId: number): Promise<void> {
  const owned = await client.execute({ sql: "SELECT id FROM study_groups WHERE owner_user_id = ?", args: [userId] });
  for (const r of owned.rows as any[]) await deleteGroupRows(Number(r.id));
  await client.execute({ sql: "DELETE FROM study_group_members WHERE user_id = ?", args: [userId] });
}

/** Groups this person belongs to, for the Groups page. */
export async function listMyGroups(userId: number): Promise<{ code: string; name: string; interestName: string; levelLabel: string; members: number; isOwner: boolean }[]> {
  const res = await client.execute({
    sql: `SELECT g.code, g.name, g.level, g.owner_user_id, i.name AS interest_name,
                 (SELECT COUNT(*) FROM study_group_members m2 WHERE m2.group_id = g.id) AS members
          FROM study_group_members m JOIN study_groups g ON g.id = m.group_id JOIN interests i ON i.id = g.interest_id
          WHERE m.user_id = ? ORDER BY m.joined_at DESC`,
    args: [userId],
  });
  return (res.rows as any[]).map((r) => ({
    code: r.code,
    name: r.name,
    interestName: r.interest_name,
    levelLabel: LEVEL_LABELS[r.level as Level] ?? r.level,
    members: Number(r.members),
    isOwner: Number(r.owner_user_id) === userId,
  }));
}

/**
 * This week's group quiz: a duel shared by the whole group, created the
 * first time anyone opens the group in a new week. Questions come from
 * entries members read this week, topped up from the start of the group's
 * series. Null (with a reason) when the field doesn't have enough yet.
 */
async function weeklyQuiz(g: GroupRow): Promise<{ code: string; week: string } | { note: string }> {
  const week = weekKey(new Date());
  const existing = await client.execute({ sql: "SELECT code FROM duels WHERE group_id = ? AND period = ?", args: [g.id, week] });
  if (existing.rows[0]) return { code: (existing.rows[0] as any).code, week };

  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const res = await client.execute({
    sql: `SELECT c.id, c.payload,
                 EXISTS (SELECT 1 FROM user_cards uc JOIN cards c2 ON c2.id = uc.card_id
                         WHERE c2.deep_dive_id = c.deep_dive_id AND uc.seen_at >= ?
                           AND uc.user_id IN (SELECT user_id FROM study_group_members WHERE group_id = ?)) AS read_this_week
          FROM cards c JOIN deep_dives d ON d.id = c.deep_dive_id
          WHERE c.type = 'quiz' AND c.status = 'published' AND d.status = 'published'
            AND d.interest_id = ? AND d.level = ? AND d.origin = 'syllabus'
          ORDER BY read_this_week DESC, COALESCE(d.seq, 1000000), c.seq
          LIMIT 60`,
    args: [weekAgo, g.id, g.interestId, g.level],
  });
  const ids: number[] = [];
  for (const r of res.rows as any[]) {
    try {
      const p = JSON.parse(r.payload);
      if (Array.isArray(p.options) && p.options.length === 4 && Number.isInteger(p.correctIndex)) ids.push(Number(r.id));
    } catch {}
    if (ids.length === DUEL_SIZE) break;
  }
  if (ids.length < DUEL_MIN) return { note: "The weekly quiz starts once this field has a few more entries at the group's level." };
  const code = newDuelCode();
  // INSERT OR IGNORE plus the unique (group_id, period) index: two members opening the page at once make one quiz.
  await client.execute({
    sql: "INSERT OR IGNORE INTO duels (code, creator_user_id, card_ids, created_at, group_id, period) VALUES (?, ?, ?, ?, ?, ?)",
    args: [code, g.ownerUserId, JSON.stringify(ids), new Date().toISOString(), g.id, week],
  });
  const made = await client.execute({ sql: "SELECT code FROM duels WHERE group_id = ? AND period = ?", args: [g.id, week] });
  return { code: (made.rows[0] as any).code, week };
}

/** The group page. Non-members see only what they need to decide whether to join. */
export async function getGroupView(code: string, viewerId: number): Promise<GroupView | null> {
  const g = await loadGroup(code);
  if (!g) return null;
  const [interestRes, memberRes, syllabusRes] = await Promise.all([
    client.execute({ sql: "SELECT name FROM interests WHERE id = ?", args: [g.interestId] }),
    client.execute({ sql: "SELECT user_id, member_name FROM study_group_members WHERE group_id = ? ORDER BY joined_at", args: [g.id] }),
    g.syllabusId
      ? client.execute({
          sql: "SELECT s.name, (SELECT COUNT(*) FROM syllabus_topics t WHERE t.syllabus_id = s.id) AS topics FROM syllabi s WHERE s.id = ?",
          args: [g.syllabusId],
        })
      : Promise.resolve(null),
  ]);
  const interestName = (interestRes.rows[0] as any)?.name ?? "A field";
  const memberRows = memberRes.rows as any[];
  const member = memberRows.some((r) => Number(r.user_id) === viewerId);
  const s = syllabusRes?.rows[0] as any;
  const base: GroupView = {
    id: g.id,
    code: g.code,
    name: g.name,
    interestId: g.interestId,
    interestName,
    level: g.level,
    levelLabel: LEVEL_LABELS[g.level],
    isOwner: g.ownerUserId === viewerId,
    isMember: member,
    memberCount: memberRows.length,
    members: [],
    syllabus: s ? { name: s.name, topics: Number(s.topics) } : null,
    quiz: null,
    quizNote: null,
  };
  if (!member) return base;

  const ids = memberRows.map((r) => Number(r.user_id));
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const [conceptRes, weekRes, quiz] = await Promise.all([
    client.execute({
      sql: `SELECT uc.user_id, uc.reps, uc.state, uc.stability FROM user_concepts uc JOIN concepts k ON k.id = uc.concept_id
            WHERE k.interest_id = ? AND uc.user_id IN (${marks(ids.length)})`,
      args: [g.interestId, ...ids],
    }),
    client.execute({
      sql: `SELECT user_id, COUNT(*) AS n FROM user_cards WHERE interest_id = ? AND seen_at >= ? AND user_id IN (${marks(ids.length)}) GROUP BY user_id`,
      args: [g.interestId, weekAgo, ...ids],
    }),
    weeklyQuiz(g),
  ]);
  const solid = new Map<number, number>();
  for (const r of conceptRes.rows as any[]) {
    const m = masteryOf({ reps: Number(r.reps), state: Number(r.state), stability: Number(r.stability) });
    if (m === "recalled" || m === "mastered") solid.set(Number(r.user_id), (solid.get(Number(r.user_id)) ?? 0) + 1);
  }
  const week = new Map((weekRes.rows as any[]).map((r) => [Number(r.user_id), Number(r.n)]));

  const members: GroupMemberProgress[] = [];
  for (const r of memberRows) {
    const uid = Number(r.user_id);
    const [path] = await getSeriesPaths(uid, [{ id: g.interestId, name: interestName, level: g.level }]);
    members.push({
      userId: uid,
      name: r.member_name,
      isOwner: uid === g.ownerUserId,
      isYou: uid === viewerId,
      entriesDone: path?.level === g.level ? path.doneCount : 0,
      part: path?.level === g.level ? path.currentPart : 1,
      ideasSolid: solid.get(uid) ?? 0,
      cardsThisWeek: week.get(uid) ?? 0,
    });
  }

  let quizView: GroupView["quiz"] = null;
  let quizNote: string | null = null;
  if ("code" in quiz) {
    const played = await client.execute({
      sql: `SELECT COUNT(*) AS n, SUM(CASE WHEN e.user_id = ? THEN 1 ELSE 0 END) AS mine
            FROM duel_entries e JOIN duels d ON d.id = e.duel_id WHERE d.code = ?`,
      args: [viewerId, quiz.code],
    });
    const p = played.rows[0] as any;
    quizView = { code: quiz.code, week: quiz.week, played: Number(p?.n ?? 0), youPlayed: Number(p?.mine ?? 0) > 0 };
  } else quizNote = quiz.note;

  return { ...base, members: orderMembers(members), quiz: quizView, quizNote };
}

/** Syllabus ids shared with this person through groups for a field (used by syllabus.ts). */
export async function groupSyllabusIds(userId: number, interestId: number): Promise<number[]> {
  const res = await client.execute({
    sql: `SELECT DISTINCT g.syllabus_id FROM study_groups g JOIN study_group_members m ON m.group_id = g.id
          WHERE m.user_id = ? AND g.interest_id = ? AND g.syllabus_id IS NOT NULL`,
    args: [userId, interestId],
  });
  return (res.rows as any[]).map((r) => Number(r.syllabus_id));
}
