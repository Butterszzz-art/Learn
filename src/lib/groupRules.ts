// Pure parts of study groups (client-safe; unit-tested in tests/groups.test.ts).

export const MAX_GROUP_MEMBERS = 50;
export const MAX_GROUPS_OWNED = 10;

/** ISO-8601 week key for a date, e.g. "2026-W48": one group quiz per group per week. */
export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; // Monday = 1 … Sunday = 7
  t.setUTCDate(t.getUTCDate() + 4 - day); // Thursday of this week decides the year
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Pure: a group name someone typed, tidied; null if unusable. */
export function cleanGroupName(raw: string): string | null {
  const s = raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return s.length >= 2 ? s : null;
}

export interface GroupMemberProgress {
  userId: number;
  name: string;
  isOwner: boolean;
  isYou: boolean;
  entriesDone: number;
  part: number; // the part of the group's series they're on
  ideasSolid: number; // ideas in the field recalled or mastered
  cardsThisWeek: number; // cards read in the field in the last 7 days
}

export interface GroupView {
  id: number;
  code: string;
  name: string;
  interestId: number;
  interestName: string;
  level: string;
  levelLabel: string;
  isOwner: boolean;
  isMember: boolean;
  memberCount: number;
  members: GroupMemberProgress[]; // empty unless the viewer is a member
  syllabus: { name: string; topics: number } | null;
  quiz: { code: string; week: string; played: number; youPlayed: boolean } | null;
  quizNote: string | null; // why there's no quiz yet, when there isn't
}

/** Pure: members ordered for the group page — the viewer first, then by entries finished. */
export function orderMembers(members: GroupMemberProgress[]): GroupMemberProgress[] {
  return [...members].sort((a, b) => Number(b.isYou) - Number(a.isYou) || b.entriesDone - a.entriesDone || a.name.localeCompare(b.name));
}
