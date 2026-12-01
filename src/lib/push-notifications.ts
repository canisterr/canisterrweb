"use client";

import { createClient } from "@/lib/supabase/client";

export type PushEnrollmentState = {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  enabled: boolean;
};

export type PushEnableResult =
  | { ok: true; token: string }
  | { ok: false; reason: "unsupported" | "permission" | "token"; message: string };

export type PushSendResult = {
  ok: boolean;
  skipped?: string;
  successCount?: number;
  failureCount?: number;
  error?: string;
};

export type PushDeliveryInput = {
  userId: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  type?: string;
  notificationId?: string;
};

function decodeVapidKey(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

async function accessToken() {
  const { data } = await createClient().auth.getSession();
  return data.session?.access_token || null;
}

async function pushRequest(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  if (!token) throw new Error("Sign in to manage push notifications.");
  return fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...init.headers },
  });
}

export async function getPushEnrollmentState(): Promise<PushEnrollmentState> {
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { supported: false, permission: "unsupported", enabled: false };
  }
  const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  return { supported: true, permission: Notification.permission, enabled: Boolean(subscription) };
}

export async function enablePushNotificationsForUser(_userId: string): Promise<PushEnableResult> {
  const state = await getPushEnrollmentState();
  if (!state.supported) return { ok: false, reason: "unsupported", message: "Push notifications are not supported in this browser." };
  const permission = state.permission === "granted" ? "granted" : await Notification.requestPermission().catch(() => "default");
  if (permission !== "granted") return { ok: false, reason: "permission", message: "Please allow notifications to enable push alerts." };
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapidKey) return { ok: false, reason: "token", message: "Push notifications are not configured yet." };
  try {
    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeVapidKey(vapidKey) });
    const response = await pushRequest("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: subscription.toJSON() }) });
    if (!response.ok) throw new Error("Could not save this device's push subscription.");
    return { ok: true, token: subscription.endpoint };
  } catch (error) {
    return { ok: false, reason: "token", message: error instanceof Error ? error.message : "Could not enable push notifications." };
  }
}

export async function sendPushNotification(input: PushDeliveryInput): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const response = await pushRequest("/api/push/send", { method: "POST", body: JSON.stringify(input) });
    if (!response.ok) console.warn("Push notification dispatch failed:", (await response.json().catch(() => null))?.error || response.statusText);
  } catch (error) {
    console.warn("Push notification dispatch failed:", error);
  }
}

export async function sendTestPushNotification(userId: string): Promise<PushSendResult> {
  if (typeof window === "undefined" || !userId) return { ok: false, error: "Sign in to test push notifications." };
  try {
    const response = await pushRequest("/api/push/send", {
      method: "POST",
      body: JSON.stringify({ userId, title: "Canisterr test notification", body: "Push notifications are working on this device.", url: "/notifications", tag: "canisterr-test", test: true }),
    });
    const result = await response.json().catch(() => null) as PushSendResult | null;
    return response.ok ? result || { ok: false, error: "No response from push service." } : { ok: false, error: result?.error || "Push send failed." };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Push send failed." };
  }
}

export async function disablePushNotificationsForUser(_userId: string) {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  if (subscription) {
    await pushRequest("/api/push/subscribe", { method: "DELETE", body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => {});
    await subscription.unsubscribe().catch(() => false);
  }
}
