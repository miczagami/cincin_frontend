/**
 * The app's Content-Security-Policy, built from the same variables as the app itself, so a
 * build whose API is elsewhere (a Sevalla preview, say) allows that API and nothing more.
 * documentation/CONTENT-SECURITY-POLICY.md says what each source is for.
 */
import { createHash } from 'node:crypto';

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
 * VITE_WS_URL), that reports errors to `sentryDsn` (VITE_SENTRY_DSN), that offers Google and Apple
 * sign-in when `googleClientId` and `appleServicesId` are set (VITE_GOOGLE_CLIENT_ID,
 * VITE_APPLE_SERVICES_ID), and whose index.html carries the `inlineStyles` (the text of each <style>).
 */
export function contentSecurityPolicy({ apiUrl, wsUrl, sentryDsn, googleClientId, appleServicesId, inlineStyles = [] } = {}) {
  // Firebase Cloud Messaging: registering for push (installations, then the token)
  const connect = ["'self'", 'https://firebaseinstallations.googleapis.com', 'https://fcmregistrations.googleapis.com'];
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
  // Google Tag Manager and Analytics (src/services/analytics.js), as Google's CSP guide lists them
  const googleTags = 'https://*.googletagmanager.com';
  connect.push(googleTags, 'https://*.google-analytics.com', 'https://*.analytics.google.com');
  // Sign in with Google and Apple (src/services/socialSignIn.js): each provider's script, and for
  // Google the button it draws in a frame, its stylesheet and its calls
  const scripts = ["'self'", googleTags];
  const styles = ["'self'", 'https://fonts.googleapis.com'];
  const frames = [];
  if (googleClientId) {
    scripts.push('https://accounts.google.com/gsi/client');
    styles.push('https://accounts.google.com/gsi/style');
    frames.push('https://accounts.google.com/gsi/');
    connect.push('https://accounts.google.com/gsi/');
  }
  if (appleServicesId) scripts.push('https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/');
  // Only these exact <style> blocks, so an injected one is reported
  const styleHashes = inlineStyles.map((css) => `'sha256-${createHash('sha256').update(css).digest('base64')}'`);
  return [
    "default-src 'self'",
    `script-src ${scripts.join(' ')}`,
    // Without Google sign-in, frames fall back to default-src
    ...(frames.length ? [`frame-src ${frames.join(' ')}`] : []),
    `connect-src ${[...new Set(connect)].join(' ')}`,
    // Google Fonts: the stylesheet in index.html, and the font files it loads
    ['style-src', ...styles, ...styleHashes].join(' '),
    "font-src 'self' https://fonts.gstatic.com",
    // Bottle and avatar images are URLs from the API, on hosts it doesn't fix; scan previews and
    // share cards are the app's own data: and blob: URLs
    "img-src 'self' https: data: blob:",
  ].join('; ');
}

/** The policy for a build with these VITE_ variables (`env`) and this index.html. */
export function policyForBuild(env, indexHtml) {
  // The critical CSS inlined in index.html, allowed by its hash
  const inlineStyles = [...indexHtml.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(([, css]) => css);
  return contentSecurityPolicy({
    apiUrl: env.VITE_API_URL,
    wsUrl: env.VITE_WS_URL,
    sentryDsn: env.VITE_SENTRY_DSN,
    googleClientId: env.VITE_GOOGLE_CLIENT_ID,
    appleServicesId: env.VITE_APPLE_SERVICES_ID,
    inlineStyles,
  });
}
