/**
 * Apple and Google sign-in in the browser. Each provider's own script gives the app an ID token,
 * which the backend verifies (POST /api/auth/social, cincin_backend socialAuthService.js).
 *
 * A provider is offered only when its build variable is set: VITE_GOOGLE_CLIENT_ID (the Google
 * OAuth web client ID) and VITE_APPLE_SERVICES_ID (the Apple Services ID). Both are public, and
 * each must also be in the backend's GOOGLE_CLIENT_IDS / APPLE_CLIENT_IDS, or the backend turns
 * the token away. The scripts load only on the pages that show the buttons.
 * build/contentSecurityPolicy.js allows their hosts in a build that sets the variable.
 */

export const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';
export const APPLE_SCRIPT = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';

// The longest display name the backend takes
const MAX_NAME = 50;

const googleClientId = () => import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const appleServicesId = () => import.meta.env.VITE_APPLE_SERVICES_ID || '';

/** Which providers this build offers: `{ apple, google }`. */
export function offeredProviders() {
  return { apple: Boolean(appleServicesId()), google: Boolean(googleClientId()) };
}

const scripts = new Map();

/** Loads the script at `src` once. A load that fails can be tried again. */
function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        scripts.delete(src);
        reject(new Error(`Couldn't load ${src}`));
      };
      document.head.appendChild(script);
    }));
  }
  return scripts.get(src);
}

// ─── Google ────────────────────────────────────────────────────────────────────────────────────
// Google's script gives an ID token only through its own button (or One Tap), so the app shows that
// button. Its callback is set once for the page: it hands the token to whichever button is showing.

let googleReady = false;
let onGoogleCredential = null;

/**
 * Draws Google's "Continue with Google" button into `element`, `width` pixels wide (200–400).
 * `onCredential(idToken)` runs when the player picks their account. Resolves once the button is
 * drawn; rejects when Google's script can't load. Returns a function that stops the callback.
 */
export async function renderGoogleButton(element, { width, onCredential }) {
  await loadScript(GOOGLE_SCRIPT);
  const { id } = window.google.accounts;
  if (!googleReady) {
    id.initialize({
      client_id: googleClientId(),
      callback: ({ credential }) => onGoogleCredential?.(credential),
      ux_mode: 'popup',
      auto_select: false,
    });
    googleReady = true;
  }
  onGoogleCredential = onCredential;
  id.renderButton(element, {
    type: 'standard',
    theme: 'filled_black',
    size: 'large',
    text: 'continue_with',
    shape: 'pill',
    logo_alignment: 'center',
    width: Math.max(200, Math.min(400, Math.round(width))),
  });
  return () => {
    if (onGoogleCredential === onCredential) onGoogleCredential = null;
  };
}

// ─── Apple ─────────────────────────────────────────────────────────────────────────────────────
// Apple's sign-in opens in a popup, which a browser allows only straight from the tap. So the
// script loads when the button shows (prepareApple), and signInWithApple opens the popup at once.

let appleReady = false;

// Errors Apple gives when the player closes the popup or cancels: not a failure
const APPLE_CANCELLED = new Set(['popup_closed_by_user', 'user_cancelled_authorize', 'user_trigger_new_signin_flow']);

/** Loads Apple's script and sets it up. Rejects when the script can't load. */
export async function prepareApple() {
  await loadScript(APPLE_SCRIPT);
  if (!appleReady) {
    window.AppleID.auth.init({
      clientId: appleServicesId(),
      scope: 'name email',
      // Must be one of the Services ID's Return URLs, exactly. With the popup, Apple sends the
      // answer back to this page rather than loading it.
      redirectURI: window.location.origin,
      usePopup: true,
    });
    appleReady = true;
  }
}

/**
 * The name Apple gives (on the player's first sign-in only, and outside the ID token), as a
 * display name the backend takes, or undefined.
 */
export function appleDisplayName(user) {
  const name = [user?.name?.firstName, user?.name?.lastName].map((part) => part?.trim()).filter(Boolean).join(' ');
  return name ? name.slice(0, MAX_NAME).trim() : undefined;
}

/**
 * Signs in with Apple, after prepareApple has resolved. Call it straight from the tap.
 * Resolves to `{ token, displayName }`, or null when the player cancels.
 */
export async function signInWithApple() {
  if (!appleReady) throw new Error('Apple sign-in is still loading. Please try again.');
  try {
    const { authorization, user } = await window.AppleID.auth.signIn();
    return { token: authorization.id_token, displayName: appleDisplayName(user) };
  } catch (err) {
    if (APPLE_CANCELLED.has(err?.error)) return null;
    throw new Error('Apple sign-in failed. Please try again.');
  }
}
