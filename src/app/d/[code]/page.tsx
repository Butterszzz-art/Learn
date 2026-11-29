import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ensureDb } from "@/db/bootstrap";
import { getCurrentUser } from "@/lib/auth";
import { getDuelView } from "@/lib/duels";
import { DuelPlay } from "@/components/DuelPlay";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { code: string } }): Promise<Metadata> {
  await ensureDb();
  const view = await getDuelView(params.code, null);
  if (!view) return { title: "Neuron" };
  const title = `${view.creatorName} challenged you to a duel`;
  const description = `${view.questions.length} quick questions on what they learned this week. Can you beat them?`;
  return { title, description, openGraph: { title, description, type: "website" }, robots: { index: false } };
}

/** A friend duel: play it (no account needed), then see everyone's scores and every answer explained. */
export default async function DuelPage({ params }: { params: { code: string } }) {
  await ensureDb();
  const user = await getCurrentUser();
  const view = await getDuelView(params.code, user?.id ?? null);
  if (!view) notFound();
  return <DuelPlay code={params.code} initial={view} signedIn={!!user} defaultName={user?.displayName ?? null} />;
}
