/**
 * Onfido's Web SDK (Onfido is now part of Entrust), for a player who must prove their age with an
 * ID check (backend docs/adr/0001-self-declared-age-gate.md). Only the document step: the backend
 * asks Onfido for a document report, with no selfie.
 *
 * The onfido-sdk-ui package is a small loader: Onfido.init imports the SDK itself from
 * https://sdk.onfido.com at run time, and that SDK runs in this page. It is pinned to the
 * package's own version, so the code that runs is the version in package-lock.json, and an
 * upgrade is a reviewed change of the package, not whatever Onfido serves that day. Its hosts are
 * allowed by build/contentSecurityPolicy.js.
 *
 * The SDK token only works on the backend's APP_URL pages, so the e2e tests answer
 * https://sdk.onfido.com with a stand-in SDK (tests/e2e/idCheck.js).
 */
import onfidoPackage from 'onfido-sdk-ui/package.json';

export const ONFIDO_SDK_VERSION = onfidoPackage.version;

/**
 * Mount the ID check in `container` with the SDK token from POST /auth/age-verify/initiate.
 * `onComplete` fires once the player's ID is captured and uploaded, `onError` if the SDK fails
 * (or can't load), `onUserExit` if the player leaves it. Resolves to a handle whose tearDown()
 * (a promise) removes the SDK from the page.
 *
 * `countryCode` (AU, NZ, GB, US) is the default for the phone number the SDK asks for if the player
 * moves to their phone to take the photo.
 */
export async function mountIdCheck({ token, container, countryCode, onComplete, onError, onUserExit }) {
  const { Onfido } = await import('onfido-sdk-ui');
  return Onfido.init({
    token,
    containerEl: container,
    version: ONFIDO_SDK_VERSION,
    steps: ['document'],
    smsNumberCountryCode: countryCode,
    showExitButton: true,
    onComplete,
    onError,
    onUserExit,
  });
}
