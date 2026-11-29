// Study groups: membership, what members can see, the shared syllabus,
// the weekly quiz, leaving and deletion — plus the safe sign-in return path.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanGroupName, orderMembers, weekKey } from "@/lib/groupRules";
import { safeNextPath } from "@/lib/nextPath";

const dbFile = path.join(os.tmpdir(), `neuron-groups-${process.pid}-${Date.now()}.db`);
process.env.NEURON_LOCAL_DB = "1";
process.env.NEURON_DB_FILE = dbFile;

describe("group rules", () => {
  it("names ISO weeks", () => {
    expect(weekKey(new Date("2026-11-29T12:00:00Z"))).toBe("2026-W48"); // a Sunday
    expect(weekKey(new Date("2026-11-30T00:00:00Z"))).toBe("2026-W49"); // the Monday after
    expect(weekKey(new Date("2027-01-01T00:00:00Z"))).toBe("2026-W53"); // belongs to the last week of 2026
    expect(weekKey(new Date("2024-12-30T00:00:00Z"))).toBe("2025-W01");
  });

  it("tidies group names", () => {
    expect(cleanGroupName("  PSYC <301>  group ")).toBe("PSYC 301 group");
    expect(cleanGroupName("x")).toBeNull();
  });

  it("lists you first, then by entries finished", () => {
    const m = (name: string, entriesDone: number, isYou = false) => ({ userId: 1, name, isOwner: false, isYou, entriesDone, part: 1, ideasSolid: 0, cardsThisWeek: 0 });
    expect(orderMembers([m("A", 1), m("B", 9), m("Me", 0, true)]).map((x) => x.name)).toEqual(["Me", "B", "A"]);
  });

  it("only returns to invite and duel pages after sign-in", () => {
    expect(safeNextPath("/g/AbC123xy")).toBe("/g/AbC123xy");
    expect(safeNextPath("/d/AbC123xy")).toBe("/d/AbC123xy");
    for (const bad of ["//evil.example", "https://evil.example", "/\\evil", "/settings", "/g/../admin", "/g/", null]) expect(safeNextPath(bad)).toBeNull();
  });
});

describe("database: study groups", () => {
  let db: typeof import("@/db");
  let groups: typeof import("@/lib/groups");
  let syllabus: typeof import("@/lib/syllabus");
  let n: number;
  let owner: number;
  let friend: number;
  let other: number;
  let code: string;

  const mkUser = async (email: string) =>
    Number(((await db.client.execute({ sql: "INSERT INTO users (email, password_hash, onboarded_at) VALUES (?, 'x', current_timestamp) RETURNING id", args: [email] })).rows[0] as any).id);

  beforeAll(async () => {
    db = await import("@/db");
    const { ensureDb } = await import("@/db/bootstrap");
    await ensureDb();
    groups = await import("@/lib/groups");
    syllabus = await import("@/lib/syllabus");
    n = Number(((await db.client.execute("SELECT id FROM interests WHERE slug = 'neuroscience'")).rows[0] as any).id);
    owner = await mkUser("owner@example.test");
    friend = await mkUser("friend@example.test");
    other = await mkUser("other@example.test");
    await db.client.execute({ sql: "INSERT INTO user_interest_prefs (user_id, interest_id, level, enabled) VALUES (?, ?, 'some_background', 1)", args: [owner, n] });

    // The owner's syllabus for the field, and one for someone else.
    const s = await db.client.execute({ sql: "INSERT INTO syllabi (interest_id, user_id, name, raw_content) VALUES (?, ?, 'PSYC301', 'x') RETURNING id", args: [n, owner] });
    await db.client.execute({ sql: "INSERT INTO syllabus_topics (syllabus_id, topic) VALUES (?, 'Working memory')", args: [Number((s.rows[0] as any).id)] });
    await db.client.execute({ sql: "INSERT INTO syllabi (interest_id, user_id, name, raw_content) VALUES (?, ?, 'Not mine', 'x')", args: [n, other] });

    // A series at the group's level with five quick checks.
    const d = await db.client.execute({
      sql: "INSERT INTO deep_dives (interest_id, topic, content, level, seq, origin, status) VALUES (?, 'Memory', 'B', 'some_background', 1, 'syllabus', 'published') RETURNING id",
      args: [n],
    });
    const dive = Number((d.rows[0] as any).id);
    for (let i = 0; i < 5; i++) {
      await db.client.execute({
        sql: "INSERT INTO cards (type, interest_id, level, deep_dive_id, seq, title, body, payload, dedupe_key) VALUES ('quiz', ?, 'some_background', ?, ?, 'Memory', ?, ?, ?)",
        args: [n, dive, 10 + i, `Q${i}?`, JSON.stringify({ options: ["a", "b", "c", "d"], correctIndex: 1, explanation: "x" }), `g:q${i}`],
      });
    }
  });

  afterAll(() => {
    db?.client.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.rmSync(dbFile + suffix, { force: true });
      } catch {}
    }
  });

  it("checks what a new group asks for", async () => {
    expect((await groups.createGroup(owner, null, { name: "", interestId: n, memberName: "Owner" })).ok).toBe(false);
    expect((await groups.createGroup(owner, null, { name: "Class", interestId: 999999, memberName: "Owner" })).ok).toBe(false);
    expect((await groups.createGroup(owner, null, { name: "Class", interestId: n, memberName: " " })).ok).toBe(false);
    const notMine = Number(((await db.client.execute("SELECT id FROM syllabi WHERE name = 'Not mine'")).rows[0] as any).id);
    expect((await groups.createGroup(owner, null, { name: "Class", interestId: n, memberName: "Owner", syllabusId: notMine })).ok).toBe(false);
  });

  it("starts a group at the owner's level, sharing their syllabus", async () => {
    const mine = Number(((await db.client.execute("SELECT id FROM syllabi WHERE name = 'PSYC301'")).rows[0] as any).id);
    const res = await groups.createGroup(owner, null, { name: "PSYC301 study group", interestId: n, memberName: "Ola", syllabusId: mine });
    expect(res.ok).toBe(true);
    code = (res as { code: string }).code;
    const view = (await groups.getGroupView(code, owner))!;
    expect(view.level).toBe("some_background");
    expect(view.isOwner && view.isMember).toBe(true);
    expect(view.syllabus).toEqual({ name: "PSYC301", topics: 1 });
  });

  it("shows outsiders only the invite, not members' progress", async () => {
    const view = (await groups.getGroupView(code, other))!;
    expect(view.isMember).toBe(false);
    expect(view.members).toEqual([]);
    expect(view.quiz).toBeNull();
    expect(view.memberCount).toBe(1);
  });

  it("joining follows the field at the group's level and shares the syllabus", async () => {
    expect(await syllabus.getSyllabusContext(friend, n)).toEqual([]);
    expect((await groups.joinGroup(code, friend, null, "Fin")).ok).toBe(true);
    expect((await groups.joinGroup(code, friend, null, "Fin")).ok).toBe(true); // idempotent
    const pref = (await db.client.execute({ sql: "SELECT level, enabled FROM user_interest_prefs WHERE user_id = ? AND interest_id = ?", args: [friend, n] })).rows[0] as any;
    expect(pref).toMatchObject({ level: "some_background", enabled: 1 });
    const ctx = await syllabus.getSyllabusContext(friend, n);
    expect(ctx.map((c) => c.courseName)).toEqual(["PSYC301"]);
  });

  it("shows members each other's progress, and one weekly quiz for everyone", async () => {
    const a = (await groups.getGroupView(code, friend))!;
    expect(a.members.map((m) => [m.name, m.isYou, m.isOwner])).toEqual([
      ["Fin", true, false],
      ["Ola", false, true],
    ]);
    expect(a.quiz?.code).toBeTruthy();
    const b = (await groups.getGroupView(code, owner))!;
    expect(b.quiz?.code).toBe(a.quiz?.code);
    const duels = await import("@/lib/duels");
    const dv = (await duels.getDuelView(a.quiz!.code, owner))!;
    expect(dv.groupName).toBe("PSYC301 study group");
    expect(dv.isCreator).toBe(false);
    expect(dv.questions.length).toBe(5);
  });

  it("lets the owner remove a member, and members leave", async () => {
    expect((await groups.removeMember(code, friend, owner)).ok).toBe(false); // not the owner
    expect((await groups.removeMember(code, owner, friend)).ok).toBe(true);
    expect((await groups.getGroupView(code, friend))!.isMember).toBe(false);
    expect(await syllabus.getSyllabusContext(friend, n)).toEqual([]);
    await groups.joinGroup(code, friend, null, "Fin");
    expect((await groups.leaveGroup(code, friend)).ok).toBe(true);
    expect((await groups.listMyGroups(friend)).length).toBe(0);
  });

  it("ends the group, with its quizzes, when the owner leaves or deletes their account", async () => {
    await groups.joinGroup(code, friend, null, "Fin");
    const res = await groups.leaveGroup(code, owner);
    expect(res.ok && res.deleted).toBe(true);
    expect(await groups.getGroupView(code, friend)).toBeNull();
    expect(Number(((await db.client.execute("SELECT COUNT(*) AS n FROM duels WHERE group_id IS NOT NULL")).rows[0] as any).n)).toBe(0);

    const again = await groups.createGroup(owner, null, { name: "Second", interestId: n, memberName: "Ola" });
    const c2 = (again as { code: string }).code;
    await groups.joinGroup(c2, friend, null, "Fin");
    await groups.deleteGroupsForUser(owner);
    expect(await groups.getGroupView(c2, friend)).toBeNull();
    expect(Number(((await db.client.execute({ sql: "SELECT COUNT(*) AS n FROM study_group_members WHERE user_id = ?", args: [friend] })).rows[0] as any).n)).toBe(0);
  });
});
