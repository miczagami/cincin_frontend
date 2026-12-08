/**
 * SeasonEndPage — Priority 4 (Updated)
 * Spec ref: Sections 5.5–5.6
 *
 * The season card is drawn by the shared card renderer (src/utils/cardCanvas.js, #44).
 *
 * Changes from Phase 3:
 * - handleEndSeason: toast on success/error
 * - handleNewSeason: toast on success ('New season started!') and error
 * - handleArchive: toast on success ('Club archived') and error
 * - handleShareResults: toast replaces inline shareStatus text
 * - All silent failures now surfaced
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useClubStore from '../../context/clubStore';
import useAuthStore from '../../context/authStore';
import useToast from '../../hooks/useToast';
import { ScreenHeader, Button, Card, Spinner } from '../../components/ui';
import { SHARE_URL } from '../../services/shareLinks';
import { seasonCard, seasonHeading, seasonShareText } from '../../utils/shareCards';
import { useCardImage } from '../../hooks/useCardImage';

const SEASON_TYPES = [
  { value: 'FIXED_DATE', label: 'Fixed End Date' },
  { value: 'FIXED_LENGTH', label: 'Fixed Length' },
  { value: 'ROLLING', label: 'Rolling' },
];

function SeasonConfigOverlay({ onConfirm, onClose }) {
  const [seasonType, setSeasonType] = useState('FIXED_LENGTH');
  const [lengthDays, setLengthDays] = useState(90);

  return (
    <div className="fixed inset-0 bg-cin-espresso/80 z-50 flex items-end pt-[env(safe-area-inset-top)]">
      <div className="w-full max-w-[min(480px,100%)] max-h-full overflow-y-auto overscroll-contain mx-auto bg-cin-surface rounded-t-2xl p-5 pb-[max(2rem,env(safe-area-inset-bottom))] border-t border-cin-border">
        <div className="w-10 h-1 bg-cin-border rounded mx-auto mb-5" />
        <h3 className="text-cin-cream font-semibold text-lg mb-4">New Season Settings</h3>

        <div className="space-y-2 mb-4">
          {SEASON_TYPES.map((t) => (
            <button
              key={t.value}
              onClick={() => setSeasonType(t.value)}
              className={`w-full text-left p-3 rounded-lg border text-sm transition-all
                ${seasonType === t.value
                  ? 'bg-cin-gold/15 border-cin-gold text-cin-gold'
                  : 'bg-cin-card border-cin-border text-cin-muted'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {seasonType === 'FIXED_LENGTH' && (
          <div className="mb-4">
            <p className="text-xs text-cin-muted mb-2">Season Length</p>
            <div className="flex gap-2 flex-wrap">
              {[30, 60, 90, 180].map((d) => (
                <button
                  key={d}
                  onClick={() => setLengthDays(d)}
                  className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all
                    ${lengthDays === d
                      ? 'bg-cin-gold text-cin-espresso'
                      : 'bg-cin-card border border-cin-border text-cin-muted'}`}
                >
                  {d} days
                </button>
              ))}
            </div>
          </div>
        )}

        <Button onClick={() => onConfirm({ seasonType, lengthDays })}>
          Start New Season
        </Button>
        <Button variant="outline" onClick={onClose} className="mt-2">
          Cancel
        </Button>
      </div>
    </div>
  );
}

export default function SeasonEndPage() {
  const navigate = useNavigate();
  // With a season in the path (a "season ended" link), this shows that season's results
  const { clubId, seasonId } = useParams();
  const user = useAuthStore((s) => s.user);
  const { activeClub, leaderboard, isLoading, loadClub, endSeason, startNewSeason, archiveClub, fetchSeasonResults } = useClubStore();
  const toast = useToast();

  const [phase, setPhase] = useState(seasonId ? 'loading' : 'confirm');
  const [seasonData, setSeasonData] = useState(null);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [showModifyConfig, setShowModifyConfig] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const isAdmin = activeClub?.role === 'ADMIN' || activeClub?.adminId === user?.id;

  useEffect(() => { if (activeClub?.id !== clubId) loadClub(clubId); }, [clubId, activeClub]);

  useEffect(() => {
    if (!seasonId) return undefined;
    let cancelled = false;
    fetchSeasonResults(clubId, seasonId).then((results) => {
      if (cancelled) return;
      if (!results) setPhase('missing');
      // A season still running has no results yet: the club screen shows it
      else if (results.season.status !== 'ENDED') navigate(`/clubs/${clubId}`, { replace: true });
      else { setSeasonData(results); setPhase('celebration'); }
    });
    return () => { cancelled = true; };
  }, [clubId, seasonId, fetchSeasonResults]);

  const handleEndSeason = async () => {
    const result = await endSeason(clubId);
    if (result.success) {
      setSeasonData(result.data);
      setPhase('celebration');
      toast.success('Season ended! Final standings are in.');
    } else {
      toast.error(result.error || 'Failed to end season.');
    }
  };

  // The season these results are for: the one just ended here, or the one a link named
  const shownSeason = seasonData?.season;
  // What's next is the admin's call only while this was the club's last season: none newer is
  // running. Judged on this club, once loaded (the store can still hold another).
  const canChooseNext = activeClub?.id === clubId && isAdmin && shownSeason?.status === 'ENDED'
    && (!activeClub.currentSeason || activeClub.currentSeason.id === shownSeason.id);

  const handleNewSeason = async (config) => {
    const data = config || {
      seasonType: shownSeason?.seasonType || 'FIXED_LENGTH',
      lengthDays: shownSeason?.lengthDays ?? 90,
    };
    const result = await startNewSeason(clubId, data);
    if (result.success) {
      toast.success('New season started!');
      navigate(`/clubs/${clubId}`);
    } else {
      toast.error(result.error || 'Failed to start new season.');
    }
  };

  const handleModifiedSeason = (config) => {
    setShowModifyConfig(false);
    handleNewSeason(config);
  };

  const handleArchive = async () => {
    const result = await archiveClub(clubId);
    if (result.success) {
      toast.info(`${activeClub?.name} has been archived.`);
      navigate('/clubs');
    } else {
      toast.error(result.error || 'Failed to archive club.');
    }
  };

  // The season card (#44), drawn once the results and this club's name are in, so a tap on Share
  // has it ready
  const clubName = activeClub?.id === clubId ? activeClub.name : null;
  const cardSeason = useMemo(() => (phase === 'celebration' && clubName && seasonData
    ? { clubName, season: seasonData.season, leaderboard: seasonData.leaderboard || [], awards: seasonData.awards || [] }
    : null), [phase, seasonData, clubName]);
  const card = useMemo(() => (cardSeason ? seasonCard(cardSeason) : null), [cardSeason]);
  const { ready: cardReady, share } = useCardImage(card);

  const handleShareResults = useCallback(async () => {
    if (!cardReady || !cardSeason) return;
    setIsSharing(true);
    try {
      const outcome = await share({
        fileName: 'cincin-season-results.png',
        title: `${cardSeason.clubName} Season Results`,
        text: seasonShareText(cardSeason),
        link: SHARE_URL,
      });
      if (outcome === 'shared') toast.success('Season results shared!');
      if (outcome === 'copied') toast.success('Link copied to clipboard!');
    } catch (err) {
      toast.error('Share failed. Try again.');
    } finally {
      setIsSharing(false);
    }
  }, [cardReady, share, cardSeason, toast]);

  // Phase: confirm end
  if (phase === 'confirm') {
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
        <ScreenHeader title="End Season" back="Club" onBack={() => navigate(`/clubs/${clubId}`)} />
        <Card className="mt-4">
          <h3 className="text-cin-cream font-semibold text-lg mb-2">End Current Season?</h3>
          <p className="text-cin-muted text-sm mb-4">
            This will finalise standings, generate awards, and notify all members.
            This action cannot be undone.
          </p>
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={() => navigate(`/clubs/${clubId}`)}>Cancel</Button>
            <Button variant="primary" className="flex-1" onClick={handleEndSeason} disabled={isLoading}>
              {isLoading ? 'Ending…' : 'End Season'}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (phase === 'loading') {
    return <div className="min-h-full bg-cin-espresso flex items-center justify-center"><Spinner size={32} /></div>;
  }

  if (phase === 'missing') {
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
        <ScreenHeader title="Season Results" back="Club" onBack={() => navigate(`/clubs/${clubId}`)} />
        <Card className="mt-6 text-center">
          <p className="text-sm text-cin-muted">We couldn't find that season's results.</p>
          <Button variant="primary" className="w-full mt-4" onClick={() => navigate(`/clubs/${clubId}`)}>Back to Club</Button>
        </Card>
      </div>
    );
  }

  // Phase: celebration (after season ended, show results)
  if (phase === 'celebration') {
    const lb = seasonData?.leaderboard || leaderboard;
    return (
      <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
        <ScreenHeader
          title="Season Complete! 🏆"
          // The season as its card heads it, so the two agree
          subtitle={[clubName, shownSeason && seasonHeading(shownSeason)].filter(Boolean).join(' · ')}
          back="Club"
          onBack={() => navigate(`/clubs/${clubId}`)}
        />

        {/* Awards */}
        {seasonData?.awards?.length > 0 && (
          <Card className="mt-4">
            <h3 className="text-cin-cream font-semibold mb-3">Awards</h3>
            {seasonData.awards.map((award, i) => (
              <div key={i} className="flex items-center gap-3 py-2 border-b border-cin-border last:border-0">
                <span className="text-xl">{award.emoji || '🏅'}</span>
                <div>
                  <p className="text-sm font-semibold text-cin-cream">{award.label}</p>
                  <p className="text-xs text-cin-muted">{award.winnerName}</p>
                </div>
              </div>
            ))}
          </Card>
        )}

        {/* Final standings */}
        <Card className="mt-4">
          <h3 className="text-cin-cream font-semibold mb-3">Final Standings</h3>
          {lb.map((e, i) => (
            <div key={e.userId || i} className="flex items-center gap-3 py-2 border-b border-cin-border last:border-0">
              <span className={`w-6 text-sm font-bold ${i === 0 ? 'text-cin-gold' : 'text-cin-muted'}`}>{i + 1}</span>
              <p className="flex-1 text-cin-cream text-sm">{e.displayName}</p>
              <span className="text-cin-cream font-bold">{e.totalScore}</span>
            </div>
          ))}
        </Card>

        <Button
          variant="outline"
          className="w-full mt-4"
          onClick={handleShareResults}
          disabled={isSharing || !cardReady}
        >
          {isSharing ? 'Sharing…' : 'Share Results as Image'}
        </Button>

        {canChooseNext ? (
          <Button variant="primary" className="w-full mt-3" onClick={() => setPhase('decision')}>
            What's Next?
          </Button>
        ) : (
          <Button variant="primary" className="w-full mt-3" onClick={() => navigate(`/clubs/${clubId}`)}>
            Back to Club
          </Button>
        )}
      </div>
    );
  }

  // Phase: decision (admin chooses next action)
  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      <ScreenHeader title="What's Next?" back="Results" onBack={() => setPhase('celebration')} />

      <Card className="mb-4 cursor-pointer hover:border-cin-gold/40" onClick={() => handleNewSeason()}>
        <div className="flex items-start gap-3">
          <span className="text-2xl">🔄</span>
          <div>
            <h3 className="text-cin-cream font-semibold">New Season (Same Settings)</h3>
            <p className="text-cin-muted text-sm mt-1">Start fresh with the same rules.</p>
          </div>
        </div>
      </Card>

      <Card className="mb-4 cursor-pointer hover:border-cin-gold/40" onClick={() => setShowModifyConfig(true)}>
        <div className="flex items-start gap-3">
          <span className="text-2xl">⚙️</span>
          <div>
            <h3 className="text-cin-cream font-semibold">New Season (Modified)</h3>
            <p className="text-cin-muted text-sm mt-1">Change season type, length, or settings.</p>
          </div>
        </div>
      </Card>

      <Card className="mb-4 cursor-pointer hover:border-cin-red/40" onClick={() => setShowArchiveConfirm(true)}>
        <div className="flex items-start gap-3">
          <span className="text-2xl">📦</span>
          <div>
            <h3 className="text-cin-cream font-semibold">Archive Club</h3>
            <p className="text-cin-muted text-sm mt-1">No new season. Club becomes read-only.</p>
          </div>
        </div>
      </Card>

      {/* Archive confirm */}
      {showArchiveConfirm && (
        <div className="fixed inset-0 bg-cin-espresso/80 z-50 flex items-end pt-[env(safe-area-inset-top)]">
          <div className="w-full max-w-[min(480px,100%)] max-h-full overflow-y-auto overscroll-contain mx-auto bg-cin-surface rounded-t-2xl p-5 pb-[max(2rem,env(safe-area-inset-bottom))] border-t border-cin-border">
            <h3 className="text-cin-cream font-semibold text-lg mb-2">Archive {activeClub?.name}?</h3>
            <p className="text-cin-muted text-sm mb-4">
              The club will become read-only. Members can view history but no new games can be added.
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowArchiveConfirm(false)}>Cancel</Button>
              <Button variant="primary" className="flex-1 !bg-cin-red" onClick={handleArchive}>Archive</Button>
            </div>
          </div>
        </div>
      )}

      {/* Season config overlay */}
      {showModifyConfig && (
        <SeasonConfigOverlay onConfirm={handleModifiedSeason} onClose={() => setShowModifyConfig(false)} />
      )}
    </div>
  );
}
