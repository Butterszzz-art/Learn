// Friend duels: picking questions, playing with and without an account,
// server-side checking, and keeping answers private until you've played.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanName, scoreDuel, versusLine } from "@/lib/duelRules";

const dbFile = path.join(os.tmpdir(), `neuron-duels-${process.pid}-${Date.now()}.db`);
process.env.NEURON_LOCAL_DB = "1";
process.env.NEURON_DB_FILE = dbFile;

describe("duel rules", () => {
  const qs = [0, 1, 2].map((i) => ({ cardId: i, question: `Q${i}`, options: ["a", "b", "c", "d"], interestName: null, correctIndex: i, explanation: `E${i}` }));

  it("scores answers and keeps the explanations", () => {
    const r = scoreDuel(qs, [0, 3, 2]);
    expect(r.score).toBe(2);
    expect(r.total).toBe(3);
    expect(r.items[1]).toMatchObject({ picked: 3, correctIndex: 1, correct: false, explanation: "E1" });
  });

  it("tidies names", () => {
    expect(cleanName("  Sam   <b>R</b> ")).toBe("Sam bR/b");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("x".repeat(50))?.length).toBe(30);
  });

  it("compares with the starter in words", () => {
    expect(versusLine({ score: 4, total: 5 }, { name: "Ana", score: 3 })).toBe("You got 4 of 5, ahead of Ana's 3.");
    expect(versusLine({ score: 3, total: 5 }, { name: "Ana", score: 3 })).toBe("You got 3 of 5, level with Ana.");
    expect(versusLine({ score: 1, total: 5 }, { name: "Ana", score: 3 })).toBe("You got 1 of 5. Ana got 3.");
    expect(versusLine({ score: 1, total: 5 }, null)).toBe("You got 1 of 5.");
  });
});

describe("database: duels", () => {
  let db: typeof import("@/db");
  let duels: typeof import("@/lib/duels");
  let ana: number;
  let ben: number;
  const quizIds: number[] = [];

  beforeAll(async () => {
    db = await import("@/db");
    const { ensureDb } = await import("@/db/bootstrap");
    await ensureDb();
    duels = await import("@/lib/duels");
    const mk = async (email: string, name: string) =>
      Number(
        ((
          await db.client.execute({
            sql: "INSERT INTO users (email, password_hash, display_name, onboarded_at) VALUES (?, 'x', ?, current_timestamp) RETURNING id",
            args: [email, name],
          })
        ).rows[0] as any).id
      );
    ana = await mk("ana@example.test", "Ana");
    ben = await mk("ben@example.test", "Ben");
    const n = Number(((await db.client.execute("SELECT id FROM interests WHERE slug = 'neuroscience'")).rows[0] as any).id);
    const d = Number(
      ((
        await db.client.execute({
          sql: "INSERT INTO deep_dives (interest_id, topic, content, level, origin) VALUES (?, 'T', 'B', 'new_to_this', 'syllabus') RETURNING id",
          args: [n],
        })
      ).rows[0] as any).id
    );
    for (let i = 0; i < 6; i++) {
      const payload = i === 5 ? { options: ["only", "three", "options"], correctIndex: 0 } : { options: ["a", "b", "c", "d"], correctIndex: i % 4, explanation: `Because ${i}` };
      const c = await db.client.execute({
        sql: "INSERT INTO cards (type, interest_id, level, deep_dive_id, title, body, payload, dedupe_key) VALUES ('quiz', ?, 'new_to_this', ?, 'T', ?, ?, ?) RETURNING id",
        args: [n, d, `Question ${i}?`, JSON.stringify(payload), `duel:q${i}`],
      });
      quizIds.push(Number((c.rows[0] as any).id));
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

  it("won't start a duel without enough quick checks from this week", async () => {
    const res = await duels.createDuel(ana);
    expect(res.ok).toBe(false);
  });

  it("starts one from the week's well-formed questions, and hides the answers", async () => {
    const now = new Date().toISOString();
    // Ana answered two this week; the rest come from the same entry.
    for (const id of quizIds.slice(0, 2)) {
      await db.client.execute({ sql: "INSERT INTO user_cards (user_id, card_id, card_type, seen_at) VALUES (?, ?, 'quiz', ?)", args: [ana, id, now] });
    }
    const res = await duels.createDuel(ana);
    expect(res.ok).toBe(true);
    const code = (res as { code: string }).code;
    const view = (await duels.getDuelView(code, ana))!;
    expect(view.isCreator).toBe(true);
    expect(view.creatorName).toBe("Ana");
    expect(view.questions.length).toBe(5);
    expect(view.questions.map((q) => q.cardId)).not.toContain(quizIds[5]); // the malformed one
    expect(JSON.stringify(view.questions)).not.toMatch(/correctIndex|Because/);
    expect(await duels.getEntryReview(code, { token: null, userId: null })).toBeNull();
  });

  it("checks answers on the server, records each player once, and returns the review by token", async () => {
    const code = (await db.client.execute("SELECT code FROM duels LIMIT 1")).rows[0] as any;
    const view = (await duels.getDuelView(code.code, null))!;
    const cards = await db.client.execute({
      sql: `SELECT id, payload FROM cards WHERE id IN (${view.questions.map(() => "?").join(",")})`,
      args: view.questions.map((q) => q.cardId),
    });
    const correct = new Map((cards.rows as any[]).map((r) => [Number(r.id), JSON.parse(r.payload).correctIndex]));
    const perfect = view.questions.map((q) => correct.get(q.cardId));

    const a = await duels.submitDuel(code.code, { name: "", answers: perfect }, { userId: ana, displayName: "Ana", ip: "1.1.1.1" });
    expect(a.ok && a.review.score).toBe(5);
    const again = await duels.submitDuel(code.code, { name: "Ana", answers: perfect }, { userId: ana, displayName: "Ana", ip: "1.1.1.1" });
    expect(again.ok).toBe(false);

    const friend = await duels.submitDuel(code.code, { name: "Cleo", answers: [9, 9, 9, 9, perfect[4]] }, { userId: null, displayName: null, ip: "2.2.2.2" });
    expect(friend.ok).toBe(true);
    if (!friend.ok) return;
    expect(friend.review.score).toBe(1);
    expect(friend.review.items[0].explanation).toMatch(/Because/);

    const back = await duels.getEntryReview(code.code, { token: friend.entryToken });
    expect(back?.score).toBe(1);
    expect(await duels.getEntryReview(code.code, { token: "not-a-real-token-123" })).toBeNull();
    expect((await duels.getEntryReview(code.code, { userId: ana }))?.score).toBe(5);

    const bad = await duels.submitDuel(code.code, { name: "Dee", answers: [0, 1] }, { userId: null, displayName: null, ip: "3.3.3.3" });
    expect(bad.ok).toBe(false);
    const noName = await duels.submitDuel(code.code, { name: "  ", answers: perfect }, { userId: null, displayName: null, ip: "3.3.3.3" });
    expect(noName.ok).toBe(false);

    const scores = (await duels.getDuelView(code.code, ben))!.entries;
    expect(scores.map((e) => [e.name, e.score, e.isCreator])).toEqual([
      ["Ana", 5, true],
      ["Cleo", 1, false],
    ]);
  });

  it("limits how many entries one address can make in an hour", async () => {
    const code = ((await db.client.execute("SELECT code FROM duels LIMIT 1")).rows[0] as any).code;
    let last: Awaited<ReturnType<typeof duels.submitDuel>> | null = null;
    for (let i = 0; i < 31; i++) {
      last = await duels.submitDuel(code, { name: `P${i}`, answers: [0, 0, 0, 0, 0] }, { userId: null, displayName: null, ip: "9.9.9.9" });
    }
    expect(last?.ok).toBe(false);
  });

  it("rejects unknown codes", async () => {
    expect(await duels.getDuelView("nope", null)).toBeNull();
    expect(await duels.getDuelView("../../etc", null)).toBeNull();
  });
});
