/**
 * The app's Content-Security-Policy, built from the same variables as the app itself, so a
 * build whose API is elsewhere (a Sevalla preview, say) allows that API and nothing more.
 * documentation/CONTENT-SECURITY-POLICY.md says what each source is for.
 */
import { createHash } from 'node:crypto';

// Onfido's Web SDK (the ID check for a player who must prove their age, src/services/idCheck.js):
// the hosts Onfido's CSP guide lists (documentation.identity.entrust.com/sdk/sdk-csp-guide). The
// SDK loads from sdk.onfido.com and runs in this page, frames its capture screens from there, and
// calls the Onfido API of the region the backend's account is in, which the app doesn't know: all four.
export const ONFIDO = {
  scripts: ['https://sdk.onfido.com', 'https://assets.onfido.com'],
  sdk: 'https://sdk.onfido.com',
  api: ['https://api.onfido.com', 'https://api.eu.onfido.com', 'https://api.us.onfido.com', 'https://api.ca.onfido.com', 'wss://*.onfido.com'],
};

/** `url` parsed, or an error that says which build variable is wrong and what it should be. */
function parseUrl(name, url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch { /* reported below */ }
  // "localhost:4000" parses too, with "localhost:" as its scheme
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed?.protocol)) {
    throw new Error(`${name} must be a full URL, such as https://api.playcincin.com (got "${url}")`);
  }
  // The host goes into the policy as it is: a ; or , in it would end the directive or the policy,
  // and a CSP source has no way to write an IPv6 address
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(parsed.host)) {
    throw new Error(`${name}'s host can't appear in a Content-Security-Policy: use a host name or IPv4 address of letters, digits, . and - (got "${url}")`);
  }
  return parsed;
}

/**
 * The policy for a build whose API is at `apiUrl` and socket at `wsUrl` (VITE_API_URL,
 * VITE_WS_URL), that reports errors to `sentryDsn` (VITE_SENTRY_DSN), and whose index.html
 * carries the `inlineStyles` (the text of each <style>).
 */
export function contentSecurityPolicy({ apiUrl, wsUrl, sentryDsn, inlineStyles = [] } = {}) {
  // Firebase Cloud Messaging: registering for push (installations, then the token)
  const connect = ["'self'", 'https://firebaseinstallations.googleapis.com', 'https://fcmregistrations.googleapis.com', ...ONFIDO.api];
  // Unset, the app calls its own origin ('self'): VITE_API_URL's /api, or the page's own
  for (const [name, url] of [['VITE_API_URL', apiUrl], ['VITE_WS_URL', wsUrl]]) {
    if (!url) continue;
    // Socket.io polls over http(s), then upgrades to ws(s): either form of the URL allows both
    const { host, protocol } = parseUrl(name, url);
    const secure = protocol === 'https:' || protocol === 'wss:';
    connect.push(`${secure ? 'https' : 'http'}://${host}`, `${secure ? 'wss' : 'ws'}://${host}`);
  }
  // Error monitoring: the SDK posts events to the DSN's own ingest host (o<org>.ingest.de.sentry.io)
  if (sentryDsn) {
    const { host, protocol } = parseUrl('VITE_SENTRY_DSN', sentryDsn);
    connect.push(`${protocol}//${host}`);
  }
  // Only these exact <style> blocks, so an injected one is reported
  const styleHashes = inlineStyles.map((css) => `'sha256-${createHash('sha256').update(css).digest('base64')}'`);
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...ONFIDO.scripts].join(' '),
    `connect-src ${[...new Set(connect)].join(' ')}`,
    // Google Fonts: the stylesheet in index.html, and the font files it loads; Onfido's SDK styles
    ['style-src', "'self'", 'https://fonts.googleapis.com', ONFIDO.sdk, ...styleHashes].join(' '),
    `font-src 'self' https://fonts.gstatic.com ${ONFIDO.sdk}`,
    `frame-src 'self' ${ONFIDO.sdk}`,
    // Bottle and avatar images are URLs from the API, on hosts it doesn't fix; scan previews and
    // share cards are the app's own data: and blob: URLs
    "img-src 'self' https: data: blob:",
  ].join('; ');
}

/** The policy for a build with these VITE_ variables (`env`) and this index.html. */
export function policyForBuild(env, indexHtml) {
  // The critical CSS inlined in index.html, allowed by its hash
  const inlineStyles = [...indexHtml.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(([, css]) => css);
  return contentSecurityPolicy({ apiUrl: env.VITE_API_URL, wsUrl: env.VITE_WS_URL, sentryDsn: env.VITE_SENTRY_DSN, inlineStyles });
}
