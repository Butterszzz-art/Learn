import { NextResponse } from "next/server";
import { apiUser, fail, isResponse, readJson } from "@/lib/api";
import { createGroup } from "@/lib/groups";
import type { NewGroupInput } from "@/lib/groups";

export const dynamic = "force-dynamic";

/** Starts a study group: { name, interestId, level?, memberName, syllabusId? }. */
export async function POST(req: Request) {
  const user = await apiUser();
  if (isResponse(user)) return user;
  const body = await readJson<NewGroupInput>(req);
  if (!body) return fail("Bad request");
  const res = await createGroup(user.id, user.displayName, body);
  if (!res.ok) return fail(res.error, res.status ?? 400);
  return NextResponse.json({ code: res.code });
}
