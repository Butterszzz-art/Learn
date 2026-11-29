import { NextResponse } from "next/server";
import { apiUser, fail, isResponse, readJson } from "@/lib/api";
import { joinGroup, leaveGroup, removeMember } from "@/lib/groups";

export const dynamic = "force-dynamic";

/**
 * One group's membership actions:
 *   { action: "join", memberName }  ·  { action: "leave" }  ·  { action: "remove", userId } (owner only)
 */
export async function POST(req: Request, { params }: { params: { code: string } }) {
  const user = await apiUser();
  if (isResponse(user)) return user;
  const body = await readJson<{ action?: string; memberName?: unknown; userId?: unknown }>(req);
  if (!body) return fail("Bad request");
  if (body.action === "join") {
    const res = await joinGroup(params.code, user.id, user.displayName, body.memberName);
    return res.ok ? NextResponse.json({ ok: true }) : fail(res.error, res.status ?? 400);
  }
  if (body.action === "leave") {
    const res = await leaveGroup(params.code, user.id);
    return res.ok ? NextResponse.json({ ok: true, deleted: res.deleted }) : fail(res.error, res.status ?? 400);
  }
  if (body.action === "remove") {
    const res = await removeMember(params.code, user.id, Number(body.userId));
    return res.ok ? NextResponse.json({ ok: true }) : fail(res.error, res.status ?? 400);
  }
  return fail("Unknown action");
}
