/**
 * useToast — Priority 1 (Phase 5)
 * Convenience hook wrapping toastStore for common patterns.
 *
 * Usage:
 *   const toast = useToast();
 *   toast.success('Profile updated!');
 *   toast.error('Failed to save changes.');
 *   toast.info('Link copied to clipboard.');
 *   toast.warning('You are offline.');
 *
 * Each returns the toast's id, which toast.dismiss(id) takes away before its time is up.
 */

import useToastStore from '../context/toastStore';

export default function useToast() {
  const addToast = useToastStore((s) => s.addToast);
  const dismissToast = useToastStore((s) => s.dismissToast);

  return {
    success: (message, duration) => addToast({ type: 'success', message, duration }),
    error: (message, duration) => addToast({ type: 'error', message, duration }),
    info: (message, duration) => addToast({ type: 'info', message, duration }),
    warning: (message, duration) => addToast({ type: 'warning', message, duration }),
    dismiss: (id) => dismissToast(id),
  };
}
