/**
 * Where tapping a notification takes the player, in the app's notification list and on a push
 * (sw.js) alike: the screen its push links to.
 *
 * The backend stores that path with each notification it creates (data.appPath, from
 * cincin_backend services/appLinks.js, which tests/e2e/links.spec.js opens path by path), so
 * the app need not know each type's screen. Notifications stored before it did, and pushes
 * without it, open their type's screen as the backend's buildDeepLink picks it.
 */

/** The app's notification list, which a notification with no screen of its own opens. */
export const NOTIFICATIONS_PATH = '/notifications';

/** The app path a notification of `type`, carrying `data`, opens. */
export function notificationAppPath(type, data) {
  const { appPath } = data || {};
  return isAppPath(appPath) ? appPath : pathForType(type, data || {});
}

// One path on the app, as the backend stores it ("/clubs/club-1"). Nothing else is followed: a
// URL, or a path a browser reads as another site's ("//host", "/\host", or either with a tab or
// newline in it, which URLs drop).
function isAppPath(path) {
  return typeof path === 'string' && /^\/(?![/\\])/.test(path) && !/\s/.test(path);
}

const enc = encodeURIComponent;

function pathForType(type, data) {
  switch (type) {
    case 'game_invite':
    case 'club_game_open': // a game opened for the player's club: joined before its lobby closes
      return data.gameCode ? `/game/join?code=${enc(data.gameCode)}` : '/game/join';
    case 'season_ended': // that season's final standings and awards
      if (data.clubId && data.seasonId) return `/clubs/${enc(data.clubId)}/season-end/${enc(data.seasonId)}`;
      // without a season, its club
    case 'club_game_submitted': // eslint-disable-line no-fallthrough
    case 'club_game_approved':
    case 'club_game_rejected':
    case 'club_member_joined':
    case 'club_handed_to_you': // the club the player now runs
    case 'club_approval':
    case 'weekly_standings':
    case 'season_ending': // the club screen shows the season that is ending
      return data.clubId ? `/clubs/${enc(data.clubId)}` : '/clubs';
    case 'palate_updated':
      return '/palate/profile';
    case 'monthly_palate_wrapped':
      return '/palate/wrapped';
    case 'payment_failed':
      return '/subscription';
    default:
      return NOTIFICATIONS_PATH;
  }
}
