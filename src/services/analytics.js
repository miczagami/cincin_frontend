/**
 * Loads Google Tag Manager on the live app. What it measures is set in the GTM container, not here;
 * playcincin.com (cincin_www) loads the same container.
 *
 * Only on the live site: development, tests and Sevalla previews would otherwise count as visits.
 */
export const GTM_ID = 'GTM-P8DHDWWF';
export const GTM_SCRIPT = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
const LIVE_HOST = 'app.playcincin.com';

// Emailed links carry a password-reset or email-verification token, and Stripe's return link a
// session ID. Google's tags send the page's full URL, so they don't load while it has one of these.
const PRIVATE_PARAMS = ['token', 'session_id'];
const isPrivate = ({ search }) => PRIVATE_PARAMS.some((name) => new URLSearchParams(search).has(name));

/** Google's snippet, as script: its commands queue in dataLayer until gtm.js has loaded. */
function loadTagManager(win) {
  win.dataLayer = win.dataLayer || [];
  // Tag Manager reads only an `arguments` object as a command, not an array
  function gtag() { win.dataLayer.push(arguments); }
  gtag('js', new Date());

  const script = win.document.createElement('script');
  script.async = true;
  script.src = GTM_SCRIPT;
  win.document.head.appendChild(script);
}

/**
 * Starts analytics now, or once the player leaves a page whose URL must not be sent. After that,
 * Tag Manager follows the app's page changes itself, through the browser's history.
 * @param {{ state: { location: Location }, subscribe: Function }} router - the app's React Router
 * @param {Window} [win] - for tests
 */
export function startAnalytics(router, win = window) {
  if (win.location.hostname !== LIVE_HOST) return;
  if (!isPrivate(router.state.location)) {
    loadTagManager(win);
    return;
  }
  const stop = router.subscribe(({ location }) => {
    if (isPrivate(location)) return;
    stop();
    loadTagManager(win);
  });
}
