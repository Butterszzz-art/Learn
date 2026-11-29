import { NextResponse } from "next/server";
import { apiUser, fail, isResponse } from "@/lib/api";
import { getCardProvenance } from "@/lib/provenance";

export const dynamic = "force-dynamic";

/** "How we know this": where a card came from and how it was checked. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const user = await apiUser();
  if (isResponse(user)) return user;
  const cardId = Number(params.id);
  if (!Number.isInteger(cardId) || cardId <= 0) return fail("Bad card");
  const provenance = await getCardProvenance(cardId);
  if (!provenance) return fail("This card isn't available", 404);
  return NextResponse.json(provenance);
}
