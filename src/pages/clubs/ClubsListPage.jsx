/**
 * ClubsListPage — Phase 3
 * Timeline ref: Week 11–13 (Cellar Club Core)
 * Spec ref: Section 5.1 (Overview), 5.3 (Membership)
 *
 * Main Cellar Clubs tab:
 * - List of user's clubs with season status, rank, days remaining
 * - Create new club / join club via code
 * - Free vs Pro membership limits (freeMaxCellarClubs from GET /api/app-config for Free, unlimited Pro — Appendix C)
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import useClubStore from '../../context/clubStore';
import useAuthStore from '../../context/authStore';
import useToast from '../../hooks/useToast';
import { ScreenHeader, Button, Card, Input, Pill, EmptyState } from '../../components/ui';
import { cleanJoinCode, joinCodeFromLink } from '../../utils/joinCode';
import { useAppSettings } from '../../context/appConfigStore';
import { freeClubLimitText } from '../../utils/appSettings';

function ordinalSuffix(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

export default function ClubsListPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isPro = user?.subscriptionTier === 'PRO';
  const { freeMaxCellarClubs } = useAppSettings();
  const { clubs, fetchMyClubs, joinClub, myClubWithInviteCode, isLoading, isJoining, error } = useClubStore();
  const toast = useToast();

  // An invite link (/clubs/join?code=…) opens the join form with its code filled in
  const [searchParams] = useSearchParams();
  const inviteCode = joinCodeFromLink(searchParams.get('code'));
  const [showJoin, setShowJoin] = useState(Boolean(inviteCode));
  const [joinCode, setJoinCode] = useState(inviteCode);
  // The same screen serves /clubs and /clubs/join, so follow the link when it changes (e.g. the Clubs tab)
  useEffect(() => { setShowJoin(Boolean(inviteCode)); setJoinCode(inviteCode); }, [inviteCode]);
  const [joinError, setJoinError] = useState(null);

  // An invite to a club the player is already in takes them to it, with no join
  const [checkingInvite, setCheckingInvite] = useState(Boolean(inviteCode));
  useEffect(() => {
    if (!inviteCode) { setCheckingInvite(false); return undefined; }
    let current = true; // React runs this twice in development: only the last run speaks
    setCheckingInvite(true);
    myClubWithInviteCode(inviteCode).then((club) => {
      if (!current) return;
      setCheckingInvite(false);
      if (club) {
        toast.info(`You're already in ${club.name}.`);
        navigate(`/clubs/${club.id}`, { replace: true });
      }
    });
    return () => { current = false; };
  }, [inviteCode, myClubWithInviteCode, navigate]);

  useEffect(() => { fetchMyClubs(); }, [fetchMyClubs]);

  const handleJoin = useCallback(async () => {
    if (!joinCode.trim()) return;
    setJoinError(null);
    const result = await joinClub(joinCode.trim().toUpperCase());
    if (result.success) { setShowJoin(false); setJoinCode(''); navigate(`/clubs/${result.data.id}`); }
    else { setJoinError(result.error); }
  }, [joinCode, joinClub, navigate]);

  const canCreateOrJoin = isPro || clubs.length < freeMaxCellarClubs;

  const getDaysRemaining = (endDate) => {
    if (!endDate) return null;
    const diff = Math.ceil((new Date(endDate) - new Date()) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 0;
  };

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-24">
      <ScreenHeader title="Cellar Clubs" subtitle="Your leagues & seasons" />

      <div className="flex gap-2 mt-4 mb-6">
        {canCreateOrJoin ? (
          <>
            <Button variant="primary" className="flex-1 tablet:flex-none tablet:!w-auto" onClick={() => navigate('/clubs/create')}>+ Create Club</Button>
            <Button variant="outline" className="flex-1 tablet:flex-none tablet:!w-auto tablet:px-7" onClick={() => setShowJoin(!showJoin)}>Join Club</Button>
          </>
        ) : (
          <Card className="w-full tablet:max-w-md text-center py-4">
            <p className="text-sm text-cin-muted">{freeClubLimitText(freeMaxCellarClubs)}</p>
            <button className="text-xs text-cin-gold mt-1" onClick={() => navigate('/subscription')}>Upgrade to Pro for unlimited →</button>
          </Card>
        )}
      </div>

      {showJoin && (
        <Card className="mb-6 tablet:max-w-md">
          <p className="text-xs text-cin-muted mb-2">Enter invite code</p>
          <div className="flex gap-2">
            <Input value={joinCode} onChange={(e) => setJoinCode(cleanJoinCode(e.target.value))} placeholder="e.g. A7K3M2" className="flex-1 uppercase tracking-widest text-center font-bold" autoFocus />
            <Button variant="primary" onClick={handleJoin} loading={isJoining || checkingInvite} disabled={joinCode.length < 6 || checkingInvite} className="!w-auto shrink-0">Join</Button>
          </div>
          {joinError && <p className="text-xs text-cin-red mt-2">{joinError}</p>}
        </Card>
      )}

      {isLoading ? (
        <div className="cin-grid-list">{[1, 2].map((i) => <div key={i} className="h-20 rounded-xl bg-cin-surface animate-pulse" />)}</div>
      ) : clubs.length === 0 ? (
        <EmptyState icon="🏆" title="No clubs yet" subtitle="Create a Cellar Club and invite your mates, or join one with an invite code." />
      ) : (
        <ul className="cin-grid-list" aria-label="Your clubs">
          {clubs.map((club) => {
            const daysLeft = getDaysRemaining(club.currentSeason?.endDate);
            return (
              <li key={club.id}>
              <button onClick={() => navigate(`/clubs/${club.id}`)} className="w-full h-full text-left">
                <Card className="h-full border-l-[3px] border-l-cin-gold">
                  <div className="flex justify-between items-start">
                    <div className="flex-1 min-w-0">
                      <p className="text-base font-bold text-cin-cream truncate">{club.name}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-xs text-cin-muted">{club.memberCount || '?'} members</span>
                        {club.currentSeason && (<><span className="text-xs text-cin-muted">·</span><span className="text-xs text-cin-muted">{club.currentSeason.name || 'Season 1'}</span></>)}
                        {daysLeft !== null && (<><span className="text-xs text-cin-muted">·</span><span className="text-xs text-cin-muted">{daysLeft === 0 ? 'Ending today' : `${daysLeft}d left`}</span></>)}
                      </div>
                    </div>
                    {club.myRank && <p className="text-xl font-black text-cin-gold ml-3">{club.myRank}{ordinalSuffix(club.myRank)}</p>}
                  </div>
                </Card>
              </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="text-xs text-cin-red text-center mt-4">{error}</p>}
    </div>
  );
}
