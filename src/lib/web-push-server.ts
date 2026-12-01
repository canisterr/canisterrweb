import "server-only";
import * as webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSettingsFromUserRecord, notificationPreferenceForType, type NotificationType } from "@/lib/settings";

export async function sendWebPushToUser(userId: string, input: { title: string; body: string; url?: string; tag?: string; type?: string }) {
  const db = createAdminClient();
  const [{ data: user, error: userError }, { data: subscriptions, error: subscriptionsError }] = await Promise.all([
    db.from("users").select("settings").eq("id", userId).maybeSingle(),
    db.from("push_subscriptions").select("endpoint,p256dh,auth,expiration_time").eq("user_id", userId),
  ]);
  if (userError) throw userError;
  if (subscriptionsError) throw subscriptionsError;
  const settings = getSettingsFromUserRecord(user);
  if (!settings.notifications.pushNotifications) return { successCount: 0, failureCount: 0, skipped: "push-disabled" };
  if (input.type && !settings.notifications[notificationPreferenceForType(input.type as NotificationType)]) return { successCount: 0, failureCount: 0, skipped: "preference-disabled" };
  if (!subscriptions?.length) return { successCount: 0, failureCount: 0, skipped: "no-subscriptions" };
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) throw new Error("Web Push server keys are not configured.");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  let successCount = 0;
  let failureCount = 0;
  await Promise.all(subscriptions.map(async (row) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth }, expirationTime: row.expiration_time ?? null }, JSON.stringify({ title: input.title, body: input.body, icon: "/logo.png", badge: "/logo.png", tag: input.tag || input.type || "canisterr", data: { url: input.url || "/notifications" } }));
      successCount += 1;
    } catch (error) {
      failureCount += 1;
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
      else console.warn("Web push delivery failed:", status || "unknown");
    }
  }));
  return { successCount, failureCount };
}
