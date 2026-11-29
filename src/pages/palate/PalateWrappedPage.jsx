/**
 * PalateWrappedPage: generate and share a Palate Wrapped card (Section 6.6).
 *
 * The card is drawn in the browser by the shared card renderer (src/utils/cardCanvas.js, #44) at
 * 1080×1920, and shared as a PNG where the browser can share files, or as a link otherwise.
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import usePalateStore from '../../context/palateStore';
import { ScreenHeader, Button, Card, Spinner } from '../../components/ui';
import { SHARE_URL } from '../../services/shareLinks';
import { wrappedStats, wrappedHighlights } from '../../utils/wrappedSummary';
import { wrappedCard } from '../../utils/shareCards';
import { cardImage } from '../../utils/cardCanvas';
import { shareImage } from '../../utils/shareImage';

const HIGHLIGHT_TONES = { good: 'text-cin-green', bad: 'text-cin-red', plain: 'text-cin-cream' };

/** The words a Palate Wrapped share sends, from the fields the API returns (no link). */
function wrappedShareText(wrapped) {
  const topFlavour = wrapped.topFlavourHit?.category;
  const parts = [
    '🍷 My CinCin Palate Profile:',
    `${wrapped.overallAccuracy}% accuracy across ${wrapped.gamesPlayed} games.`,
    topFlavour ? `Top flavour: ${topFlavour}.` : null,
    'Check out CinCin!',
  ];
  return parts.filter(Boolean).join(' ');
}

export default function PalateWrappedPage() {
  const navigate = useNavigate();
  const {
    wrapped, isWrappedLoading, error,
    generateWrapped, clearError,
  } = usePalateStore();

  const [cardBlob, setCardBlob] = useState(null);
  const [isSharing, setIsSharing] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(null);

  // Generate for current month on mount
  useEffect(() => {
    const now = new Date();
    generateWrapped(now.getMonth(), now.getFullYear());
  }, [generateWrapped]);

  // Draw the card when the month arrives, so a tap on Share has it ready
  useEffect(() => {
    if (!wrapped) return undefined;
    let cancelled = false;
    setCardBlob(null);
    cardImage(wrappedCard(wrapped))
      .then((blob) => { if (!cancelled) setCardBlob(blob); })
      .catch((err) => console.error('Wrapped card failed:', err));
    return () => { cancelled = true; };
  }, [wrapped]);

  const handleShare = useCallback(async () => {
    if (!cardBlob || !wrapped) return;
    setIsSharing(true);
    setShareSuccess(null);
    try {
      const outcome = await shareImage({
        blob: cardBlob,
        fileName: 'cincin-palate-wrapped.png',
        title: 'My CinCin Palate DNA',
        text: wrappedShareText(wrapped),
        link: SHARE_URL,
      });
      if (outcome === 'image' || outcome === 'link') setShareSuccess('shared');
      if (outcome === 'copied') setShareSuccess('copied');
    } catch (err) {
      console.error('Share failed:', err);
      setShareSuccess('error');
    } finally {
      setIsSharing(false);
    }
  }, [cardBlob, wrapped]);

  // ── Copy link fallback ──
  const handleCopyLink = useCallback(() => {
    const text = wrapped ? `${wrappedShareText(wrapped)} ${SHARE_URL}` : SHARE_URL;
    navigator.clipboard?.writeText(text);
    setShareSuccess('copied');
    setTimeout(() => setShareSuccess(null), 2000);
  }, [wrapped]);

  if (isWrappedLoading) {
    return (
      <div className="min-h-dvh bg-cin-espresso px-5 pt-5 pb-8 flex items-center justify-center">
        <div className="text-center">
          <Spinner />
          <p className="text-sm text-cin-muted mt-3">Generating your Palate Wrapped...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-dvh bg-cin-espresso px-5 pt-5 pb-8">
        <ScreenHeader title="Palate Wrapped" onBack={() => navigate('/palate/profile')} />
        <div className="mt-8 text-center">
          <p className="text-sm text-cin-muted">{error}</p>
          <Button variant="outline" className="mt-4" onClick={() => navigate('/palate/profile')}>
            Back to Profile
          </Button>
        </div>
      </div>
    );
  }

  if (!wrapped) return null;

  const stats = wrappedStats(wrapped);
  const highlights = wrappedHighlights(wrapped);

  return (
    <div className="min-h-dvh bg-cin-espresso px-5 pt-5 pb-8">
      <ScreenHeader
        title="Palate Wrapped"
        onBack={() => navigate('/palate/profile')}
      />

      {/* ── Preview card (HTML version for on-screen display) ── */}
      <div className="mt-4">
        <Card className="cin-gradient-card p-6 text-center" data-testid="wrapped-preview">
          <div className="text-[10px] uppercase tracking-widest text-cin-gold font-semibold mb-4">
            Palate Wrapped · {wrapped.periodLabel}
          </div>

          <div className="text-xl font-black text-cin-cream mb-6">Your Palate DNA</div>

          {/* Stats row */}
          <div className="flex justify-around mb-6">
            {stats.map((stat) => (
              <div key={stat.key} data-testid={`stat-${stat.key}`}>
                <div className="text-3xl font-black text-cin-gold">{stat.value}</div>
                <div className="text-[10px] text-cin-muted">{stat.label}</div>
              </div>
            ))}
          </div>

          {/* The month's highlights */}
          {highlights.length > 0 && (
            <div className="border-t border-cin-border pt-4 space-y-3">
              {highlights.map((line) => (
                <div key={line.label}>
                  <span className="text-xs text-cin-muted">{line.label}: </span>
                  <span className={`text-sm font-bold ${HIGHLIGHT_TONES[line.tone]}`}>{line.value}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* ── Share actions ── */}
      <div className="mt-6 space-y-3">
        <Button
          onClick={handleShare}
          disabled={isSharing || !cardBlob}
        >
          {isSharing ? 'Preparing...' : 'Share as Image'}
        </Button>

        <Button variant="outline" onClick={handleCopyLink}>
          Copy Link
        </Button>

        {shareSuccess === 'shared' && (
          <p className="text-center text-xs text-cin-green">Shared successfully!</p>
        )}
        {shareSuccess === 'copied' && (
          <p className="text-center text-xs text-cin-green">Copied to clipboard!</p>
        )}
        {shareSuccess === 'error' && (
          <p className="text-center text-xs text-cin-red">Share failed. Try Copy Link instead.</p>
        )}
      </div>
    </div>
  );
}
