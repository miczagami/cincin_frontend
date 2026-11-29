/**
 * PalateWrappedPage — Phase 4 (Priority 2 update)
 * Generate and share a Palate Wrapped card (Section 6.6).
 *
 * Spec ref: Section 6.6, Section 10.4.1
 * Timeline: Week 15
 *
 * Priority 2 changes:
 * - REPLACED text-only share with canvas-based image generation.
 * - Renders a designed shareable card to an offscreen <canvas>,
 *   converts to blob, and shares via Web Share API (with image)
 *   or downloads as PNG fallback.
 * - No S3 upload required — generates client-side for immediate sharing.
 * - Card design matches CinCin brand: dark background, cyan accents,
 *   gradient overlays, Poppins typography.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import usePalateStore from '../../context/palateStore';
import { ScreenHeader, Button, Card, Spinner } from '../../components/ui';
import { drawLogo } from '../../components/brand/Logo';
import { colors, alpha } from '../../theme/brand';
import { SHARE_URL } from '../../services/shareLinks';
import { wrappedStats, wrappedHighlights } from '../../utils/wrappedSummary';

const HIGHLIGHT_TONES = { good: 'text-cin-green', bad: 'text-cin-red', plain: 'text-cin-cream' };

// ── Brand colours (src/theme/brand.js) ──
const COLOURS = {
  bg: colors.espresso,
  surface: colors.surface,
  card: colors.card,
  border: colors.border,
  muted: colors.muted,
  text: colors.text,
  cream: colors.cream,
  gold: colors.gold,
  wine: colors.wine,
  green: colors.green,
  red: colors.red,
  orange: colors.orange,
};
const FONT = '"Poppins", "Segoe UI", sans-serif';

// ── Canvas card renderer ──
function renderWrappedCard(canvas, data) {
  const W = 1080;
  const H = 1920;
  const dpr = 1; // We render at 1080×1920 directly
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // ── Background ──
  ctx.fillStyle = COLOURS.bg;
  ctx.fillRect(0, 0, W, H);

  // Radial gradient glow at top
  const grad = ctx.createRadialGradient(W / 2, 300, 50, W / 2, 300, 500);
  grad.addColorStop(0, alpha(colors.merlot, 0.55));
  grad.addColorStop(1, alpha(colors.merlot, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 800);

  // ── Helper functions ──
  const drawText = (text, x, y, { size = 24, weight = '400', color = COLOURS.cream, align = 'center', maxWidth } = {}) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    if (maxWidth) {
      ctx.fillText(text, x, y, maxWidth);
    } else {
      ctx.fillText(text, x, y);
    }
  };

  const drawRoundedRect = (x, y, w, h, r, fill, stroke) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  };

  // ── CinCin branding ──
  drawLogo(ctx, { cx: W / 2, top: 50, width: 200 });

  // ── "Palate Wrapped" pill ──
  const pillText = `Palate Wrapped · ${data.periodLabel || 'This Month'}`;
  ctx.font = `600 18px ${FONT}`;
  const pillW = ctx.measureText(pillText).width + 40;
  drawRoundedRect((W - pillW) / 2, 240, pillW, 36, 18, alpha(colors.gold, 0.12), alpha(colors.gold, 0.35));
  drawText(pillText, W / 2, 264, { size: 18, weight: '600', color: COLOURS.gold });

  // ── "Your Palate DNA" header ──
  drawText('Your Palate DNA', W / 2, 360, { size: 42, weight: '800' });

  // ── Main stats row ──
  const stats = wrappedStats(data);

  const statY = 440;
  const statSpacing = W / (stats.length + 1);
  stats.forEach((s, i) => {
    const sx = statSpacing * (i + 1);
    drawText(s.value, sx, statY, { size: 56, weight: '800', color: COLOURS.gold, maxWidth: statSpacing - 40 });
    drawText(s.label, sx, statY + 36, { size: 18, color: COLOURS.muted });
  });

  // ── Divider ──
  ctx.strokeStyle = COLOURS.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(80, 520);
  ctx.lineTo(W - 80, 520);
  ctx.stroke();

  // ── The month's highlights ──
  const toneColours = { good: COLOURS.green, bad: COLOURS.red, plain: COLOURS.cream };
  wrappedHighlights(data).forEach((line, i) => {
    const y = 600 + i * 64;
    drawText(line.label, 160, y, { size: 22, weight: '600', align: 'left', color: COLOURS.muted });
    drawText(line.value, W - 160, y, { size: 24, weight: '700', align: 'right', color: toneColours[line.tone], maxWidth: 520 });
  });

  // ── Footer ──
  drawText('playcincin.com', W / 2, H - 80, { size: 20, weight: '600', color: COLOURS.muted });
  drawText('play your palate', W / 2, H - 50, { size: 16, weight: '500', color: COLOURS.gold });
}

// ── Convert canvas to shareable blob ──
async function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0);
  });
}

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

  const canvasRef = useRef(null);
  const [cardGenerated, setCardGenerated] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(null);

  // Generate for current month on mount
  useEffect(() => {
    const now = new Date();
    generateWrapped(now.getMonth(), now.getFullYear());
  }, [generateWrapped]);

  // Render card when data arrives
  useEffect(() => {
    if (wrapped && canvasRef.current) {
      // Canvas text doesn't wait for web fonts — make sure Poppins is ready first
      let cancelled = false;
      const fontsReady = document.fonts
        ? Promise.all([
            document.fonts.load(`800 56px Poppins`),
            document.fonts.load(`600 18px Poppins`),
            document.fonts.load(`400 18px Poppins`),
          ]).catch(() => {})
        : Promise.resolve();
      fontsReady.then(() => {
        if (cancelled || !canvasRef.current) return;
        renderWrappedCard(canvasRef.current, wrapped);
        setCardGenerated(true);
      });
      return () => { cancelled = true; };
    }
  }, [wrapped]);

  // ── Share handler: image via Web Share API or PNG download ──
  const handleShare = useCallback(async () => {
    if (!canvasRef.current || !wrapped) return;
    setIsSharing(true);
    setShareSuccess(null);

    try {
      const blob = await canvasToBlob(canvasRef.current);
      const file = new File([blob], 'cincin-palate-wrapped.png', { type: 'image/png' });

      // Try Web Share API with file support
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: 'My CinCin Palate DNA',
          // The link rides in the caption: share targets often drop a url sent with files
          text: `${wrappedShareText(wrapped)} ${SHARE_URL}`,
          files: [file],
        });
        setShareSuccess('shared');
      } else if (navigator.share) {
        // Fallback: share without image (text only)
        await navigator.share({
          title: 'My CinCin Palate DNA',
          text: wrappedShareText(wrapped),
          url: SHARE_URL,
        });
        setShareSuccess('shared');
      } else {
        // Final fallback: download the image
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'cincin-palate-wrapped.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setShareSuccess('downloaded');
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('Share failed:', err);
        setShareSuccess('error');
      }
    } finally {
      setIsSharing(false);
    }
  }, [wrapped]);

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

      {/* ── Offscreen canvas for image generation ── */}
      <canvas
        ref={canvasRef}
        style={{ display: 'none' }}
        aria-hidden="true"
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
          disabled={isSharing || !cardGenerated}
        >
          {isSharing ? 'Preparing...' : 'Share as Image'}
        </Button>

        <Button variant="outline" onClick={handleCopyLink}>
          Copy Link
        </Button>

        {shareSuccess === 'shared' && (
          <p className="text-center text-xs text-cin-green">Shared successfully!</p>
        )}
        {shareSuccess === 'downloaded' && (
          <p className="text-center text-xs text-cin-green">Image saved to downloads</p>
        )}
        {shareSuccess === 'copied' && (
          <p className="text-center text-xs text-cin-green">Copied to clipboard!</p>
        )}
        {shareSuccess === 'error' && (
          <p className="text-center text-xs text-cin-red">Share failed. Try downloading instead.</p>
        )}
      </div>
    </div>
  );
}
