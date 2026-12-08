/**
 * NotificationsPage — Priority 4 (Updated)
 * Spec ref: Sections 10.1–10.3
 *
 * Changes from Phase 4:
 * - handleMarkAllRead: toast on success ('All notifications marked as read')
 * - handleMarkAllRead: toast on error
 * - markAllRead in the store silently failed before; we now surface it
 */

import { useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useNotificationStore from '../../context/notificationStore';
import useToast from '../../hooks/useToast';
import { ScreenHeader, Button, Spinner } from '../../components/ui';
import { notificationAppPath, NOTIFICATIONS_PATH } from '../../utils/notificationLinks';

const NOTIF_ICONS = {
  game_invite: '🎮',
  club_game_open: '🍷',
  club_game_approved: '✅',
  club_game_rejected: '❌',
  season_ending: '⏰',
  season_ended: '🏆',
  palate_updated: '📊',
  monthly_palate_wrapped: '🎨',
  payment_failed: '💳',
  club_membership_reduced: '👥',
  club_handed_to_you: '🔑',
  weekly_digest: '📬',
  announcement: '📣',
  default: '🔔',
};

function getIcon(type) {
  return NOTIF_ICONS[type] || NOTIF_ICONS.default;
}

function getRelativeTime(dateStr) {
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const {
    items, unreadCount, hasMore, isLoading, error,
    fetchNotifications, markRead, markAllRead,
  } = useNotificationStore();

  useEffect(() => {
    fetchNotifications(true);
  }, [fetchNotifications]);

  const handleMarkAllRead = useCallback(async () => {
    try {
      await markAllRead();
      toast.success('All notifications marked as read.');
    } catch {
      toast.error('Could not mark notifications as read. Please try again.');
    }
  }, [markAllRead, toast]);

  const handleLoadMore = useCallback(() => {
    if (!isLoading && hasMore) fetchNotifications(false);
  }, [isLoading, hasMore, fetchNotifications]);

  const handleNotificationTap = (notif) => {
    if (!notif.read) markRead(notif.id);

    // The screen its push opens; tapping one whose screen is this list leaves the player here
    const path = notificationAppPath(notif.type, notif.data);
    if (path !== NOTIFICATIONS_PATH) navigate(path);
  };

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      <ScreenHeader title="Notifications" onBack={() => navigate('/')} />

      {/* Mark all read */}
      {unreadCount > 0 && (
        <div className="flex justify-end mt-2">
          <button
            onClick={handleMarkAllRead}
            className="min-h-[44px] px-1 text-xs text-cin-gold font-semibold"
          >
            Mark all as read ({unreadCount})
          </button>
        </div>
      )}

      {error && (
        <div className="bg-cin-red/20 border border-cin-red/40 rounded-lg p-3 mt-3">
          <p className="text-cin-red text-sm">{error}</p>
        </div>
      )}

      {/* Notification list */}
      <div className="mt-4">
        {items.map((notif) => {
          // The API marks each one `read` (GET /api/notifications)
          const isUnread = !notif.read;
          return (
            // A button, so keyboard and screen-reader users can open it too
            <button
              type="button"
              key={notif.id}
              onClick={() => handleNotificationTap(notif)}
              className={`flex w-full gap-3 py-3.5 border-b border-cin-border text-left cursor-pointer transition-opacity ${
                isUnread ? 'opacity-100' : 'opacity-60'
              }`}
            >
              {/* Spans, as a button holds no blocks */}
              {isUnread ? (
                <span className="block w-2 h-2 rounded-full bg-cin-gold mt-1.5 flex-shrink-0" />
              ) : (
                <span className="block w-2 flex-shrink-0" />
              )}
              {isUnread && <span className="sr-only">Unread: </span>}
              <span className="text-lg flex-shrink-0 mt-0.5">{getIcon(notif.type)}</span>
              <span className="block flex-1 min-w-0">
                <span className="block text-sm font-semibold text-cin-cream">{notif.title}</span>
                <span className="block text-xs text-cin-text mt-0.5 line-clamp-2">{notif.body}</span>
                <span className="block text-[11px] text-cin-muted mt-1">{getRelativeTime(notif.createdAt)}</span>
              </span>
            </button>
          );
        })}

        {isLoading && (
          <div className="flex justify-center py-8"><Spinner /></div>
        )}

        {!isLoading && hasMore && items.length > 0 && (
          <div className="text-center py-4">
            <Button variant="outline" onClick={handleLoadMore}>Load More</Button>
          </div>
        )}

        {!isLoading && items.length === 0 && (
          <div className="text-center py-16">
            <p className="text-3xl mb-3">🔔</p>
            <p className="text-sm text-cin-muted">No notifications yet</p>
            <p className="text-xs text-cin-muted mt-1">
              Game invites, club updates, and profile insights will appear here.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
