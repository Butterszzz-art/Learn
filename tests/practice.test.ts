// "Put it in order" and "Match it up" cards: validation, the matching
// pairs built from concepts, the fixed shuffle, and where the feed puts them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validSequence, matchPairs, maskTerm } from "@/lib/practice";
import { seededOrder, slipVerdict } from "@/lib/interactive";
import { assemblePage, DEFAULT_ASSEMBLE } from "@/lib/rank";
import type { Candidate } from "@/lib/rank";

const dbFile = path.join(os.tmpdir(), `neuron-practice-${process.pid}-${Date.now()}.db`);
process.env.NEURON_LOCAL_DB = "1";
process.env.NEURON_DB_FILE = dbFile;

const seq = (over: Record<string, unknown> = {}) => ({
  applicable: true,
  prompt: "Put the steps of a nerve signal in order.",
  steps: ["Stimulus reaches the threshold", "Sodium channels open", "The spike travels down the axon", "Transmitter is released at the synapse"],
  explanation: "Each step triggers the next.",
  conceptIndex: 0,
  ...over,
});

describe("validSequence", () => {
  it("keeps a clean sequence, trimmed", () => {
    const v = validSequence(seq({ steps: ["  Stimulus   arrives ", "Channels open", "Spike travels"] }) as any);
    expect(v?.steps).toEqual(["Stimulus arrives", "Channels open", "Spike travels"]);
    expect(v?.explanation).toBe("Each step triggers the next.");
  });

  it("drops steps that give away their position", () => {
    for (const giveaway of ["First, the stimulus arrives", "Finally the transmitter is released", "2. Channels open", "Step 3 the spike", "Then channels open"]) {
      const steps = ["Stimulus arrives", "Channels open", giveaway];
      expect(validSequence(seq({ steps }) as any)).toBeNull();
    }
    // Words that merely start the same way are fine.
    expect(validSequence(seq({ steps: ["Lasting changes begin", "Channels open", "Spike travels"] }) as any)).not.toBeNull();
  });

  it("drops too few, too many, duplicate or inapplicable sequences", () => {
    expect(validSequence(seq({ steps: ["A thing", "Another thing"] }) as any)).toBeNull();
    expect(validSequence(seq({ steps: Array.from({ length: 7 }, (_, i) => `Distinct step ${"abcdefg"[i]}`) }) as any)).toBeNull();
    expect(validSequence(seq({ steps: ["Channels open", "channels open", "Spike travels"] }) as any)).toBeNull();
    expect(validSequence(seq({ applicable: false }) as any)).toBeNull();
    expect(validSequence(undefined)).toBeNull();
  });
});

describe("matchPairs", () => {
  it("builds 3-4 pairs and hides each term inside its own definition", () => {
    const m = matchPairs([
      { name: "Action potential", definition: "An action potential is a brief electrical spike." },
      { name: "Synapse", definition: "The gap where synapses pass signals between neurons." },
      { name: "Myelin", definition: "Fatty insulation around axons." },
      { name: "Glia", definition: "Support cells." },
      { name: "Dendrite", definition: "Input branches." },
    ]);
    expect(m?.pairs.length).toBe(4);
    expect(m?.pairs[0].definition).toBe("An ___ is a brief electrical spike.");
    expect(m?.pairs[1].definition).toBe("The gap where ___ pass signals between neurons.");
  });

  it("needs at least three distinct ideas", () => {
    expect(matchPairs([{ name: "A", definition: "x" }, { name: "B", definition: "y" }])).toBeNull();
    expect(matchPairs([{ name: "A", definition: "x" }, { name: "a", definition: "y" }, { name: "B", definition: "z" }])).toBeNull();
  });

  it("escapes terms with special characters", () => {
    expect(maskTerm("C++ (the language) is fast.", "C++ (the language)")).toBe("___ is fast.");
    expect(maskTerm("Uses NMDA receptors.", "NMDA receptor")).toBe("Uses ___.");
    expect(maskTerm("Glial cells, not gliomas.", "Glia")).toBe("Glial cells, not gliomas.");
  });
});

describe("seededOrder", () => {
  it("is a stable permutation and never already solved", () => {
    for (let seed = 1; seed < 200; seed++) {
      for (const n of [2, 3, 4, 6]) {
        const o = seededOrder(n, seed);
        expect([...o].sort()).toEqual(Array.from({ length: n }, (_, i) => i));
        expect(o.every((v, i) => v === i)).toBe(false);
        expect(seededOrder(n, seed)).toEqual(o);
      }
    }
    expect(seededOrder(1, 5)).toEqual([0]);
  });

  it("puts a round into words", () => {
    expect(slipVerdict(0, false)).toEqual({ label: "Perfect", clean: true });
    expect(slipVerdict(1, false).label).toBe("Done, with one slip");
    expect(slipVerdict(3, false).label).toBe("Done, with 3 slips");
    expect(slipVerdict(0, true).clean).toBe(false);
  });
});

describe("feed placement", () => {
  let id = 1;
  const card = (over: Partial<Candidate>): Candidate => ({
    id: id++, type: "bite", interestId: 1, level: "some_background", conceptId: null, deepDiveId: null, seq: 0, diveSeq: 1,
    createdAt: "2026-11-01T00:00:00Z", ...over,
  });

  it("treats order and match cards like quizzes: after the entry is met, never back to back", () => {
    const cards = [
      card({ id: 1, deepDiveId: 9, seq: 6, type: "order" }),
      card({ id: 2, deepDiveId: 9, seq: 40, type: "match" }),
    ];
    const opts = { ...DEFAULT_ASSEMBLE, count: 3, introducedDives: new Set<number>() };
    expect(assemblePage(cards.map((c) => ({ card: c, score: 5 })), [], opts)).toEqual([]);

    const withBite = [...cards, card({ id: 3, deepDiveId: 9, seq: 0 }), card({ id: 4, deepDiveId: null, interestId: 2, type: "paper" })];
    const page = assemblePage(withBite.map((c) => ({ card: c, score: 5 })), [], { ...opts, count: 4, maxSameInterestRun: 9 });
    const types = page.map((p) => p.card.type);
    expect(types[0]).toBe("bite");
    for (let i = 1; i < types.length; i++) {
      expect(["order", "match"].includes(types[i]) && ["order", "match"].includes(types[i - 1])).toBe(false);
    }
  });
});

describe("database: match cards", () => {
  let db: typeof import("@/db");
  let expand: typeof import("@/lib/engine/expand");

  beforeAll(async () => {
    db = await import("@/db");
    const { ensureDb } = await import("@/db/bootstrap");
    await ensureDb();
    expand = await import("@/lib/engine/expand");
  });

  afterAll(() => {
    db?.client.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      try {
        fs.rmSync(dbFile + suffix, { force: true });
      } catch {}
    }
  });

  it("builds one from an entry's own and reused concepts, once", async () => {
    const n = Number(((await db.client.execute("SELECT id FROM interests WHERE slug = 'neuroscience'")).rows[0] as any).id);
    const older = Number(
      ((
        await db.client.execute({
          sql: "INSERT INTO concepts (interest_id, slug, name, definition) VALUES (?, 'neuron', 'Neuron', 'A cell that carries signals.') RETURNING id",
          args: [n],
        })
      ).rows[0] as any).id
    );
    const d = Number(
      ((
        await db.client.execute({
          sql: "INSERT INTO deep_dives (interest_id, topic, content, level, origin, expanded_at) VALUES (?, 'Signals', 'Body', 'new_to_this', 'syllabus', current_timestamp) RETURNING id",
          args: [n],
        })
      ).rows[0] as any).id
    );
    for (const [slug, name] of [["synapse", "Synapse"], ["myelin", "Myelin"]]) {
      await db.client.execute({ sql: "INSERT INTO concepts (interest_id, slug, name, definition, deep_dive_id) VALUES (?, ?, ?, 'Some definition.', ?)", args: [n, slug, name, d] });
    }
    // The entry teaches the older concept too, through one of its bites.
    await db.client.execute({
      sql: "INSERT INTO cards (type, interest_id, level, deep_dive_id, concept_id, title, body, dedupe_key) VALUES ('bite', ?, 'new_to_this', ?, ?, 't', 'b', 'p:bite')",
      args: [n, d, older],
    });

    expect(await expand.addMatchCard(d)).toBe(true);
    expect(await expand.addMatchCard(d)).toBe(true);
    const rows = (await db.client.execute({ sql: "SELECT payload, seq FROM cards WHERE deep_dive_id = ? AND type = 'match'", args: [d] })).rows as any[];
    expect(rows.length).toBe(1);
    expect(JSON.parse(rows[0].payload).pairs.map((p: any) => p.term).sort()).toEqual(["Myelin", "Neuron", "Synapse"]);
  });
});
