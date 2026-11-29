import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ensureDb } from "@/db/bootstrap";
import { getCurrentUser } from "@/lib/auth";
import { getGroupView } from "@/lib/groups";
import { GroupActions, GroupJoin, InviteButton } from "@/components/GroupClient";
import { interestStyle } from "@/lib/ui";
import { Logo } from "@/components/brand/LogoMark";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { code: string } }): Promise<Metadata> {
  await ensureDb();
  const g = await getGroupView(params.code, -1);
  if (!g) return { title: "Neuron" };
  const title = `Join ${g.name} on Neuron`;
  const description = `A study group following ${g.interestName} (${g.levelLabel}) together.`;
  return { title, description, openGraph: { title, description }, robots: { index: false } };
}

/** A study group: the invite for people outside it, the shared progress page for members. */
export default async function GroupPage({ params }: { params: { code: string } }) {
  await ensureDb();
  const user = await getCurrentUser();
  const g = await getGroupView(params.code, user?.id ?? -1);
  if (!g) notFound();

  if (!g.isMember) {
    return (
      <div className="flex min-h-[80dvh] flex-col justify-center" style={interestStyle(g.interestId)}>
        <section className="card !p-7">
          <p className="eyebrow">Study group invite</p>
          <h1 className="mt-2 font-display text-3xl font-bold leading-tight">{g.name}</h1>
          <p className="mt-2 text-neuron-muted">
            {g.interestName} · {g.levelLabel} · {g.memberCount} member{g.memberCount === 1 ? "" : "s"}
          </p>
          {g.syllabus && <p className="mt-2 text-sm text-neuron-muted">Shares the course syllabus “{g.syllabus.name}”.</p>}
          <div className="mt-5 rounded-2xl bg-neuron-surface2 p-4 text-sm leading-relaxed">
            <p className="font-bold">What joining shares</p>
            <p className="mt-1 text-neuron-muted">
              The group sees the name you choose, your progress in {g.interestName} (entries finished, ideas remembered, cards read this week) and your weekly quiz scores. Nothing from other fields, your library or anything you write.
            </p>
          </div>
          {user ? (
            <GroupJoin code={g.code} defaultName={user.displayName ?? ""} />
          ) : (
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href={`/signup?next=${encodeURIComponent(`/g/${g.code}`)}`} className="btn-primary">
                Create a free account to join
              </Link>
              <Link href={`/login?next=${encodeURIComponent(`/g/${g.code}`)}`} className="btn-secondary">
                Sign in
              </Link>
            </div>
          )}
        </section>
        {!user && (
          <div className="mt-6 text-center">
            <Logo size={30} className="justify-center" />
            <p className="mt-1 text-neuron-muted">A swipe feed where every card teaches you something real.</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={interestStyle(g.interestId)}>
      <Link href="/groups" className="text-sm font-bold text-neuron-accent">← Study groups</Link>
      <h1 className="page-title mt-4">{g.name}</h1>
      <p className="mt-1 text-neuron-muted">
        {g.interestName} · {g.levelLabel}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <InviteButton code={g.code} name={g.name} />
        <Link href={`/path#field-${g.interestId}`} className="btn-secondary">
          Your path in {g.interestName}
        </Link>
      </div>

      <section className="card mt-6 !p-5" aria-labelledby="quiz-heading">
        <h2 id="quiz-heading" className="font-display text-lg font-bold">This week&apos;s group quiz</h2>
        {g.quiz ? (
          <>
            <p className="mt-1 text-sm text-neuron-muted">
              The same questions for everyone, from what the group has been reading. {g.quiz.played} played so far.
            </p>
            <Link href={`/d/${g.quiz.code}`} className="btn-primary mt-3">
              {g.quiz.youPlayed ? "See the results" : "Play this week's quiz"}
            </Link>
          </>
        ) : (
          <p className="mt-1 text-sm text-neuron-muted">{g.quizNote}</p>
        )}
      </section>

      {g.syllabus && (
        <section className="card mt-4 !p-5">
          <h2 className="font-display text-lg font-bold">Course syllabus</h2>
          <p className="mt-1 text-sm text-neuron-muted">
            “{g.syllabus.name}”, {g.syllabus.topics} topics. Entries in {g.interestName} tell every member when a topic isn&apos;t on it, or covers newer work than the assigned reading.
          </p>
        </section>
      )}

      <section className="mt-6" aria-labelledby="members-heading">
        <h2 id="members-heading" className="eyebrow mb-3">Members ({g.members.length})</h2>
        <ul className="space-y-2">
          {g.members.map((m) => (
            <li key={m.userId} className={`card !p-4 ${m.isYou ? "!border-[var(--ic)]" : ""}`}>
              <div className="flex items-baseline justify-between gap-2">
                <p className="min-w-0 truncate font-bold">
                  {m.name}
                  {m.isYou && <span className="ml-1.5 text-xs font-bold text-neuron-muted">you</span>}
                  {m.isOwner && <span className="ml-1.5 text-xs font-bold text-neuron-muted">runs the group</span>}
                </p>
                <p className="shrink-0 text-xs font-bold text-neuron-muted">Part {m.part}</p>
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-neuron-surface2 p-2">
                  <dt className="text-[11px] font-bold text-neuron-muted">entries finished</dt>
                  <dd className="font-display text-xl font-bold">{m.entriesDone}</dd>
                </div>
                <div className="rounded-xl bg-neuron-surface2 p-2">
                  <dt className="text-[11px] font-bold text-neuron-muted">ideas remembered</dt>
                  <dd className="font-display text-xl font-bold">{m.ideasSolid}</dd>
                </div>
                <div className="rounded-xl bg-neuron-surface2 p-2">
                  <dt className="text-[11px] font-bold text-neuron-muted">cards this week</dt>
                  <dd className="font-display text-xl font-bold">{m.cardsThisWeek}</dd>
                </div>
              </dl>
              {g.isOwner && !m.isYou && <GroupActions code={g.code} removeUserId={m.userId} removeName={m.name} />}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-8">
        <GroupActions code={g.code} leave isOwner={g.isOwner} />
      </div>
    </div>
  );
}
