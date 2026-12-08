/**
 * ToastContainer — Priority 1 (Phase 5)
 * Renders global toast notifications.
 *
 * Mounted once, above the router, in main.jsx, so every screen's toasts show. Don't mount it
 * anywhere else, or each toast shows twice.
 *
 * Toasts slide in from the top, auto-dismiss, and support manual dismiss.
 * Styled to match the CinCin dark design system.
 */

import { useEffect } from 'react';
import { CheckCircle, XCircle, Info, AlertTriangle, X } from 'lucide-react';
import useToastStore from '../../context/toastStore';
import useAppConfigStore from '../../context/appConfigStore';

const ICONS = {
  success: CheckCircle,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
};

const COLORS = {
  success: {
    bg: 'bg-cin-green/15',
    border: 'border-cin-green/30',
    icon: 'text-cin-green',
    text: 'text-cin-green',
  },
  error: {
    bg: 'bg-cin-red/15',
    border: 'border-cin-red/30',
    icon: 'text-cin-red',
    text: 'text-cin-red',
  },
  info: {
    bg: 'bg-cin-gold/15',
    border: 'border-cin-gold/30',
    icon: 'text-cin-gold',
    text: 'text-cin-gold',
  },
  warning: {
    bg: 'bg-cin-orange/15',
    border: 'border-cin-orange/30',
    icon: 'text-cin-orange',
    text: 'text-cin-orange',
  },
};

function Toast({ toast, onDismiss }) {
  const { type, message, visible, id } = toast;
  const Icon = ICONS[type] || ICONS.info;
  const colors = COLORS[type] || COLORS.info;

  return (
    <div
      role="alert"
      aria-live="polite"
      className={`
        flex items-start gap-3 px-4 py-3 rounded-xl border backdrop-blur-sm
        ${colors.bg} ${colors.border}
        transition-all duration-300 ease-out
        ${visible
          ? 'opacity-100 translate-y-0'
          : 'opacity-0 -translate-y-2 pointer-events-none'
        }
      `}
    >
      <Icon className={`w-5 h-5 mt-0.5 flex-shrink-0 ${colors.icon}`} />
      <p className={`text-sm font-body flex-1 leading-relaxed cin-wrap ${colors.text}`}>
        {message}
      </p>
      <button
        onClick={() => onDismiss(id)}
        className="cin-hit flex-shrink-0 mt-0.5 text-cin-muted hover:text-cin-cream transition-colors"
        aria-label="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export default function ToastContainer() {
  const { toasts, dismissToast } = useToastStore();
  // The maintenance screen says why calls fail: their errors don't show over it
  const maintenance = useAppConfigStore((s) => s.maintenance);

  if (toasts.length === 0 || maintenance) return null;

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[9999] pointer-events-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 12px)' }}
    >
      <div className="max-w-[min(480px,100%)] mx-auto px-4 pt-3 space-y-2 pointer-events-auto">
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </div>
  );
}
