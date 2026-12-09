/**
 * The scan flow (the camera, a search, the bottle found) takes one place in the browser's history:
 * moving between its screens replaces that place (`replace: true`), so Close, or the device's Back,
 * returns the player to the screen they started the scan from, however often they went back to the
 * camera. A scan opened directly, with nothing before it, closes to Home.
 */
import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useScanStore from '../../context/scanStore';

/** Moves to another screen of the scan flow, in the flow's place in history */
export function useScanNavigate() {
  const navigate = useNavigate();
  return useCallback((to, options = {}) => navigate(to, { ...options, replace: true }), [navigate]);
}

/** Leaves the scan flow, forgetting the scan */
export default function useLeaveScan() {
  const navigate = useNavigate();
  const reset = useScanStore((s) => s.reset);
  return useCallback(() => {
    reset();
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate('/', { replace: true });
  }, [navigate, reset]);
}
