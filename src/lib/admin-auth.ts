import { createAdminClient } from "@/lib/supabase/admin";

function csvSet(value: string | undefined, lowercase = false) {
  return new Set((value || "").split(",").map((part) => {
    const trimmed = part.trim();
    return lowercase ? trimmed.toLowerCase() : trimmed;
  }).filter(Boolean));
}

export async function getAdminIdentity(request: Request): Promise<{ uid: string; email: string } | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  try {
    const { data, error } = await createAdminClient().auth.getUser(token);
    if (error || !data.user) return null;
    const user = data.user;
    const email = (user.email || "").trim().toLowerCase();
    const configuredEmails = csvSet(process.env.CANISTERR_ADMIN_EMAILS, true);
    const allowedByEmail = Boolean(email && user.email_confirmed_at && configuredEmails.has(email));
    const allowedByUid = csvSet(process.env.CANISTERR_ADMIN_UIDS).has(user.id);
    if (!allowedByEmail && !allowedByUid && user.app_metadata?.admin !== true) return null;
    return { uid: user.id, email };
  } catch (error) {
    console.warn("Admin token verification failed:", error instanceof Error ? error.message : String(error));
    return null;
  }
}
