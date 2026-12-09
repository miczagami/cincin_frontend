/**
 * CinCin API Client — Phase 4 Updated
 *
 * Phase 4 additions:
 * - Palate Profile endpoints (GET /palate/profile, /progress, POST /wrapped)
 * - Subscription endpoints (Stripe checkout, portal, cancel, reactivate, trial)
 * - Commerce endpoints (buy tab, affiliate clicks, discovery feed)
 * - Notification centre endpoints (list, mark read, push tokens)
 * - User data export + B2B consent endpoints
 *
 * Spec ref: Sections 6, 8, 10
 * Timeline: Weeks 14–17
 */

import axios from 'axios';
import { API_BASE_URL } from './apiBaseUrl';
import { clearPlayerCaches, releasePlayerCaches } from './workerCaches';
import { deleteOfflineData } from '../utils/offlineGame';
import { rejectAfter } from '../utils/waitAtMost';
import { maintenanceMessageOf } from '../utils/appSettings';
import useAppConfigStore from '../context/appConfigStore';
import useConsentStore from '../context/consentStore';
import { consentErrorOf } from '../utils/consents';

// How long a call to the API waits for an answer, and for a renewal of the session it needs
export const API_TIMEOUT_MS = 15000;
// How long the renewal itself may take: longer than any call waits for it, since a renewal the
// server has made replaces the refresh token this device holds, and losing it ends the session.
// Still bounded, so one that never answers can't hold up every later one.
const RENEWAL_TIMEOUT_MS = 60000;

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
});

// ─── Request interceptor: attach JWT ───
api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem('cin_access_token');
  // A call made again after a renewal keeps the token that renewal gave it, whoever is signed in now
  if (token && !config._renewed) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ─── Response interceptor: auto-refresh on 401 ───
// Refresh tokens are single-use (the backend rotates them and revokes the session if
// one is reused), so concurrent 401s must share one refresh call.
let refreshInFlight = null;

// The session can't be renewed: there's no refresh token, or the server turned it away. A refresh
// that fails on its way (no connection, a 502 mid-deploy) throws its own error instead.
/** Whether `refreshToken` is still the session on this device (not ended, nor another player's since). */
function sessionOnDevice(refreshToken) {
  return sessionStorage.getItem('cin_refresh_token') === refreshToken;
}

class SessionRefused extends Error {
  constructor(message, refreshToken) {
    super(message);
    // Settled as the refusal arrives, so every call that shared it reads the same
    this.onDevice = sessionOnDevice(refreshToken);
  }
}

function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = sessionStorage.getItem('cin_refresh_token');
      if (!refreshToken) throw new SessionRefused('No refresh token', refreshToken);
      const { data } = await axios.post(
        `${API_BASE_URL}/auth/refresh`,
        { refreshToken },
        { timeout: RENEWAL_TIMEOUT_MS }
      ).catch((err) => {
        throw err.response?.status === 401 ? new SessionRefused(err.message, refreshToken) : err;
      });
      // Unless the session has ended on this device meanwhile (a Log Out that stopped waiting):
      // it mustn't come back
      const onDevice = sessionOnDevice(refreshToken);
      if (onDevice) {
        sessionStorage.setItem('cin_access_token', data.accessToken);
        sessionStorage.setItem('cin_refresh_token', data.refreshToken);
      }
      return { accessToken: data.accessToken, onDevice };
    })().finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

// The server won't renew the session: it ends as a logout does (authStore.logout), taking the
// player's tokens, the worker's cached API responses and the app's offline data with it, then goes
// to sign-in. Calls
// that shared the failed refresh share this too, so the app goes to sign-in once.
let sessionEnding = null;

function endExpiredSession() {
  if (!sessionEnding) {
    sessionEnding = (async () => {
      // What the app kept on the device for offline use goes too (#84), games waiting to sync
      // included: the player can't be asked, and the next one on the device mustn't get it
      await Promise.all([endSessionOnDevice(), deleteOfflineData().catch(() => {})]);
      window.location.href = '/auth';
      // Going Back before /auth has loaded cuts that load off, and nothing here works signed out
      window.addEventListener('popstate', () => { window.location.href = '/auth'; });
    })();
  }
  return sessionEnding;
}

// 401s from these mean bad credentials, not an expired session
const CREDENTIAL_ENDPOINTS = /^\/auth\/(login|signup|social|refresh|change-password|password-reset|verify-email)/;

// A sign-up turned away for its consents shows why on the agreement step itself (AgreePage): there
// is no signed-in player for ConsentGate to ask
const SIGN_UP_ENDPOINTS = /^\/auth\/(signup|social)/;

// Logout ends the session on this device itself (authStore.logout): when its session can't be
// renewed, that is all it needs to hear, so the app stays on the page and logout finishes
const LOGOUT = /^\/auth\/logout/;

api.interceptors.response.use(
  (res) => res.data,
  async (err) => {
    // The API is down for maintenance (503 { error: "maintenance", message }): the app shows the
    // maintenance screen until it's over (MaintenanceGate). The call still fails, as any other does
    const maintenance = maintenanceMessageOf(err);
    if (maintenance) {
      useAppConfigStore.getState().reportMaintenance(maintenance);
      return Promise.reject(err);
    }
    // The player is behind on the Terms or the Privacy Policy (409 consent_required): the app asks
    // them to agree to the current ones (ConsentGate). The call still fails, as any other does
    const consent = consentErrorOf(err);
    if (consent?.kind === 'required' && !SIGN_UP_ENDPOINTS.test(err.config?.url || '')) {
      useConsentStore.getState().requireConsent(consent.required);
      return Promise.reject(err);
    }
    const original = err.config;
    if (err.response?.status === 401 && !original._renewed && !CREDENTIAL_ENDPOINTS.test(original.url || '')) {
      // Renewed once, and made again with the token the renewal gives
      original._renewed = true;
      // The session was renewed after the call was made, and its 401 arrived since: it is made again
      // with the renewed token. Renewing again would spend another refresh token for nothing
      const current = sessionStorage.getItem('cin_access_token');
      if (current && original.headers.Authorization !== `Bearer ${current}`) {
        original.headers.Authorization = `Bearer ${current}`;
        return api(original);
      }
      const isLogout = LOGOUT.test(original.url || '');
      try {
        // A call waits the usual time for the renewal. The logout waits for it to the end, so that
        // it can still end the renewed session on the server (Log Out itself doesn't wait for it),
        // and so does a call that asks to (waitsOutRenewal): giving up on it would sign the player out
        const { accessToken, onDevice } = await (isLogout || original.waitsOutRenewal
          ? refreshSession()
          : rejectAfter(refreshSession(), API_TIMEOUT_MS, 'Session renewal is taking too long'));
        // The session ended on this device while the call waited: it isn't made again, except for
        // the logout, which ends the renewed session on the server
        if (!onDevice && !isLogout) return Promise.reject(err);
        original.headers.Authorization = `Bearer ${accessToken}`;
        return api(original);
      } catch (refreshErr) {
        if (refreshErr instanceof SessionRefused && refreshErr.onDevice && !isLogout) {
          await endExpiredSession();
          // The browser is loading /auth afresh: the call stays pending until the page goes, so no
          // caller reacts in-page (an in-app route to /auth would cancel the load, and with it the
          // wipe of everything this page still holds of the player)
          return new Promise(() => {});
        }
        return Promise.reject(err);
      }
    }
    return Promise.reject(err);
  }
);

// ─── Auth token helpers ───
export function setAuth({ accessToken, refreshToken }) {
  sessionStorage.setItem('cin_access_token', accessToken);
  if (refreshToken) sessionStorage.setItem('cin_refresh_token', refreshToken);
}

export function clearAuth() {
  sessionStorage.removeItem('cin_access_token');
  sessionStorage.removeItem('cin_refresh_token');
}

/**
 * Ends the session on this device: the player's tokens, then the worker's cached API responses
 * (see clearPlayerCaches). This tab no longer keeps those caches in use (releasePlayerCaches).
 */
export async function endSessionOnDevice() {
  clearAuth();
  releasePlayerCaches();
  try { await clearPlayerCaches(); } catch {}
}

export function getToken() {
  return sessionStorage.getItem('cin_access_token');
}

// ═══════════════════════════════════════════
//  PHASE 1 ENDPOINTS
// ═══════════════════════════════════════════

export const auth = {
  register: (data) => api.post('/auth/signup', data),
  login: (data) => api.post('/auth/login', data),
  socialLogin: (data) => api.post('/auth/social', data),
  /** Finish an Apple or Google sign-up from the agreement step: { signupToken, consents } (backend#46, #55) */
  completeSocialSignUp: (data) => api.post('/auth/social/complete', data),
  refresh: (data) => api.post('/auth/refresh', data),
  logout: () => api.post('/auth/logout'),
  /** Current user's profile (backend serves this at /users/me) */
  me: (config) => api.get('/users/me', config),
  forgotPassword: (email) => api.post('/auth/password-reset/request', { email }),
  resetPassword: ({ token, newPassword }) => api.post('/auth/password-reset', { token, newPassword }),
  changePassword: ({ currentPassword, newPassword }) =>
    api.post('/auth/change-password', { currentPassword, newPassword }),
  verifyEmail: (token) => api.post('/auth/verify-email', { token }),
  resendVerification: () => api.post('/auth/verify-email/resend'),
};

// A bottle the catalogue doesn't have yet is looked up on the web, which takes longer than
// other calls: the server allows the lookup 40s, after reading the label
export const SCAN_LOOKUP_TIMEOUT_MS = 70000;

export const scan = {
  label: (data) => api.post('/scan/label', data, { timeout: SCAN_LOOKUP_TIMEOUT_MS }),
  barcode: (data) => api.post('/scan/barcode', data),
  search: (params) => api.get('/scan/search', { params }),
  /** Search the web for bottles the catalogue doesn't have; what's found is saved to it */
  lookup: (q) => api.post('/scan/lookup', { q }, { timeout: SCAN_LOOKUP_TIMEOUT_MS }),
  confirm: (scanId) => api.post(`/scan/confirm/${scanId}`),
  sourceNotes: (bottleId) => api.post(`/scan/source-notes/${bottleId}`),
  taxonomyTree: (params) => api.get('/scan/taxonomy', { params }),
  taxonomySearch: (params) => api.get('/scan/taxonomy/search', { params }),
};

// Priority 14: the flavour wheel's tree for a drink ({ drink, mode? }); taxonomy only, no notes
export const taxonomy = {
  wheel: ({ drink, mode } = {}) => api.get('/taxonomy/wheel', { params: { drink, ...(mode && { mode }) } }),
};

export const ageVerify = {
  /** The player's date of birth: { dateOfBirth: 'YYYY-MM-DD', region } */
  declare: (data) => api.post('/auth/age-verify/declare', data),
  /** An ID check, only for a player who must prove their age */
  initiate: (data) => api.post('/auth/age-verify/initiate', data),
  status: () => api.get('/auth/age-verify/status'),
  /** Call after the user finishes the provider SDK flow — starts the provider-side check */
  submit: () => api.post('/auth/age-verify/submit'),
};

export const users = {
  profile: () => api.get('/users/me'),
  updateProfile: (data) => api.patch('/users/me', data),
  notificationPrefs: (data) => api.patch('/users/me/notifications', data),
  // Phase 4: Data export + B2B consent
  exportCSV: () => api.get('/users/me/export/csv', { responseType: 'blob' }),
  exportJSON: () => api.get('/users/me/export', { responseType: 'blob' }),
  updateB2BConsent: (optIn) => api.patch('/users/me/b2b-consent', { optIn }),
  deleteAccount: () => api.delete('/users/me'),
  anonymiseHistory: () => api.post('/users/me/anonymise'),
};

// ═══════════════════════════════════════════
//  PHASE 2 ENDPOINTS
// ═══════════════════════════════════════════

export const games = {
  create: (data) => api.post('/games', data),
  join: (data) => api.post('/games/join', data),
  // The open lobbies the player can find (miczagami/cincin_backend#78): { games, total, limit, offset }
  open: (params) => api.get('/games/open', { params }),
  getState: (gameId) => api.get(`/games/${gameId}/state`),
  start: (gameId) => api.post(`/games/${gameId}/start`),
  addGuest: (gameId, data) => api.post(`/games/${gameId}/guests`, data),
  removeGuest: (gameId, guestId) => api.delete(`/games/${gameId}/guests/${guestId}`),
  submitGuess: (gameId, data) => api.post(`/games/${gameId}/guess`, data),
  optOut: (gameId, data) => api.post(`/games/${gameId}/opt-out`, data),
  autoSkip: (gameId, data) => api.post(`/games/${gameId}/auto-skip`, data),
  advance: (gameId) => api.post(`/games/${gameId}/advance`),
  endGame: (gameId) => api.post(`/games/${gameId}/end`),
  results: (gameId) => api.get(`/games/${gameId}/results`),
  // Several statuses go as status=COMPLETED&status=EXPIRED (miczagami/cincin_backend#56), not status[]=
  history: (params) => api.get('/games/history', { params, paramsSerializer: { indexes: null } }),
};

export const bottleCache = {
  get: (bottleId) => api.get(`/bottles/${bottleId}/cache`),
};

export const offlineSync = {
  sync: (data) => api.post('/games/offline-sync', data),
};

// ═══════════════════════════════════════════
//  PHASE 3 ENDPOINTS
// ═══════════════════════════════════════════

// Cellar Club endpoints live in ./clubApi.js

// ═══════════════════════════════════════════
//  PHASE 4 ENDPOINTS — Palate Profile
//  Spec: Sections 6.1–6.6
// ═══════════════════════════════════════════

export const palate = {
  /** Full dashboard — Pro only, requires 3+ games */
  getProfile: (view = 'all_time') => api.get('/palate/profile', { params: { view } }),
  /** Unlock progress — visible to all users as conversion incentive */
  getProgress: () => api.get('/palate/progress'),
  /** Generate Palate Wrapped shareable card */
  generateWrapped: (data) => api.post('/palate/wrapped', data),
};

// ═══════════════════════════════════════════
//  PHASE 4 ENDPOINTS — Subscription (Stripe)
//  Spec: Sections 8.1, 8.2
// ═══════════════════════════════════════════

export const subscription = {
  /** Current subscription status */
  getStatus: () => api.get('/subscription/status'),
  /** Create Stripe checkout session */
  createCheckout: (data) => api.post('/subscription/checkout', data),
  /** Create billing portal session */
  createPortal: (data) => api.post('/subscription/portal', data),
  /** Cancel subscription at period end */
  cancel: () => api.post('/subscription/cancel'),
  /** Reactivate pending cancellation */
  reactivate: () => api.post('/subscription/reactivate'),
  /** Check trial eligibility */
  checkTrial: () => api.get('/subscription/trial'),
};

// ═══════════════════════════════════════════
//  PHASE 4 ENDPOINTS — Commerce (affiliate clicks + Discovery)
//  Spec: Sections 8.3, 8.4
// ═══════════════════════════════════════════

export const commerce = {
  /** Affiliate links for a specific bottle */
  getBottleLinks: (bottleId) => api.get(`/commerce/bottles/${bottleId}/links`),
  /** Track an affiliate click: { affiliateLinkId, source: 'cellar' | 'scan_confirm' | 'game_results' } */
  trackClick: (data) => api.post('/commerce/affiliate/click', data),
  /** Discovery feed — mixed sponsored + organic content */
  getFeed: (params) => api.get('/commerce/feed', { params }),
  /** Track sponsored tasting game start */
  trackSponsoredStart: (id) => api.post(`/commerce/sponsored/${id}/start`),
};

// ═══════════════════════════════════════════
//  CELLAR — the tab that was Buy (frontend#115, backend#97)
// ═══════════════════════════════════════════

export const cellar = {
  /** The player's whole Cellar: { bottles, total } */
  list: () => api.get('/cellar'),
  /** Save the player's rating (1–5 or null) and/or note (or null) for a bottle in their Cellar */
  save: (bottleId, changes) => api.put(`/cellar/${encodeURIComponent(bottleId)}`, changes),
  /** Put a bottle in the player's Cellar without playing it (a scan to look it up): { bottleId } */
  add: (bottleId) => api.post(`/cellar/${encodeURIComponent(bottleId)}`),
};

// ═══════════════════════════════════════════
//  CONSENTS (backend#40, frontend #73)
// ═══════════════════════════════════════════

export const consents = {
  /** The current version of each document and wording: { versions } */
  current: () => api.get('/consents/current'),
  /** Record a signed-in player's consents: { consents: [{ type, version, granted }], source } */
  give: (data) => api.post('/consents', data),
};

// ═══════════════════════════════════════════
//  PHASE 4 ENDPOINTS — Notifications
//  Spec: Sections 10.1–10.3
// ═══════════════════════════════════════════

export const notifications = {
  /** In-app notification centre (paginated) */
  list: (params) => api.get('/notifications', { params }),
  /** Mark single notification as read */
  markRead: (id) => api.patch(`/notifications/${id}/read`),
  /** Mark all notifications as read */
  markAllRead: () => api.post('/notifications/read-all'),
  /** Register push token (FCM/APNs) */
  registerPushToken: (data) => api.post('/notifications/push-token', data),
  /** Remove push token */
  removePushToken: (data) => api.delete('/notifications/push-token', { data }),
};

export default api;
