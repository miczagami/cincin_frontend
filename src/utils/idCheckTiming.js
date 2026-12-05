// How often the app reads a player's age-check status while Onfido checks their ID, and for how
// long before it tells them their age couldn't be confirmed. A check that comes back "consider"
// leaves the player unverified, and the API can't tell that apart from one still running, so
// waiting is all the app can do (src/pages/auth/ProveAge.jsx).
export const POLL_INTERVAL_MS = 3000;
export const CHECK_TIMEOUT_MS = 3 * 60 * 1000;
