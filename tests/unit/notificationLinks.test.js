// Unit tests: npm run test:unit
// Tapping a notification, in the app's list or as a push, opens the screen its push links to (#49)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notificationAppPath } from '../../src/utils/notificationLinks.js';

test('a notification opens the app path the backend stored with it', () => {
  assert.equal(notificationAppPath('quarterly_summary', { appPath: '/palate/wrapped' }), '/palate/wrapped');
});

test("a stored path that would leave the app is not followed: the notification opens its type's screen", () => {
  for (const appPath of ['https://phish.example/clubs/club-1', '//phish.example/clubs', '/\\phish.example/clubs', '/\t/phish.example', 'javascript:alert(1)', 'clubs/club-1', ['/clubs/club-1'], 42]) {
    assert.equal(notificationAppPath('payment_failed', { appPath }), '/subscription', `stored path ${JSON.stringify(appPath)}`);
  }
});

// Every notification the backend creates, with the data it stores, and the path its push links to
// (cincin_backend services/notificationService.js buildDeepLink)
const SENT = [
  ['monthly_palate_wrapped', { month: 10, year: 2026 }, '/palate/wrapped'],
  ['quarterly_summary', { periodStart: '2026-07-01T00:00:00.000Z', periodEnd: '2026-09-30T00:00:00.000Z' }, '/notifications'],
  ['weekly_standings', { clubId: 'club-1', seasonId: 's-1' }, '/clubs/club-1'],
  ['season_ending', { clubId: 'club-1', seasonId: 's-1', daysRemaining: 7 }, '/clubs/club-1'],
  ['payment_failed', { action: 'update_payment' }, '/subscription'],
  ['club_membership_reduced', { clubsRemoved: 2 }, '/notifications'],
  ['club_member_joined', { clubId: 'club-1' }, '/clubs/club-1'],
  ['club_handed_to_you', { clubId: 'club-1' }, '/clubs/club-1'],
  ['club_removed', { clubId: 'club-1' }, '/notifications'],
  ['club_game_submitted', { clubId: 'club-1', gameId: 'g-1' }, '/clubs/club-1'],
  ['club_game_approved', { clubId: 'club-1', gameId: 'g-1' }, '/clubs/club-1'],
  ['season_ended', { clubId: 'club-1', seasonId: 's-1' }, '/clubs/club-1/season-end/s-1'],
  ['club_game_open', { clubId: 'club-1', gameId: 'g-1', gameCode: 'ABC123' }, '/game/join?code=ABC123'],
];

for (const [type, data, path] of SENT) {
  test(`a ${type} notification stored before it carried its app path opens ${path}, as its push does`, () => {
    assert.equal(notificationAppPath(type, data), path);
  });
}

// Types the backend links (buildDeepLink) though nothing sends them today
const LINKED = [
  ['game_invite', { gameCode: 'ABC123' }, '/game/join?code=ABC123'],
  ['game_invite', {}, '/game/join'],
  ['club_game_rejected', { clubId: 'club-1' }, '/clubs/club-1'],
  ['club_approval', { clubId: 'club-1' }, '/clubs/club-1'],
  ['palate_updated', {}, '/palate/profile'],
];

for (const [type, data, path] of LINKED) {
  test(`a ${type} notification with ${JSON.stringify(data)} opens ${path}, as its push does`, () => {
    assert.equal(notificationAppPath(type, data), path);
  });
}

test('without the IDs its screen needs, a club notification opens the clubs, and a season-ended one its club', () => {
  assert.equal(notificationAppPath('club_member_joined', {}), '/clubs');
  assert.equal(notificationAppPath('season_ended', { clubId: 'club-1' }), '/clubs/club-1');
});

test('IDs and codes are encoded into the path, so they cannot change which screen it is', () => {
  assert.equal(notificationAppPath('season_ended', { clubId: 'a/b c', seasonId: 's/1' }), '/clubs/a%2Fb%20c/season-end/s%2F1');
  assert.equal(notificationAppPath('club_member_joined', { clubId: '../settings' }), '/clubs/..%2Fsettings');
  assert.equal(notificationAppPath('game_invite', { gameCode: 'A&B' }), '/game/join?code=A%26B');
});

test("a notification with no data opens its type's screen", () => {
  assert.equal(notificationAppPath('payment_failed', null), '/subscription');
  assert.equal(notificationAppPath('club_member_joined', null), '/clubs');
});
