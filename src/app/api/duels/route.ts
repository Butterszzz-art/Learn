import { NextResponse } from "next/server";
import { apiUser, fail, isResponse } from "@/lib/api";
import { createDuel } from "@/lib/duels";

export const dynamic = "force-dynamic";

/** Starts a duel from this person's quick checks of the week. */
export async function POST() {
  const user = await apiUser();
  if (isResponse(user)) return user;
  const res = await createDuel(user.id);
  if (!res.ok) return fail(res.error);
  return NextResponse.json({ code: res.code });
}
