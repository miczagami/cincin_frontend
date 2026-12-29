/**
 * Loads Google Tag Manager on the live app. Page views and clicks are set up in the GTM container, not
 * here; playcincin.com (cincin_www) loads the same container. The app sends its own events with track():
 * sign_up (authStore), game_played (gameStore, useOfflineSync), start_trial and purchase
 * (checkoutTracking). A new event belongs in the privacy policy too (cincin_www public/privacy).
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

const isLive = (win) => win.location.hostname === LIVE_HOST;

/** Google's gtag(command, ...): queues in dataLayer until gtm.js has loaded. */
function gtag(win, ...command) {
  win.dataLayer = win.dataLayer || [];
  // Tag Manager reads only an `arguments` object as a command, not an array
  (function push() { win.dataLayer.push(arguments); })(...command);
}

function loadTagManager(win) {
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
  if (!isLive(win)) return;
  gtag(win, 'js', new Date());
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

/**
 * Records an event in Google Analytics. Send nothing that identifies a player: no name, email or ID.
 * @param {string} name - Google's own name for the event where it has one (sign_up, purchase)
 * @param {object} [params]
 * @param {Window} [win] - for tests
 */
export function track(name, params = {}, win = window) {
  if (isLive(win)) gtag(win, 'event', name, params);
}

/**
 * The random number Google Analytics knows this browser by, from its _ga cookie (GA1.1.<id>), or
 * undefined when it isn't running here. Sent with a Pro checkout, so the API can count the payments
 * Stripe takes later (cincin_backend analyticsService).
 */
export function analyticsClientId(cookies = document.cookie) {
  return cookies.match(/(?:^|;\s*)_ga=GA\d+\.\d+\.(\d+\.\d+)(?:;|$)/)?.[1];
}
