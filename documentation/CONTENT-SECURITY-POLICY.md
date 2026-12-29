# Content-Security-Policy

The app sends a Content-Security-Policy in **report-only** mode: browsers report what the policy
would block, and block nothing. This page says where the policy comes from, what each source is
for, how to check it after a deploy, and how to move it to enforcing mode.

## Where it is set

- **The policy:** `build/contentSecurityPolicy.js` builds it from the same build variables as the
  app: `VITE_API_URL`, `VITE_WS_URL`, `VITE_SENTRY_DSN`, `VITE_GOOGLE_CLIENT_ID` and
  `VITE_APPLE_SERVICES_ID`, plus the `<style>` blocks in `index.html`, which it allows
  by their SHA-256 hash. So a build whose API is somewhere else, such as a Sevalla preview, allows
  that API and nothing more.
- **The header:** `vite.config.js` appends it to the built `_headers` file as the
  `Content-Security-Policy-Report-Only` header of one rule for `/*`. The cache rules in
  `public/_headers` stay as they are.
- **Installed apps:** the service worker answers every page from its precached `index.html`,
  with the headers that copy was fetched with. So `vite.config.js` also writes a fingerprint of the
  header into `index.html` (`<meta name="cincin-csp">`). Any change to the policy, or to
  report-only/enforcing, then changes `index.html`, and installed apps fetch it again, with the
  new header, when their worker updates. Without it, a header-only change would reach new visitors
  but never installed apps.
- **Locally:** `vite preview` sends the same header, so the PWA tests run under it.
- **Vercel:** `vercel.json` doesn't carry it. The app moves to Sevalla (cincin_backend
  `documentation/DEPLOYMENT-SEVALLA.md`), and Vercel goes at the end of that move.

**Keep the CSP in that one rule.** When several `_headers` rules match a request and set the same
header, Sevalla sends one header with all their values joined by `, `, which would break the
policy. If one line of `_headers` can't be parsed, Sevalla publishes the deployment with **none**
of the file's headers, the CSP included. So check the deployment log for
`Headers processed successfully!` after changing it.

## Deep links get it too

Sevalla applies `_headers` rules by the **requested** path, "to every response for a matching path,
including redirects and 404 pages" ([Custom headers](https://docs.sevalla.com/static-sites/headers)).
A deep link such as `/clubs/abc` is answered with `index.html` by the SPA fallback in
`public/_redirects` (`/*  /index.html  200`), and it matches `/*`. So it carries the policy, as do
`/`, the assets and the service worker script `/sw.js`. The policy of `/sw.js` governs what the
service worker itself may fetch.

**Check after each deploy that changes it:**

```bash
curl -sI https://app.playcincin.com/clubs/any-id | grep -i content-security-policy-report-only
curl -sI https://app.playcincin.com/sw.js | grep -i content-security-policy-report-only
```

Both should print the policy.

## What it allows, and why

| Directive | Sources | For |
| --- | --- | --- |
| `default-src` | `'self'` | Everything not listed below: the app's own scripts, its service worker, the manifest. |
| `script-src` | `'self'`, `https://*.googletagmanager.com`, and only in a build that offers it: `https://accounts.google.com/gsi/client` (`VITE_GOOGLE_CLIENT_ID`), `https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/` (`VITE_APPLE_SERVICES_ID`) | Google Tag Manager (`src/services/analytics.js`), which loads only on `app.playcincin.com`. Google's and Apple's sign-in scripts (`src/services/socialSignIn.js`), loaded only on the sign-up and login pages. A unit test checks the policy allows the exact script URLs the app loads. |
| `frame-src` | `https://accounts.google.com/gsi/`, with `VITE_GOOGLE_CLIENT_ID` | Google draws its "Continue with Google" button in a frame. Apple's sign-in opens a popup, which needs no source. |
| `connect-src` | `'self'`, the API's origin from `VITE_API_URL`, and the socket's `https`/`wss` origins from `VITE_WS_URL` | API calls and Socket.io (polling, then the WebSocket upgrade). |
| | The ingest host of `VITE_SENTRY_DSN` (`https://o<org id>.ingest.de.sentry.io`), when it is set | Error reports to Sentry (`src/services/errorMonitoring.js`). Only this organisation's host, not `*.ingest.de.sentry.io`, so the policy flags data sent to any other Sentry organisation. |
| | `https://accounts.google.com/gsi/`, with `VITE_GOOGLE_CLIENT_ID` | Google sign-in's own calls. |
| | `https://*.googletagmanager.com`, `https://*.google-analytics.com`, `https://*.analytics.google.com` | What Google Tag Manager and Analytics send. A tag for any other service, added in the GTM container, needs its origins added here; a Custom HTML tag also needs inline scripts, which the policy doesn't allow. |
| | `https://firebaseinstallations.googleapis.com`, `https://fcmregistrations.googleapis.com` | Registering for push with Firebase Cloud Messaging. A unit test reads these from the installed Firebase SDK, so an upgrade that moves them fails it. |
| `style-src` | `'self'`, `https://fonts.googleapis.com`, `https://accounts.google.com/gsi/style` (with `VITE_GOOGLE_CLIENT_ID`, for Google's button), and the hash of each `<style>` block in `index.html` | The app's CSS, the Google Fonts stylesheet, and the critical CSS inlined for the first paint. Editing that CSS changes the hash, and the build follows it. The hash is of the source text, but the build runs the block through autoprefixer: keep to properties it adds no prefix to (`tests/pwa/build.spec.js` checks the built blocks against the policy). |
| `font-src` | `'self'`, `https://fonts.gstatic.com` | The Poppins font files. |
| `img-src` | `'self'`, `https:`, `data:`, `blob:` | Bottle and avatar images are URLs from the API, on hosts nothing fixes. Scan previews and share cards are the app's own `blob:` and `data:` URLs. |

`tests/pwa/csp.spec.js` checks that signing up, scanning and playing, Settings and the installed
app raise no reports in the page under this policy (push registration included: the test stands in
for the browser's push service so Firebase's calls run under the policy), and that pages the worker
serves carry it. It
doesn't see the worker's own console: the worker's fetches (the API, through Workbox) were checked
by hand for #41, as was a multi-device game over `wss://`.

## Reports

There is no reporting endpoint yet, so reports only appear in each player's browser console.
Search it for `Content Security Policy`: Chromium logs each report as "… violates the following
Content Security Policy directive … The policy is report-only …".

Sentry is in the app (cincin_frontend#43), but the policy doesn't report to it yet, on purpose:
every report a browser sends would count against the Sentry free plan's monthly event quota,
which the app's errors need. Sending reports there is a follow-up step, for when the quota has
room for them: point the policy at the `cincin-app` project's security endpoint with `report-uri`, and
`report-to` alongside it, so reports reach the team. Then leave it in report-only mode long enough
to see real players' reports: at least a few weeks after launch.

## Moving to enforcing mode

1. Reports have reached Sentry for at least a few weeks, and each one is either fixed or allowed in
   `build/contentSecurityPolicy.js`.
2. **Add Onfido's origins first.** The Onfido age-verification SDK is deferred for now. When it
   ships, add the origins its documentation lists for a Content-Security-Policy: its scripts, its
   API (`connect-src`, for the region set by the backend's `AGE_VERIFY_API_BASE`), its frames and
   any `blob:`/`data:` media its camera capture uses. Then run the age-verification flow under the
   report-only policy until it raises no reports. An enforcing policy without them would break age
   verification, and with it sign-up.
3. **Settle Google sign-in's inline styles first**, in a build with `VITE_GOOGLE_CLIENT_ID`.
   Google's script draws its button in the page with a `<style>` block it injects
   (`googleidentityservice_button_styles`) and `style` attributes, and its sizes depend on the
   page's width. So hashes can't cover them, and the policy reports three of them on the sign-up and
   login pages. Under an enforcing policy as it stands, the button breaks: it shows as one huge
   "G" logo (checked in Chromium for cincin_frontend#113). With `'unsafe-inline'` in `style-src` it
   draws properly. A hash in `style-src` turns `'unsafe-inline'` off, so allowing them means
   dropping the hashes of `index.html`'s critical CSS in builds that offer Google. Decide that,
   or drop Google's own button, before enforcing. Check Apple's sign-in under the policy too: its
   real script hasn't been run under it yet.
4. Add the directives that only matter when enforcing:
   - `object-src 'none'`
   - `base-uri 'self'`
   - `form-action 'self'`
   - `frame-ancestors 'none'`

   Consider narrowing `img-src` to the image hosts the reports show.
5. In `vite.config.js`, change `CSP_HEADER` to `Content-Security-Policy`. Deploy, check the two
   `curl` lines above, and run the main flows on the deployed app. Installed apps pick the change
   up when their worker updates, usually on their next visit or the one after (see "Installed apps").
6. If something breaks, change it back to report-only and redeploy. Sevalla's **Rollback** of the
   static site does the same.
