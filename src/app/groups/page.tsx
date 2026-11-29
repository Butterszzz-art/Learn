import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getEnabledInterests } from "@/lib/interests";
import { listMyGroups } from "@/lib/groups";
import { GroupCreateForm } from "@/components/GroupCreateForm";
import { LEVELS, LEVEL_LABELS } from "@/db/schema";

export const dynamic = "force-dynamic";
export const metadata = { title: "Study groups" };

export default async function GroupsPage() {
  const user = await requireUser();
  const [groups, interests] = await Promise.all([listMyGroups(user.id), getEnabledInterests(user.id)]);
  return (
    <div>
      <Link href="/me" className="text-sm font-bold text-neuron-accent">← Me</Link>
      <h1 className="page-title mt-4">Study groups</h1>
      <p className="mt-1 text-neuron-muted">
        Follow one field together, such as a class or a reading group. Members see each other&apos;s progress in that field and play a short quiz each week. Nothing else is shared.
      </p>

      {groups.length > 0 && (
        <ul className="mt-6 space-y-2" aria-label="Your groups">
          {groups.map((g) => (
            <li key={g.code}>
              <Link href={`/g/${g.code}`} className="card flex items-center justify-between gap-3 !p-4 hover:border-neuron-accent">
                <span className="min-w-0">
                  <span className="block truncate font-bold">{g.name}</span>
                  <span className="block text-sm text-neuron-muted">
                    {g.interestName} · {g.levelLabel} · {g.members} member{g.members === 1 ? "" : "s"}
                    {g.isOwner ? " · you run it" : ""}
                  </span>
                </span>
                <span aria-hidden>→</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="mt-8" aria-labelledby="new-group-heading">
        <h2 id="new-group-heading" className="mb-3 font-display text-xl font-bold">Start a group</h2>
        <div className="card">
          {interests.length === 0 ? (
            <p className="text-sm text-neuron-muted">Follow a field first, in Settings.</p>
          ) : (
            <GroupCreateForm
              interests={interests.map((i) => ({ id: i.id, name: i.name, level: i.level }))}
              levels={LEVELS.map((l) => ({ value: l, label: LEVEL_LABELS[l] }))}
              defaultName={user.displayName ?? ""}
            />
          )}
        </div>
      </section>
    </div>
  );
}
