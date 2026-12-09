import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, ScanLine, ChevronRight, Search, KeyRound } from 'lucide-react';
import { Button, Card, Pill } from '../../components/ui';
import FocusTrap from '../../components/ui/FocusTrap';
import useAuthStore from '../../context/authStore';
import Logo from '../../components/brand/Logo';
import { commerce, games } from '../../services/api';
import clubApi from '../../services/clubApi';
import useToast from '../../hooks/useToast';
import { dismissRefusedGame, getRefusedGames, onOfflineGameRefused } from '../../utils/offlineGame';
import OfflineGameInProgress from '../game/OfflineGameInProgress';
import GameHistoryCard from '../game/GameHistoryCard';
import { inRecentGames } from '../../utils/gameStatus';
import { useAppSettings } from '../../context/appConfigStore';
import { freeScansLeft } from '../../utils/appSettings';
import { daysRemaining, homeClub, ordinal } from '../../utils/homeClub';

/** How many discovery-feed items Home previews; the rest are on /discover. */
const DISCOVER_PREVIEW = 2;
/** How many of the player's latest finished games Home lists. */
const RECENT_GAMES = 3;
/** History also holds games still in the lobby or in play, so read a few more than are listed. */
const HISTORY_PAGE = 10;

export default function HomePage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const isPro = user?.subscriptionTier === 'PRO';
  const { freeMonthlyScans } = useAppSettings();
  const toast = useToast();
  const [discoverItems, setDiscoverItems] = useState(null); // null until the feed answers

  useEffect(() => {
    let live = true;
    // Read a full page (the API's default): it places sponsored tastings only every 4th item,
    // so a short page could leave them out. The preview leads with at most one sponsored
    // tasting, then fills with organic items; the rest are on /discover.
    commerce.getFeed()
      .then((data) => {
        const sponsored = data.items.filter((i) => i.isSponsored).slice(0, 1);
        const preview = [...sponsored, ...data.items.filter((i) => !i.isSponsored)];
        if (live) setDiscoverItems(preview.slice(0, DISCOVER_PREVIEW));
      })
      .catch(() => { if (live) setDiscoverItems([]); });
    return () => { live = false; };
  }, []);

  // The player's own Cellar Club: undefined while loading, null when they're in none. Hidden
  // if the list can't be read, rather than showing a club they may not be in.
  const [club, setClub] = useState(undefined);
  const [clubFailed, setClubFailed] = useState(false);

  useEffect(() => {
    let live = true;
    clubApi.listMyClubs()
      .then((clubs) => { if (live) setClub(homeClub(clubs)); })
      .catch(() => { if (live) setClubFailed(true); });
    return () => { live = false; };
  }, []);

  // Game history is Pro-only: for free players (403) and players with no games, the section hides
  const [recentGames, setRecentGames] = useState([]);

  useEffect(() => {
    let live = true;
    games.history({ limit: HISTORY_PAGE })
      .then((history) => {
        const finished = history.filter((g) => inRecentGames(g.status));
        if (live) setRecentGames(finished.slice(0, RECENT_GAMES));
      })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  // Games the player played offline that the server refused (#68): they never sync, so they are
  // listed here rather than in Recent Games. Read again each time a sync, under way while Home is
  // open, has the server refuse one.
  const [notSynced, setNotSynced] = useState([]);

  useEffect(() => {
    if (!user?.id) return undefined;
    let live = true;
    const load = () => getRefusedGames(user.id)
      .then((refused) => { if (live) setNotSynced(refused.sort((a, b) => b.createdAt - a.createdAt)); })
      .catch(() => {});
    load();
    const stopListening = onOfflineGameRefused(load);
    return () => { live = false; stopListening(); };
  }, [user?.id]);

  // The game not synced the player asked to dismiss, while they confirm it: removed, it is gone for good
  const [dismissing, setDismissing] = useState(null);
  // Stable, so the focus trap isn't set up afresh (focus leaving the dialog and coming back) each
  // time Home renders while it is open: a list loading, say
  const keepGame = useCallback(() => setDismissing(null), []);

  const dismiss = () => {
    const { localId } = dismissing;
    setDismissing(null);
    dismissRefusedGame(localId)
      .then(() => {
        setNotSynced((refused) => refused.filter((g) => g.localId !== localId));
        setDismissed(true);
      })
      .catch(() => toast.error(t('home.dismissFailed'))); // not removed: the game stays listed
  };

  // The Dismiss button the confirmation returned focus to goes with its game, which would leave focus
  // on the page's body. So once a game is dismissed focus moves to the list's heading or, the last
  // one gone and the list with it, to Home's own heading.
  const [dismissed, setDismissed] = useState(false);
  const homeHeading = useRef(null);
  const notSyncedHeading = useRef(null);

  useEffect(() => {
    if (!dismissed) return;
    setDismissed(false);
    (notSyncedHeading.current || homeHeading.current)?.focus();
  }, [dismissed]);

  return (
    <div className="animate-fade-in">
      {/* The logo, the bell, then the welcome below them. On a desktop the sidebar carries the
          logo (the h1 stays for screen readers and focus), so the welcome takes its place */}
      <div className="px-gutter pt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
        <h1 ref={homeHeading} tabIndex={-1} className="m-0 col-start-1 row-start-1 focus:outline-none desktop:sr-only"><Logo variant="horizontal" height={30} /></h1>
        <button onClick={() => navigate('/notifications')} aria-label="Notifications" className="col-start-2 row-start-1 relative w-11 h-11 rounded-full bg-cin-card border border-cin-border flex items-center justify-center">
          <Bell className="w-4 h-4 text-cin-text" />
          <div className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-cin-red border-2 border-cin-espresso" />
        </button>
        {user && (
          <p className="col-span-2 row-start-2 mt-2 desktop:col-span-1 desktop:row-start-1 desktop:mt-0 text-sm desktop:text-headline desktop:font-display desktop:font-bold text-cin-muted font-body cin-wrap">
            Welcome back, <span className="text-cin-cream font-semibold desktop:font-bold">{user.displayName || 'taster'}</span>
          </p>
        )}
      </div>

      {/* On a desktop, two columns: playing on the left (scan, join, your games), your club and
          Discover on the right. One column below, in this order */}
      <div className="desktop:grid desktop:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] desktop:items-start">
      <div className="min-w-0">
      <div className="px-gutter mt-5">
        <Card interactive gradient="hero" className="text-center py-7 px-5 border-cin-gold/20" onClick={() => navigate('/scan')}>
          <div className="flex justify-center mb-3">
            <div className="w-16 h-16 rounded-full bg-cin-gold/10 flex items-center justify-center">
              <ScanLine className="w-7 h-7 text-cin-gold" />
            </div>
          </div>
          <div className="text-lg font-display font-extrabold text-cin-cream">{t('home.scanBottle')}</div>
          <div className="text-sm text-cin-text font-body mt-1">{t('home.scanSubtitle')}</div>
          {/* Pro players scan without a limit */}
          {user && !isPro && (
            <Pill color="gold" className="mt-3">
              {t('home.scansRemaining', { count: freeScansLeft(user, freeMonthlyScans), total: freeMonthlyScans })}
              {/* Extra scans staff granted: used once the month's free scans run out, and kept until used */}
              {user.bonusScans > 0 && ` ${t('home.extraScans', { count: user.bonusScans })}`}
            </Pill>
          )}
        </Card>
      </div>

      {/* Someone else's game: one listed open to join (miczagami/cincin_backend#78), or one by its code */}
      <nav aria-label={t('home.joinAGame')} className="px-gutter mt-3 grid grid-cols-2 gap-3">
        <HomeAction to="/game/open" icon={Search} title={t('home.findGame')} subtitle={t('home.findGameSubtitle')} />
        <HomeAction to="/game/join" icon={KeyRound} title={t('home.joinWithCode')} subtitle={t('home.joinWithCodeSubtitle')} />
      </nav>

      {/* An offline game left in progress (#74): game setup, where it is played, resumes it */}
      <OfflineGameInProgress
        hostId={user?.id}
        onResume={() => navigate('/game/setup', { state: { resumeOfflineGame: true } })}
        className="px-gutter mt-6"
      />

      {recentGames.length > 0 && (
        <section aria-labelledby="home-recent-games" className="px-gutter mt-6">
          <div className="flex justify-between items-center mb-3">
            <h2 id="home-recent-games" className="text-base font-display font-bold text-cin-cream">{t('home.recentGames')}</h2>
            {/* Every game, a page at a time (#80) */}
            <Link to="/game/history" aria-label={t('home.seeAllGames')} className="min-h-[44px] -my-3 text-xs text-cin-gold font-body flex items-center gap-0.5">{t('home.seeAll')} <ChevronRight className="w-3 h-3" /></Link>
          </div>
          <ul className="cin-grid-list">
            {recentGames.map((g) => (
              <li key={g.gameId}>
                <GameHistoryCard game={g} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {notSynced.length > 0 && (
        <section aria-labelledby="home-not-synced" className="px-gutter mt-6">
          <h2 id="home-not-synced" ref={notSyncedHeading} tabIndex={-1} className="text-base font-display font-bold text-cin-cream focus:outline-none">{t('home.notSynced')}</h2>
          <p className="text-xs text-cin-muted font-body mt-1 mb-3">{t('home.notSyncedHint')}</p>
          <ul>
            {notSynced.map((g) => (
              <li key={g.localId}>
                <Card className="mb-2 flex justify-between items-center">
                  <div>
                    <div className="text-sm font-semibold text-cin-cream font-body">{g.bottleName}</div>
                    <div className="text-xs text-cin-muted font-body mt-0.5">{new Date(g.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Pill color="red">{t('home.notSynced')}</Pill>
                    <button
                      type="button"
                      aria-label={t('home.dismissGame', { bottle: g.bottleName })}
                      className="min-h-[44px] px-1 text-xs text-cin-muted font-body underline"
                      onClick={() => setDismissing(g)}
                    >
                      {t('home.dismiss')}
                    </button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      {dismissing && (
        <FocusTrap active onEscape={keepGame}>
          <div className="fixed inset-0 bg-cin-espresso/80 cin-overlay-center z-50 cin-overlay-pad" role="dialog" aria-modal="true" aria-labelledby="home-dismiss-title">
            <Card className="w-full max-w-sm">
              <h3 id="home-dismiss-title" className="text-cin-cream font-semibold text-lg mb-2">{t('home.dismissTitle')}</h3>
              <p className="text-cin-muted text-sm mb-4">{t('home.dismissBody')}</p>
              {/* Cancel first, so it has the focus: removing the game can't be undone */}
              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={keepGame}>{t('common.cancel')}</Button>
                <Button variant="primary" className="flex-1 !bg-cin-red" onClick={dismiss}>{t('home.dismissConfirm')}</Button>
              </div>
            </Card>
          </div>
        </FocusTrap>
      )}

      </div>
      <div className="min-w-0">
      {!clubFailed && club !== undefined && (
        <section aria-labelledby="home-my-club" className="px-gutter mt-6">
          <h2 id="home-my-club" className="text-base font-display font-bold text-cin-cream mb-3">{t('home.myCellarClub')}</h2>
          {club ? <MyClubCard club={club} /> : (
            <Link to="/clubs" className="block">
              <Card interactive className="border-l-[3px] border-l-cin-gold">
                <div className="text-sm font-bold text-cin-cream font-body">{t('home.noClubTitle')}</div>
                <div className="text-xs text-cin-muted font-body mt-0.5">{t('home.noClubBody')}</div>
              </Card>
            </Link>
          )}
        </section>
      )}

      <section aria-labelledby="home-discover" className="px-gutter mt-6 mb-4">
        <div className="flex justify-between items-center mb-3">
          <h2 id="home-discover" className="text-base font-display font-bold text-cin-cream">{t('home.discover')}</h2>
          <Link to="/discover" className="min-h-[44px] -my-3 text-xs text-cin-gold font-body flex items-center gap-0.5">{t('home.browse')} <ChevronRight className="w-3 h-3" /></Link>
        </div>
        {discoverItems?.length === 0 && (
          <p className="text-sm text-cin-muted font-body">{t('home.discoverEmpty')}</p>
        )}
        {/* Only the item's own title and subtitle: never the brand's badge text or a points
            offer, which the alcohol-marketing code warns against (ABAC copy audit) */}
        {discoverItems?.map((item) => (
          <Card key={item.id} gradient={item.isSponsored ? 'sponsor' : undefined} className={`mb-2 ${item.isSponsored ? 'border-cin-orange/20' : ''}`}>
            {item.isSponsored && <Pill color="orange" className="mb-2">{t('home.sponsored')}</Pill>}
            <div className="text-sm font-bold text-cin-cream font-body cin-wrap">{item.title}</div>
            {item.subtitle && <div className="text-xs text-cin-text font-body mt-1 cin-wrap">{item.subtitle}</div>}
          </Card>
        ))}
      </section>
      </div>
      </div>
    </div>
  );
}

/** The player's club, its season and, once they have an approved game in it, where they stand. */
function MyClubCard({ club }) {
  const { t } = useTranslation();
  const season = club.currentSeason;
  const daysLeft = daysRemaining(season?.endDate);
  const details = [
    season?.name,
    daysLeft === null ? null : (daysLeft === 0 ? t('home.clubEndingToday') : t('home.clubDaysLeft', { count: daysLeft })),
  ].filter(Boolean);
  if (!season) details.push(t('home.clubMembers', { count: club.memberCount }));
  return (
    <Link to={`/clubs/${club.id}`} className="block">
      <Card interactive className="border-l-[3px] border-l-cin-gold">
        <div className="flex justify-between items-center gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-cin-cream font-body truncate">{club.name}</div>
            {details.length > 0 && <div className="text-xs text-cin-muted font-body mt-0.5">{details.join(' · ')}</div>}
          </div>
          {season && club.myRank > 0 && (
            <div className="text-right shrink-0">
              <div className="text-base font-display font-extrabold text-cin-gold">{ordinal(club.myRank)}</div>
              {club.rankedPlayers > 0 && <div className="text-[11px] text-cin-muted font-body">{t('home.clubRankOf', { count: club.rankedPlayers })}</div>}
            </div>
          )}
        </div>
      </Card>
    </Link>
  );
}

function HomeAction({ to, icon: Icon, title, subtitle }) {
  return (
    <Link to={to} className="cin-card-interactive flex items-center gap-3 p-3">
      <div className="w-9 h-9 rounded-full bg-cin-gold/10 flex items-center justify-center flex-shrink-0">
        <Icon className="w-4 h-4 text-cin-gold" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <div className="text-sm font-bold text-cin-cream font-body truncate">{title}</div>
        <div className="text-[11px] text-cin-muted font-body truncate">{subtitle}</div>
      </div>
    </Link>
  );
}
