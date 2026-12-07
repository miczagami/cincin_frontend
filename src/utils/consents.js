/**
 * The consents the app gives the API (backend#40, frontend #73), kept free of React so they can be
 * unit-tested.
 *
 * A player agrees to the Terms and the Privacy Policy, each at the version the API names as current
 * (GET /api/consents/current), on the agreement step: at sign-up, and again whenever the API answers
 * 409 consent_required because a document has changed. A consent to a version that is no longer
 * current is answered 409 consent_version_stale, and the step shows the current one.
 */

/** The documents a player must agree to, each with its own tick. */
export const DOCUMENTS = ['terms', 'privacy_policy'];

/** Where each document is published in full, at the version the API names. */
export const DOCUMENT_URLS = {
  terms: 'https://playcincin.com/terms',
  privacy_policy: 'https://playcincin.com/privacy',
};

/**
 * What a 409 from the API asks of the player, or null for any other error: `{ kind: 'required' |
 * 'stale', required: [{ type, version }] }`. 'required': the player must agree to the current
 * documents before going on. 'stale': the consents sent were to a version that has since changed.
 */
export function consentErrorOf(err) {
  const { status, data } = err?.response || {};
  if (status !== 409) return null;
  const kind = { consent_required: 'required', consent_version_stale: 'stale' }[data?.error];
  if (!kind) return null;
  const required = Array.isArray(data.details?.required) ? data.details.required : [];
  return { kind, required };
}

/**
 * The consents the agreement step sends: both documents agreed at their current `versions`, and,
 * when `marketingEmail` is given (sign-up), the marketing-email box ticked or not. Sent either way,
 * so the API records that it was offered unticked.
 */
export function agreementConsents(versions, { marketingEmail } = {}) {
  const consents = DOCUMENTS.map((type) => ({ type, version: versions[type], granted: true }));
  if (typeof marketingEmail === 'boolean') {
    consents.push({ type: 'marketing_email', version: versions.marketing_email, granted: marketingEmail });
  }
  return consents;
}

/** The notification switches in `current` that differ from `initial`: all onboarding sends. */
export function changedPrefs(initial, current) {
  return Object.fromEntries(Object.entries(current).filter(([key, on]) => initial[key] !== on));
}

// The switches whose notifications come by push, among others: with any of them on, the app asks
// for the phone's permission to send them
const PUSH_SWITCHES = [
  'notifGameInvites', 'notifCellarClubActivity', 'notifSeasonReminders', 'notifPalateUpdates',
  'notifWeeklyDigests', 'notifMarketingPush',
];

/** Whether the notification switches `prefs` turn on anything sent by push. */
export function wantsPush(prefs) {
  return PUSH_SWITCHES.some((key) => prefs[key] === true);
}
