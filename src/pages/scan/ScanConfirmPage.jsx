/**
 * ScanConfirmPage — Priority 4 (Updated)
 * Spec ref: Section 3.3
 *
 * Changes from Phase 1:
 * - handleConfirm: shows toast on source-notes error (non-blocking — user still proceeds to game setup)
 * - handleConfirm: shows info toast "Bottle confirmed!" on success
 * - Errors no longer silently fail
 */

import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ExternalLink, X } from 'lucide-react';
import { Button, Card, Pill, ScreenHeader, Spinner } from '../../components/ui';
// The player's own photo when they scanned the label, so they can check it against the bottle
// found; else the catalogue's picture of the bottle, if it has one
import BottlePhoto from '../../components/ui/BottlePhoto';
import useScanStore from '../../context/scanStore';
import useToast from '../../hooks/useToast';
import useLeaveScan, { useCellarScan, useScanNavigate } from './useLeaveScan';

export default function ScanConfirmPage() {
  const navigate = useNavigate();
  // A bottle chosen elsewhere (a Discover tasting, #109) rather than scanned: loaded here by its id
  const bottleId = useLocation().state?.bottleId;
  const scanNavigate = useScanNavigate();
  const leaveScan = useLeaveScan();
  // Started from the Cellar, to look the bottle up: adding it to the Cellar comes first, playing second
  const forCellar = useCellarScan();
  const { t } = useTranslation();
  const { scanResult, confirmedBottle, confirmBottle, sourceNotes, isSourcing, reset, addToCellar } = useScanStore();
  const [adding, setAdding] = useState(false);
  const toast = useToast();

  // Opened with no bottle: one chosen elsewhere is loaded by its id, and with none (a reload, an old
  // link) the player goes to the camera. Only on opening: when the player leaves the scan, the bottle
  // is forgotten as the screen closes, and that is not a reason to scan or to load it again.
  useEffect(() => {
    const { scanResult: scanned, confirmedBottle: confirmed } = useScanStore.getState();
    if (scanned || confirmed) return undefined;
    if (!bottleId) {
      scanNavigate('/scan');
      return undefined;
    }
    let cancelled = false;
    confirmBottle(bottleId).then((result) => {
      if (cancelled || result.success) return;
      toast.error("Couldn't open this bottle. Try another tasting.");
      // Back to the Discover it was opened from, so Discover isn't in history twice; with nothing
      // before this screen, Discover takes its place, so Back doesn't open the failed bottle again
      if (window.history.state?.idx > 0) navigate(-1);
      else navigate('/discover', { replace: true });
    });
    return () => { cancelled = true; };
  }, []);

  const bottle = confirmedBottle || scanResult?.topCandidate || scanResult?.candidates?.[0];
  if (!bottle) {
    if (!bottleId) return null;
    return (
      <div role="status" className="min-h-full bg-cin-espresso flex flex-col items-center justify-center gap-3 py-16">
        <Spinner />
        <p className="text-sm text-cin-muted font-body">Opening this bottle…</p>
      </div>
    );
  }

  const pct = Math.round((bottle.confidence || bottle.score || 0.9) * 100);
  const color = pct >= 80 ? 'green' : pct >= 50 ? 'orange' : 'red';
  const tags = [bottle.category, bottle.varietal, bottle.subRegion, bottle.region, bottle.country].filter(Boolean);

  const handleConfirm = async () => {
    if (bottle.id) {
      const confirmResult = await confirmBottle(bottle.id);
      // Another bottle was chosen while this one was confirming: that one is the player's now
      if (confirmResult?.superseded) return;
      if (confirmResult && !confirmResult.success) {
        toast.error('Could not confirm bottle. Please try scanning again.');
        return;
      }

      // Source notes — non-blocking, game setup can proceed without tasting notes sourced yet
      const notesResult = await sourceNotes(bottle.id);
      if (notesResult?.superseded) return;
      if (notesResult && !notesResult.success) {
        toast.warning('Tasting notes are loading in the background.');
      }
    }

    toast.success('Bottle confirmed!');
    const { confirmedBottle: confirmed } = useScanStore.getState();
    navigate('/game/setup', { state: { bottle: confirmed || bottle, noteRange: confirmed?.noteRange ?? bottle.noteRange ?? null } });
  };

  // Into the Cellar without a game: back to the Cellar when the scan began there, else to the Cellar
  // in the scan's place, so Back from it goes where the scan began
  const handleAddToCellar = async () => {
    setAdding(true);
    const result = await addToCellar(bottle.id);
    if (!result.success) {
      setAdding(false);
      toast.error(result.error || t('scan.addFailed'));
      return;
    }
    toast.success(t('scan.addedToCellar'));
    if (forCellar) leaveScan();
    else { reset(); navigate('/cellar', { replace: true }); }
  };

  const searchAgain = () => { reset(); scanNavigate('/scan/search'); };

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-3 pb-10 animate-fade-in">
      <ScreenHeader
        title={t('scan.bottleIdentified')}
        back={t('scan.scanAgain')}
        onBack={() => { reset(); scanNavigate('/scan'); }}
        action={(
          <button onClick={leaveScan} className="cin-btn-ghost mb-2 text-sm flex items-center gap-1">
            <X className="w-4 h-4" /> {t('scan.close')}
          </button>
        )}
      />
      <div className="mt-4">
        <Card className="p-0 overflow-hidden">
          <BottlePhoto
            sources={[scanResult?.labelPhoto, bottle.imageUrl]}
            alt={(src) => (src === scanResult?.labelPhoto ? 'The label you scanned' : `${bottle.name || 'Bottle'} label`)}
            className="h-44 w-full object-contain border-b border-cin-border bg-black"
            fallback={(
              <div className="h-44 cin-gradient-card flex items-center justify-center border-b border-cin-border">
                <div className="text-center">
                  <span className="text-4xl">🍷</span>
                  <div className="text-[11px] text-cin-muted font-body mt-1">Label photo</div>
                </div>
              </div>
            )}
          />
          <div className="p-4">
            <div className="flex justify-between items-start">
              <div>
                <h2 className="text-lg font-display font-extrabold text-cin-cream">
                  {bottle.name || bottle.productName || 'Unknown'}
                </h2>
                <p className="text-sm text-cin-text font-body mt-0.5">
                  {[bottle.varietal, bottle.vintage].filter(Boolean).join(' · ')}
                </p>
              </div>
              {/* How sure the scan was: none for a bottle that wasn't scanned (#109) */}
              {scanResult && <Pill color={color}>{pct}%</Pill>}
            </div>
            {tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {tags.map((tag, i) => <Pill key={i} color="muted" className="text-[10px]">{tag}</Pill>)}
              </div>
            )}
            {bottle.producer && (
              <div className="mt-3 pt-3 border-t border-cin-border text-xs text-cin-muted font-body">
                {bottle.producer} · {bottle.region || bottle.country}
              </div>
            )}
          </div>
        </Card>

        <Card className="mt-3 text-center bg-cin-gold-dim border-cin-gold/20">
          {isSourcing ? (
            <div className="flex items-center justify-center gap-2 py-1">
              <Spinner size="sm" />
              <p className="text-sm text-cin-gold">{t('scan.sourcingNotes')}</p>
            </div>
          ) : (
            <p className="text-sm text-cin-gold">✓ {t('scan.notesReady', 'Tasting notes ready')}</p>
          )}
        </Card>

        {bottle.vivino_url || bottle.sourceUrl ? (
          <a
            href={bottle.vivino_url || bottle.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 text-xs text-cin-muted mt-2 hover:text-cin-gold transition-colors"
          >
            <ExternalLink className="w-3 h-3" /> View source
          </a>
        ) : null}

        {forCellar && bottle.id ? (
          <div className="mt-6 space-y-3">
            <Button onClick={handleAddToCellar} loading={adding}>{t('scan.addToCellar')}</Button>
            <Button variant="outline" onClick={handleConfirm} disabled={isSourcing || adding}>
              {isSourcing ? t('scan.sourcingNotes') : t('scan.playThisBottle')}
            </Button>
            <Button variant="text" onClick={searchAgain} disabled={adding}>{t('scan.searchManually', 'Search Manually')}</Button>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <Button onClick={handleConfirm} disabled={isSourcing || adding}>
              {isSourcing ? t('scan.sourcingNotes') : t('scan.confirmAndSetup', 'Confirm & Setup Game')}
            </Button>
            <Button variant="outline" onClick={searchAgain} disabled={adding}>
              {t('scan.searchManually', 'Search Manually')}
            </Button>
            {bottle.id && (
              <Button variant="text" onClick={handleAddToCellar} loading={adding}>{t('scan.justSaveToCellar')}</Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
