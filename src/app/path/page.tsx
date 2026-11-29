import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getEnabledInterests } from "@/lib/interests";
import { getSeriesPaths, milestoneDates } from "@/lib/progress";
import { PART_SIZE } from "@/lib/path";
import type { PathEntry, SeriesPath } from "@/lib/path";
import { LEVEL_LABELS } from "@/db/schema";
import { formatDate, interestStyle } from "@/lib/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your path" };

const STATUS_TEXT: Record<PathEntry["status"], string> = {
  done: "Finished",
  next: "Up next",
  started: "Started",
  upcoming: "Coming up",
};

function Slot({ entry }: { entry: PathEntry }) {
  const dot =
    entry.status === "done"
      ? "bg-[var(--ic)] text-neuron-onaccent"
      : entry.status === "next"
        ? "border-2 border-[var(--ic)] text-neuron-text"
        : "border border-neuron-border text-neuron-muted";
  return (
    <li>
      <Link href={`/deep-dive/${entry.id}`} className="flex min-h-[48px] items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-neuron-surface2">
        <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${dot}`}>
          {entry.status === "done" ? "✓" : ((entry.position - 1) % PART_SIZE) + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] ${entry.status === "next" ? "font-extrabold" : "font-semibold"}`}>{entry.topic}</span>
          <span className="block text-xs text-neuron-muted">
            {STATUS_TEXT[entry.status]}
            {entry.concepts > 0 ? ` · ${entry.concepts} idea${entry.concepts === 1 ? "" : "s"}` : ""}
          </span>
        </span>
      </Link>
    </li>
  );
}

function FieldPath({ path, dates }: { path: SeriesPath; dates: Map<string, string> }) {
  const part = path.parts.find((p) => p.part === path.currentPart)!;
  const slice = path.entries.slice((path.currentPart - 1) * PART_SIZE, path.currentPart * PART_SIZE);
  const finished = path.parts.filter((p) => p.complete);
  const notWritten = PART_SIZE - slice.length;
  return (
    <section id={`field-${path.interestId}`} className="card scroll-mt-6 !p-5" style={interestStyle(path.interestId)} aria-labelledby={`field-${path.interestId}-name`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`field-${path.interestId}-name`} className="font-display text-xl font-bold">
          {path.interestName}
        </h2>
        <p className="text-xs font-bold text-neuron-muted">{LEVEL_LABELS[path.level]}</p>
      </div>

      {path.entries.length === 0 ? (
        <p className="mt-3 text-sm text-neuron-muted">The first entries at this level are being written. They usually land within a few minutes of someone needing them.</p>
      ) : (
        <>
          <p className="mt-3 text-sm font-semibold">
            Part {part.part}: {part.done} of {PART_SIZE} finished
          </p>
          <div className="mt-2 flex gap-1" aria-hidden>
            {Array.from({ length: PART_SIZE }, (_, i) => {
              const e = slice[i];
              const cls = !e ? "bg-neuron-surface2 opacity-50" : e.status === "done" ? "bg-[var(--ic)]" : e.status === "next" ? "bg-[var(--ic)] opacity-40" : "bg-neuron-surface2";
              return <span key={i} className={`h-2 flex-1 rounded-full ${cls}`} />;
            })}
          </div>

          <ol className="mt-4 space-y-1" aria-label={`Part ${part.part} entries`}>
            {slice.map((e) => (
              <Slot key={e.id} entry={e} />
            ))}
          </ol>
          {notWritten > 0 && (
            <p className="mt-2 px-2 text-xs text-neuron-muted">
              {notWritten} more {notWritten === 1 ? "entry is" : "entries are"} written as you get close to them, each building on the last.
            </p>
          )}

          {finished.length > 0 && (
            <details className="mt-4 border-t border-neuron-border pt-3">
              <summary className="cursor-pointer text-sm font-bold">
                {finished.length} part{finished.length === 1 ? "" : "s"} finished
              </summary>
              <ul className="mt-2 space-y-1 text-sm">
                {finished.map((p) => {
                  const when = dates.get(`${path.interestId}:${path.level}:${p.part}`);
                  const first = path.entries[(p.part - 1) * PART_SIZE];
                  return (
                    <li key={p.part} className="flex justify-between gap-2 text-neuron-muted">
                      <span>
                        Part {p.part}
                        {first ? `, from “${first.topic}”` : ""}
                      </span>
                      {when && <span className="shrink-0">{formatDate(when)}</span>}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

export default async function PathPage() {
  const user = await requireUser();
  const interests = await getEnabledInterests(user.id);
  const [paths, dates] = await Promise.all([getSeriesPaths(user.id, interests), milestoneDates(user.id)]);
  return (
    <div>
      <h1 className="page-title">Your path</h1>
      <p className="mt-1 text-neuron-muted">
        Each field is a series that builds on itself, in parts of {PART_SIZE} entries. An entry counts as finished once you&apos;ve read every bite in it.
      </p>
      {paths.length === 0 ? (
        <div className="card mt-6 text-center">
          <p className="font-bold">No fields yet</p>
          <Link href="/settings" className="btn-secondary mt-3">
            Pick some interests
          </Link>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {paths.map((p) => (
            <FieldPath key={p.interestId} path={p} dates={dates} />
          ))}
        </div>
      )}
    </div>
  );
}
