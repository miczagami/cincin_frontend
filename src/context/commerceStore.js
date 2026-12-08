/**
 * Commerce Store — Phase 4
 * Zustand store for Discovery feed state.
 *
 * Handles:
 * - Discovery feed: mixed sponsored + organic content
 * - Sponsored tasting game start tracking
 *
 * The Buy tab became the Cellar (#115), whose state lives with its page (hooks/useCellar.js).
 *
 * Spec ref: Sections 8.3, 8.4
 * Timeline: Weeks 15–17
 */

import { create } from 'zustand';
import { commerce } from '../services/api';

const useCommerceStore = create((set, get) => ({
  // ─── Discovery Feed State ───
  feed: [],               // Array of feed items (sponsored + organic)
  isFeedLoading: false,
  feedHasMore: true,
  feedPage: 1,

  error: null,

  // ─── Discovery Feed Actions ───

  /**
   * Fetch the discovery feed (paginated).
   * @param {boolean} refresh - if true, resets to page 1
   */
  fetchFeed: async (refresh = false) => {
    const page = refresh ? 1 : get().feedPage;
    set({ isFeedLoading: true, error: null });
    try {
      const data = await commerce.getFeed({ page, limit: 10 });
      const items = data.items || data.feed || [];
      set({
        feed: refresh ? items : [...get().feed, ...items],
        feedHasMore: items.length === 10,
        feedPage: page + 1,
        isFeedLoading: false,
      });
      return data;
    } catch (err) {
      set({ error: err.response?.data?.error || 'Failed to load feed', isFeedLoading: false });
      return null;
    }
  },

  /**
   * Track when a user starts a sponsored tasting game.
   * @param {string} sponsoredId
   */
  trackSponsoredStart: async (sponsoredId) => {
    try {
      await commerce.trackSponsoredStart(sponsoredId);
    } catch {
      // Non-blocking
    }
  },

  clearError: () => set({ error: null }),
}));

export default useCommerceStore;
