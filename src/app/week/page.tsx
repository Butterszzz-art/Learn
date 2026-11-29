import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getWeeklyRecap, recapShareText } from "@/lib/weekly";
import { ShareTextButton } from "@/components/ShareTextButton";
import { StartDuelButton } from "@/components/StartDuelButton";
import { Icon } from "@/components/Icon";
import { getLatestMonthlyForUser, periodLabel } from "@/lib/monthly";
import type { MonthlyEntry } from "@/lib/monthly";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your week" };

function Big({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="card !p-4 text-center">
      <p className="font-display text-4xl font-bold">{value}</p>
      <p className="mt-0.5 text-xs font-bold text-neuron-muted">{label}</p>
    </div>
  );
}

/** This month's long reads, one per followed field that had enough news. */
function MonthlySection({ entries }: { entries: MonthlyEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <section id="monthly" className="mt-6 scroll-mt-6" aria-labelledby="monthly-heading">
      <h2 id="monthly-heading" className="eyebrow mb-1 flex items-center gap-1.5">
        <Icon name="issue" className="h-4 w-4" />
        Monthly Deep Dive · {periodLabel(entries[0].period)}
      </h2>
      <p className="mb-3 text-sm text-neuron-muted">A long read on the month in each field you follow: the big story, the trends, and questions to think over.</p>
      <ul className="space-y-2">
        {entries.map((m) => (
          <li key={m.id}>
            <Link href={`/deep-dive/${m.id}`} className="card block !p-4 hover:border-neuron-accent/60">
              <p className="text-xs font-bold text-neuron-muted">{m.interestName}</p>
              <p className="mt-0.5 font-display text-lg font-bold leading-snug">{m.topic}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The last seven days, as a recap worth looking at (and sharing). */
export default async function WeekPage() {
  const user = await requireUser();
  const [r, monthly] = await Promise.all([getWeeklyRecap(user.id), getLatestMonthlyForUser(user.id).catch(() => [])]);
  const accuracy = r.quizAnswered > 0 ? Math.round((r.quizCorrect / r.quizAnswered) * 100) : null;

  if (r.cards === 0) {
    return (
      <div>
        <h1 className="page-title">Your week</h1>
        <p className="mt-4 text-neuron-muted">Nothing read in the last seven days yet. Today&apos;s set is a good place to start.</p>
        <Link href="/" className="btn-primary mt-4">Open the feed</Link>
        <MonthlySection entries={monthly} />
      </div>
    );
  }

  return (
    <div>
      <h1 className="page-title">Your week</h1>
      <p className="mt-1 text-sm text-neuron-muted">The last seven days.</p>

      <section className="mt-6 rounded-3xl bg-gradient-to-br from-neuron-accent to-neuron-accent2 p-6 text-neuron-onaccent">
        <p className="text-sm font-extrabold uppercase tracking-wider opacity-90">New ideas met</p>
        <p className="mt-1 font-display text-6xl font-bold">{r.newIdeaCount}</p>
        {r.newIdeas.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {r.newIdeas.map((n) => (
              <li key={n} className="rounded-full bg-white/20 px-3 py-1 text-sm font-bold">
                {n}
              </li>
            ))}
            {r.newIdeaCount > r.newIdeas.length && <li className="px-1 py-1 text-sm font-bold opacity-90">+{r.newIdeaCount - r.newIdeas.length} more</li>}
          </ul>
        )}
      </section>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Big value={r.cards} label="cards read" />
        <Big value={`${r.readingMinutes} min`} label="spent reading" />
        <Big value={accuracy === null ? "–" : `${accuracy}%`} label={`on ${r.quizAnswered} quick check${r.quizAnswered === 1 ? "" : "s"}`} />
        <Big value={`${r.activeDays}/7`} label="days you showed up" />
      </div>

      {(r.topField || r.rabbitHole || r.guesses > 0) && (
        <ul className="mt-4 space-y-2">
          {r.topField && (
            <li className="card !p-4">
              <p className="eyebrow">Most-read field</p>
              <p className="mt-1 font-bold">
                {r.topField.name} <span className="font-normal text-neuron-muted">· {r.topField.cards} cards</span>
              </p>
            </li>
          )}
          {r.rabbitHole && (
            <li className="card !p-4">
              <p className="eyebrow">Deepest rabbit hole</p>
              <Link href={`/deep-dive/${r.rabbitHole.id}`} className="mt-1 block font-bold text-neuron-accent">
                {r.rabbitHole.topic}
              </Link>
              <p className="text-sm text-neuron-muted">{r.rabbitHole.minutes} minutes in</p>
            </li>
          )}
          {r.guesses > 0 && (
            <li className="card !p-4">
              <p className="eyebrow">Guesses and sides taken</p>
              <p className="mt-1 font-bold">{r.guesses}</p>
            </li>
          )}
        </ul>
      )}

      {r.quizAnswered > 0 && (
        <section className="card mt-4 !p-5" aria-labelledby="duel-heading">
          <h2 id="duel-heading" className="font-display text-lg font-bold">Duel a friend</h2>
          <p className="mb-3 mt-1 text-sm text-neuron-muted">
            Five quick questions from what you read this week. You play first, then send the link. Friends don&apos;t need an account, and everyone sees the answers explained at the end.
          </p>
          <StartDuelButton />
        </section>
      )}

      <MonthlySection entries={monthly} />

      <div className="mt-6 flex flex-wrap gap-2">
        <ShareTextButton title="My week on Neuron" text={recapShareText(r)} />
        <Link href="/map" className="btn-secondary">
          See your knowledge map
        </Link>
      </div>
    </div>
  );
}
