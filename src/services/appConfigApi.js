/**
 * GET /api/app-config (no sign-in): the settings staff set for players (context/appConfigStore.js).
 * A plain fetch rather than the API client: the call needs no session, and is open while the API
 * is down for maintenance, which is how the app sees maintenance end.
 */
import { API_BASE_URL } from './apiBaseUrl';

/**
 * The settings the API serves. `fresh` skips the browser's cached copy (the API lets it keep one
 * for a minute). Rejects when the API can't be reached or doesn't answer with them.
 */
export async function fetchAppConfig({ fresh = false } = {}) {
  const response = await fetch(`${API_BASE_URL}/app-config`, {
    headers: { Accept: 'application/json' },
    cache: fresh ? 'no-store' : 'default',
  });
  if (!response.ok) throw new Error(`app-config answered ${response.status}`);
  return (await response.json())?.settings;
}
