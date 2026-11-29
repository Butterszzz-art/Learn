// The progress path through a series. Client-safe types and pure helpers;
// the database side is in progress.ts.
//
// A series ((field, level) pair) keeps growing, so there is no fixed end.
// It is shown in parts of PART_SIZE entries instead: each part has a real
// finish, and finishing one is the completion moment. An entry counts as
// done once every bite card in it has been read through (the same
// "completed" signal the feed already records).
import type { Level } from "@/db/schema";

export const PART_SIZE = 10;

/** One published entry of a series, with this reader's activity on it. */
export interface EntryRow {
  id: number;
  topic: string;
  bites: number; // published bite cards in the entry
  bitesDone: number; // of those, how many this reader completed
  touched: number; // cards of the entry this reader has been shown
  concepts: number;
}

export type EntryStatus = "done" | "started" | "next" | "upcoming";

export interface PathEntry {
  id: number;
  topic: string;
  position: number; // 1-based, in reading order
  status: EntryStatus;
  concepts: number;
}

export interface PartSummary {
  part: number; // 1-based
  written: number; // entries that exist in this part so far
  done: number;
  complete: boolean; // all PART_SIZE entries written and done
}

export interface SeriesPath {
  interestId: number;
  interestName: string;
  level: Level;
  entries: PathEntry[];
  doneCount: number;
  parts: PartSummary[];
  currentPart: number; // the first part that isn't complete
  next: PathEntry | null; // the entry to read next
}

/** Where one entry sits on its path, for the footer of its cards. */
export interface PathPosition {
  interestId: number;
  level: Level;
  part: number;
  index: number; // 1-based within the part
  size: number;
  /** Per slot in the part: done, this entry, or neither. */
  slots: ("done" | "here" | "open")[];
  doneInPart: number;
}

export function partOf(position: number, size = PART_SIZE): { part: number; index: number } {
  const p = Math.max(1, Math.floor(position));
  return { part: Math.ceil(p / size), index: ((p - 1) % size) + 1 };
}

export function isDone(r: Pick<EntryRow, "bites" | "bitesDone">): boolean {
  return r.bites > 0 && r.bitesDone >= r.bites;
}

/** Pure: rows in reading order → numbered entries with a status each. Entries with no cards yet are left out. */
export function buildEntries(rows: EntryRow[]): PathEntry[] {
  const ready = rows.filter((r) => r.bites > 0);
  let nextGiven = false;
  return ready.map((r, i) => {
    let status: EntryStatus;
    if (isDone(r)) status = "done";
    else if (!nextGiven) {
      status = "next";
      nextGiven = true;
    } else status = r.touched > 0 ? "started" : "upcoming";
    return { id: r.id, topic: r.topic, position: i + 1, status, concepts: r.concepts };
  });
}

/** Pure: the parts a series has so far. Always includes the part being worked on. */
export function partsOf(entries: PathEntry[], size = PART_SIZE): PartSummary[] {
  const count = Math.max(1, Math.ceil(entries.length / size));
  const parts: PartSummary[] = [];
  for (let part = 1; part <= count; part++) {
    const slice = entries.slice((part - 1) * size, part * size);
    const done = slice.filter((e) => e.status === "done").length;
    parts.push({ part, written: slice.length, done, complete: slice.length === size && done === size });
  }
  // Every part written is finished: the next one starts as soon as its first entry exists.
  if (parts.length > 0 && parts[parts.length - 1].complete) parts.push({ part: count + 1, written: 0, done: 0, complete: false });
  return parts;
}

export function buildPath(meta: { interestId: number; interestName: string; level: Level }, rows: EntryRow[]): SeriesPath {
  const entries = buildEntries(rows);
  const parts = partsOf(entries);
  const current = parts.find((p) => !p.complete) ?? parts[parts.length - 1];
  return {
    ...meta,
    entries,
    doneCount: entries.filter((e) => e.status === "done").length,
    parts,
    currentPart: current.part,
    next: entries.find((e) => e.status === "next") ?? null,
  };
}

/** Pure: the footer position for one entry on a path, or null if it isn't on it. */
export function positionOn(path: SeriesPath, deepDiveId: number, size = PART_SIZE): PathPosition | null {
  const entry = path.entries.find((e) => e.id === deepDiveId);
  if (!entry) return null;
  const { part, index } = partOf(entry.position, size);
  const slice = path.entries.slice((part - 1) * size, part * size);
  const slots: PathPosition["slots"] = Array.from({ length: size }, (_, i) => {
    const e = slice[i];
    if (e && e.id === deepDiveId) return "here";
    return e?.status === "done" ? "done" : "open";
  });
  return {
    interestId: path.interestId,
    level: path.level,
    part,
    index,
    size,
    slots,
    doneInPart: slice.filter((e) => e.status === "done").length,
  };
}

/** Pure: parts that are complete and haven't been marked yet. */
export function newlyCompleteParts(path: SeriesPath, alreadyMarked: Set<number>): number[] {
  return path.parts.filter((p) => p.complete && !alreadyMarked.has(p.part)).map((p) => p.part);
}
