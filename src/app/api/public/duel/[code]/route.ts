import { NextResponse } from "next/server";
import { clientIp, fail, readJson } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { ensureDb } from "@/db/bootstrap";
import { getDuelView, getEntryReview, submitDuel } from "@/lib/duels";

export const dynamic = "force-dynamic";

/**
 * A duel, for anyone with its link. GET returns the questions (without
 * answers) and the scores so far; with ?entry=<token>, or signed in after
 * playing, it also returns that player's answers and explanations.
 */
export async function GET(req: Request, { params }: { params: { code: string } }) {
  await ensureDb();
  const user = await getCurrentUser();
  const view = await getDuelView(params.code, user?.id ?? null);
  if (!view) return fail("This duel doesn't exist", 404);
  const token = new URL(req.url).searchParams.get("entry");
  const review = await getEntryReview(params.code, { token, userId: user?.id ?? null });
  return NextResponse.json({ ...view, review, signedIn: !!user, defaultName: user?.displayName ?? null });
}

/** Submits one player's answers: { name, answers: number[] }. */
export async function POST(req: Request, { params }: { params: { code: string } }) {
  await ensureDb();
  const body = await readJson<{ name?: unknown; answers?: unknown }>(req);
  if (!body) return fail("Bad request");
  const user = await getCurrentUser();
  const res = await submitDuel(params.code, body, { userId: user?.id ?? null, displayName: user?.displayName ?? null, ip: clientIp(req) });
  if (!res.ok) return fail(res.error, res.status ?? 400);
  return NextResponse.json({ entryToken: res.entryToken, review: res.review });
}
