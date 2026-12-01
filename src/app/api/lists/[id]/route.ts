import { NextRequest, NextResponse } from "next/server";
import { getPublicListWithDetails } from "@/lib/lists-public";
import { normalizeListIdParam } from "@/lib/list-ids";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const { data: { user } } = token
    ? await createAdminClient().auth.getUser(token)
    : { data: { user: null } };
  const list = await getPublicListWithDetails(normalizeListIdParam(id), user?.id);

  if (!list) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, list });
}
