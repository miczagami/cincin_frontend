/**
 * Signs in the seeded host over the API and makes the games, club and season the routes need,
 * then writes them, with the session, to test-results/viewport-fixtures.json for the tests.
 * Also empties test-results/viewports/, so the screenshot grid holds only this run.
 */
import fs from 'node:fs';
import { API, FIXTURES_FILE, SHOTS_DIR } from './paths.js';
import { BOTTLE_ID, PASSWORD } from '../e2e/helpers.js';

async function call(method, path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

export default async function globalSetup() {
  fs.rmSync(SHOTS_DIR, { recursive: true, force: true });
  fs.mkdirSync(SHOTS_DIR, { recursive: true });

  const { accessToken, refreshToken } = await call('POST', '/auth/login', { email: 'host@test.com', password: PASSWORD });
  const as = (method, path, body) => call(method, path, body, accessToken);

  const newGame = () => as('POST', '/games', { bottleId: BOTTLE_ID, multiplayerType: 'PASS_THE_PHONE', guestPlayerNames: ['Guesty'] });

  const lobby = await newGame();
  const play = await newGame();
  await as('POST', `/games/${play.id}/start`);
  const results = await newGame();
  await as('POST', `/games/${results.id}/start`);
  await as('POST', `/games/${results.id}/guess`, { guessText: 'vanilla' }).catch(() => {});
  await as('POST', `/games/${results.id}/end`);

  const clubs = await as('GET', '/clubs');
  const club = (clubs.clubs ?? clubs)[0];
  const ended = await as('POST', '/clubs', { name: `Viewport Club ${Date.now()}`, seasonType: 'ROLLING' });
  const [season] = ended.seasons;
  await as('POST', `/clubs/${ended.id}/seasons/${season.id}/end`);

  fs.writeFileSync(FIXTURES_FILE, JSON.stringify({
    accessToken,
    refreshToken,
    lobbyGameId: lobby.id,
    playGameId: play.id,
    resultsGameId: results.id,
    clubId: club.id,
    endedClubId: ended.id,
    endedSeasonId: season.id,
  }, null, 2));
}
