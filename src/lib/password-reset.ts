export const RESET_EMAIL_COOLDOWN_MS = 60_000;
export const RESET_EMAIL_COOLDOWN_KEY = "canisterr:reset-email-retry-at";

export function getResetEmailFailure(error: unknown): { message: string; cooldown: boolean } {
  const value = error as { code?: string; name?: string; status?: number } | null;
  switch (value?.code) {
    case "over_email_send_rate_limit":
      return { message: "The email service has reached its sending limit. Please wait before requesting another link. If this continues, contact support@canisterr.com.", cooldown: true };
    case "over_request_rate_limit":
      return { message: "Too many reset requests. Wait a minute before trying again.", cooldown: true };
    case "email_address_invalid":
    case "validation_failed":
      return { message: "Please enter a valid email address.", cooldown: false };
    case "email_address_not_authorized":
    case "email_provider_disabled":
      return { message: "Password reset email is unavailable for this account. Contact support@canisterr.com for help.", cooldown: false };
  }
  if (value?.status === 429) return { message: "Too many requests. Wait a minute before trying again.", cooldown: true };
  if (value?.name === "AuthRetryableFetchError" || value?.name === "TypeError") {
    return { message: "Could not reach the email service. Check your connection before trying again.", cooldown: false };
  }
  return { message: "The email service could not send a reset link. Try again later or contact support@canisterr.com.", cooldown: false };
}
