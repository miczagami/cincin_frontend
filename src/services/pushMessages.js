/**
 * The push service's handling of a token and of a foreground message, apart from Firebase so
 * it can be tested. What it logs reaches error reports as breadcrumbs, so it holds no part of a
 * token and no notification's title or body, which can name players.
 */

/** Registers `token` for `platform` through `register` (the API's), logging only the platform. */
export async function registerPushToken(token, platform, register) {
  await register({ token, platform });
  console.log(`[Push] Token registered (${platform})`);
}

/** A foreground message as the app shows it, from an FCM `payload`, logging only its type. */
export function readForegroundMessage(payload) {
  const data = payload.data || {};
  console.log("[Push] Foreground message:", data.type || "general");
  const notification = payload.notification || {};
  return {
    title: notification.title || data.title || "CinCin",
    body: notification.body || data.body || "",
    type: data.type || "general",
    data,
  };
}
