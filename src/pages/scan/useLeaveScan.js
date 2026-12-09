/**
 * The scan flow (the camera, a search, the bottle found) takes one place in the browser's history:
 * moving between its screens replaces that place (`replace: true`), so Close, or the device's Back,
 * returns the player to the screen they started the scan from, however often they went back to the
 * camera. A scan opened directly, with nothing before it, closes to Home.
 *
 * A scan started from the Cellar (`/scan?for=cellar`) is to look a bottle up, not to play it: the
 * flow's screens keep `?for=cellar`, the bottle found is added to the Cellar rather than played,
 * and such a scan with nothing before it closes to the Cellar.
 */
import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import useScanStore from '../../context/scanStore';

/** Whether this scan was started from the Cellar, to look a bottle up */
export function useCellarScan() {
  return new URLSearchParams(useLocation().search).get('for') === 'cellar';
}

/** Moves to another screen of the scan flow, in the flow's place in history */
export function useScanNavigate() {
  const navigate = useNavigate();
  const forCellar = useCellarScan();
  return useCallback(
    (to, options = {}) => navigate(forCellar ? `${to}?for=cellar` : to, { ...options, replace: true }),
    [navigate, forCellar],
  );
}

/**
 * Goes back to the screen before this one, or, with nothing before it in the app's history, to
 * `fallback` in this one's place
 */
export function goBackOr(navigate, fallback) {
  if (window.history.state?.idx > 0) navigate(-1);
  else navigate(fallback, { replace: true });
}

/** Leaves the scan flow, forgetting the scan */
export default function useLeaveScan() {
  const navigate = useNavigate();
  const reset = useScanStore((s) => s.reset);
  const forCellar = useCellarScan();
  return useCallback(() => {
    reset();
    goBackOr(navigate, forCellar ? '/cellar' : '/');
  }, [navigate, reset, forCellar]);
}
