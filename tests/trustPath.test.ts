// The trust panel ("How we know this") and the progress path through a
// series: pure helpers first, then the database side end to end.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkVerdict, parseQualityNotes, trustChip } from "@/lib/trust";
import { buildEntries, buildPath, newlyCompleteParts, partOf, partsOf, positionOn, PART_SIZE } from "@/lib/path";
import type { EntryRow } from "@/lib/path";

const dbFile = path.join(os.tmpdir(), `neuron-trustpath-${process.pid}-${Date.now()}.db`);
process.env.NEURON_LOCAL_DB = "1";
process.env.NEURON_DB_FILE = dbFile;

const row = (id: number, over: Partial<EntryRow> = {}): EntryRow => ({ id, topic: `Entry ${id}`, bites: 3, bitesDone: 0, touched: 0, concepts: 2, ...over });

describe("trustChip", () => {
  it("labels research items by evidence type", () => {
    expect(trustChip({ kind: "paper", badge: "peer-reviewed" })).toEqual({ label: "Peer-reviewed", tone: "strong" });
    expect(trustChip({ kind: "paper", badge: "preprint" })?.tone).toBe("caution");
  });

  it("labels entry cards by sources and the source check", () => {
    expect(trustChip({ kind: "bite", sourceCount: 6, qualityScore: 5 })).toEqual({ label: "6 sources · checked", tone: "strong" });
    expect(trustChip({ kind: "quiz", sourceCount: 1, qualityScore: 3 })).toEqual({ label: "1 source", tone: "neutral" });
    expect(trustChip({ kind: "bite", sourceCount: 0, qualityScore: 3 })?.tone).toBe("caution");
    expect(trustChip({ kind: "bite", sourceCount: 2, qualityScore: null })?.label).toBe("2 sources");
  });

  it("says nothing it can't back up", () => {
    expect(trustChip({ kind: "bite" })).toBeNull(); // entry not loaded
    expect(trustChip({ kind: "game" })).toBeNull();
    expect(trustChip({ kind: "fact" })?.label).toBe("Curated fact");
  });
});

describe("parseQualityNotes", () => {
  it("splits the summary, the unconfirmed claims and dead links", () => {
    const p = parseQualityNotes("Mostly well supported. Unsupported: The 40% figure | A 2019 study (1 of 4 links dead)");
    expect(p.summary).toBe("Mostly well supported.");
    expect(p.unconfirmed).toEqual(["The 40% figure", "A 2019 study"]);
    expect(p.deadLinks).toBe("1 of 4 links dead");
    expect(p.unsourced).toBe(false);
  });

  it("reads the unsourced and unavailable shapes", () => {
    const u = parseQualityNotes("Written without web search. Looks fine. Doubtful: A named trial");
    expect(u).toEqual({ summary: "Looks fine.", unconfirmed: ["A named trial"], deadLinks: null, unsourced: true });
    const n = parseQualityNotes("Automated review unavailable. 0 of 3 links dead.");
    expect(n.summary).toBe("Automated review unavailable.");
    expect(n.deadLinks).toBe("0 of 3 links dead");
    expect(parseQualityNotes(null).summary).toBeNull();
  });

  it("puts the score into words", () => {
    expect(checkVerdict(5)).toMatch(/Every checkable claim/);
    expect(checkVerdict(null)).toBe("Not checked yet");
  });
});

describe("path", () => {
  it("numbers entries into parts", () => {
    expect(partOf(1)).toEqual({ part: 1, index: 1 });
    expect(partOf(10)).toEqual({ part: 1, index: 10 });
    expect(partOf(11)).toEqual({ part: 2, index: 1 });
  });

  it("marks finished entries, the next one, and skips entries with no cards yet", () => {
    const entries = buildEntries([row(1, { bitesDone: 3 }), row(2, { bitesDone: 1, touched: 1 }), row(3, { touched: 2 }), row(4, { bites: 0 }), row(5)]);
    expect(entries.map((e) => [e.id, e.position, e.status])).toEqual([
      [1, 1, "done"],
      [2, 2, "next"],
      [3, 3, "started"],
      [5, 4, "upcoming"],
    ]);
  });

  it("completes a part only when all its entries exist and are finished", () => {
    const nine = Array.from({ length: 9 }, (_, i) => row(i + 1, { bitesDone: 3 }));
    expect(partsOf(buildEntries(nine))[0].complete).toBe(false);
    const ten = [...nine, row(10, { bitesDone: 3 })];
    const parts = partsOf(buildEntries(ten));
    expect(parts[0]).toEqual({ part: 1, written: 10, done: 10, complete: true });
    expect(parts[1]).toEqual({ part: 2, written: 0, done: 0, complete: false });
    const p = buildPath({ interestId: 1, interestName: "X", level: "new_to_this" }, ten);
    expect(p.currentPart).toBe(2);
    expect(newlyCompleteParts(p, new Set())).toEqual([1]);
    expect(newlyCompleteParts(p, new Set([1]))).toEqual([]);
  });

  it("places an entry on its part's slots", () => {
    const rows = Array.from({ length: 13 }, (_, i) => row(i + 1, { bitesDone: i < 11 ? 3 : 0 }));
    const p = buildPath({ interestId: 1, interestName: "X", level: "new_to_this" }, rows);
    const pos = positionOn(p, 12)!;
    expect(pos.part).toBe(2);
    expect(pos.index).toBe(2);
    expect(pos.slots.slice(0, 4)).toEqual(["done", "here", "open", "open"]);
    expect(pos.doneInPart).toBe(1);
    expect(pos.slots.length).toBe(PART_SIZE);
    expect(positionOn(p, 999)).toBeNull();
  });
});

describe("database: trust panel, path and the completion card", () => {
  let db: typeof import("@/db");
  let feed: typeof import("@/lib/feed");
  let provenance: typeof import("@/lib/provenance");
  let progress: typeof import("@/lib/progress");
  let userId: number;
  let neuroId: number;
  const diveIds: number[] = [];
  const biteIds: number[] = [];
  let paperId: number;

  beforeAll(async () => {
    db = await import("@/db");
    const { ensureDb } = await import("@/db/bootstrap");
    await ensureDb();
    feed = await import("@/lib/feed");
    provenance = await import("@/lib/provenance");
    progress = await import("@/lib/progress");
    const res = await db.client.execute("SELECT id FROM interests WHERE slug = 'neuroscience'");
    neuroId = Number((res.rows[0] as any).id);
    const u = await db.client.execute(
      "INSERT INTO users (email, password_hash, onboarded_at, last_active_at) VALUES ('path@example.test', 'x', current_timestamp, current_timestamp) RETURNING id"
    );
    userId = Number((u.rows[0] as any).id);
    await db.client.execute({ sql: "INSERT INTO user_interest_prefs (user_id, interest_id, level, enabled) VALUES (?, ?, 'new_to_this', 1)", args: [userId, neuroId] });

    // A full part of ten entries with one bite each, plus one entry of the next part.
    for (let i = 1; i <= PART_SIZE + 1; i++) {
      const d = await db.client.execute({
        sql: `INSERT INTO deep_dives (interest_id, topic, content, sources, level, seq, origin, status, quality_score, quality_notes)
              VALUES (?, ?, 'Body', ?, 'new_to_this', ?, 'syllabus', 'published', 4, ?) RETURNING id`,
        args: [
          neuroId,
          `Topic ${i}`,
          JSON.stringify([{ title: "A review", url: "https://www.example.org/review" }, { title: "A study", url: "https://journal.example.com/s" }]),
          i,
          "Well supported. Unsupported: The exact date (1 of 2 links dead)",
        ],
      });
      const diveId = Number((d.rows[0] as any).id);
      diveIds.push(diveId);
      const c = await db.client.execute({
        sql: "INSERT INTO cards (type, interest_id, level, deep_dive_id, seq, title, body, dedupe_key) VALUES ('bite', ?, 'new_to_this', ?, 0, ?, 'Text', ?) RETURNING id",
        args: [neuroId, diveId, `Bite ${i}`, `test:bite:${i}`],
      });
      biteIds.push(Number((c.rows[0] as any).id));
    }
    const item = await db.client.execute({
      sql: `INSERT INTO items (title, summary, source_name, source_type, url, dedupe_key, interest_id, citation_metadata)
            VALUES ('A preprint', 'Summary.', 'bioRxiv', 'preprint', 'https://biorxiv.org/x', 'test:item', ?, ?) RETURNING id`,
      args: [neuroId, JSON.stringify({ authors: ["A. Author", "B. Author"], doi: "10.1101/x" })],
    });
    const p = await db.client.execute({
      sql: "INSERT INTO cards (type, interest_id, item_id, title, body, payload, dedupe_key) VALUES ('paper', ?, ?, 'A preprint', 'Summary.', ?, 'test:paper') RETURNING id",
      args: [neuroId, Number((item.rows[0] as any).id), JSON.stringify({ url: "https://biorxiv.org/x", sourceName: "bioRxiv", badge: "preprint" })],
    });
    paperId = Number((p.rows[0] as any).id);
  });

  afterAll(() => {
    db?.client.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.rmSync(dbFile + suffix, { force: true });
      } catch {}
    }
  });

  it("explains an entry card: sources, check score and the claims it couldn't confirm", async () => {
    const p = (await provenance.getCardProvenance(biteIds[0]))!;
    expect(p.basis).toBe("sourced");
    expect(p.sources.map((s) => s.host)).toEqual(["example.org", "journal.example.com"]);
    expect(p.check?.score).toBe(4);
    expect(p.check?.unconfirmed).toEqual(["The exact date"]);
    expect(p.check?.deadLinks).toBe("1 of 2 links dead");
    expect(p.openReports).toBe(0);

    await db.client.execute({ sql: "INSERT INTO reports (user_id, deep_dive_id, reason) VALUES (?, ?, 'wrong')", args: [userId, diveIds[0]] });
    expect((await provenance.getCardProvenance(biteIds[0]))!.openReports).toBe(1);
  });

  it("explains a research card by its evidence type", async () => {
    const p = (await provenance.getCardProvenance(paperId))!;
    expect(p.basis).toBe("single-source");
    expect(p.primary?.badge).toBe("preprint");
    expect(p.primary?.authors).toBe("A. Author, B. Author");
    expect(p.primary?.doi).toBe("10.1101/x");
    expect(p.caveats.join(" ")).toMatch(/numbers not in the source/);
    expect(await provenance.getCardProvenance(999999)).toBeNull();
  });

  it("puts the trust chip and path position on feed cards", async () => {
    const user = { id: userId, email: "", displayName: null, plan: "free" as const, role: "user" as const, prefs: {}, onboarded: true, createdAt: "" };
    const page = await feed.getFeedPage(user as any, { count: 20 });
    const bite = page.cards.find((c) => c.cardId === biteIds[0])!;
    expect(bite.trust).toEqual({ label: "2 sources · checked", tone: "strong" });
    expect(bite.path).toMatchObject({ part: 1, index: 1, doneInPart: 0 });
    expect(page.cards.find((c) => c.cardId === paperId)?.trust?.label).toBe("Preprint");
    expect(page.cards.some((c) => c.kind === "milestone")).toBe(false);
  });

  it("shows the completion card once, when every entry of a part is read", async () => {
    const now = new Date().toISOString();
    for (const id of biteIds.slice(0, PART_SIZE)) {
      await db.client.execute({
        sql: "INSERT OR REPLACE INTO user_cards (user_id, card_id, interest_id, card_type, seen_at, completed) VALUES (?, ?, ?, 'bite', ?, 1)",
        args: [userId, id, neuroId, now],
      });
    }
    const user = { id: userId, email: "", displayName: null, plan: "free" as const, role: "user" as const, prefs: {}, onboarded: true, createdAt: "" };
    const page = await feed.getFeedPage(user as any, { count: 10 });
    expect(page.cards[0].kind).toBe("milestone");
    expect(page.cards[0].title).toMatch(/^Part 1 of /);
    expect(page.cards[0].payload.nextTopic).toBe(`Topic ${PART_SIZE + 1}`);

    const again = await feed.getFeedPage(user as any, { count: 10 });
    expect(again.cards.some((c) => c.kind === "milestone")).toBe(false);

    const [path] = await progress.getSeriesPaths(userId, [{ id: neuroId, name: "Neuroscience", level: "new_to_this" }]);
    expect(path.doneCount).toBe(PART_SIZE);
    expect(path.currentPart).toBe(2);
    expect(path.next?.topic).toBe(`Topic ${PART_SIZE + 1}`);
    expect((await progress.milestoneDates(userId)).size).toBe(1);
  });
});
