/**
 * DiscoveryPage — Phase 4
 * Discovery feed with sponsored and organic content.
 *
 * Spec ref: Section 8.4
 * Timeline: Weeks 15–16
 *
 * Features:
 * - Mixed feed: sponsored tastings + organic trending/seasonal content
 * - Sponsored items: brand-sponsored tastings, with a flat one-off bonus (cincin_backend#15)
 * - Organic items: trending bottles, seasonal picks, most-scanned
 * - Pro users see ad-free feed (Section 8.1)
 * - Infinite scroll pagination
 * - Click-through to scan confirm (start a game with that bottle)
 */

import { useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import useCommerceStore from '../../context/commerceStore';
import useSubscriptionStore from '../../context/subscriptionStore';
import useScanStore from '../../context/scanStore';
import { ScreenHeader, Button, Card, Pill, Spinner } from '../../components/ui';
import { colors, alpha } from '../../theme/brand';
import { sponsoredBonusText } from '../../utils/sponsoredBonus';

export default function DiscoveryPage() {
  const navigate = useNavigate();
  const { feed, isFeedLoading, feedHasMore, error, fetchFeed, trackSponsoredStart } = useCommerceStore();
  const { isPro } = useSubscriptionStore();

  useEffect(() => {
    fetchFeed(true);
  }, [fetchFeed]);

  const handleLoadMore = useCallback(() => {
    if (!isFeedLoading && feedHasMore) {
      fetchFeed(false);
    }
  }, [isFeedLoading, feedHasMore, fetchFeed]);

  const handleItemClick = (item) => {
    if (item.type === 'sponsored') {
      trackSponsoredStart(item.id);
    }
    // A bottle scanned or confirmed earlier this session must not stand in for the tasting's (#109)
    useScanStore.getState().reset();
    // Navigate to scan confirm with the bottle pre-loaded
    // The scan confirm page handles starting a game from here
    navigate('/scan/confirm', { state: { bottleId: item.bottle?.id, fromDiscovery: true } });
  };

  return (
    <div className="min-h-full bg-cin-espresso px-gutter pt-5 pb-8">
      <ScreenHeader
        title="Discover"
        subtitle="Trending bottles & sponsored tastings"
        onBack={() => navigate('/')}
      />

      {error && (
        <div className="bg-cin-red/20 border border-cin-red/40 rounded-lg p-3 mt-2 mb-4">
          <p className="text-cin-red text-sm">{error}</p>
        </div>
      )}

      <div className="mt-4 cin-grid-list">
        {feed.map((item, i) => {
          const isSponsored = item.type === 'sponsored';

          // Pro users don't see sponsored content (Section 8.1)
          if (isSponsored && isPro()) return null;

          return (
            <Card
              key={item.id || i}
              className={`cursor-pointer transition-opacity hover:opacity-90 ${
                isSponsored ? 'border-cin-orange/20' : ''
              }`}
              style={
                isSponsored
                  ? { background: `linear-gradient(135deg, ${colors.card} 0%, ${alpha(colors.orange, 0.1)} 100%)` }
                  : undefined
              }
              onClick={() => handleItemClick(item)}
            >
              {/* Sponsored header pills */}
              {isSponsored && (
                <div className="flex justify-between items-center mb-2">
                  <Pill variant="warning">Sponsored</Pill>
                  {/* The API's flat bonus, 0 once the player has earned it for this bottle */}
                  {sponsoredBonusText(item.bonusPoints) && (
                    <Pill color="green">{sponsoredBonusText(item.bonusPoints)}</Pill>
                  )}
                </div>
              )}

              {/* Content */}
              <p className="text-sm font-semibold text-cin-cream cin-wrap">{item.title || item.name}</p>
              {item.description && (
                <p className="text-xs text-cin-text mt-1 leading-relaxed">{item.description}</p>
              )}
              {item.category && (
                <p className="text-xs text-cin-muted mt-1">{item.category}</p>
              )}
              {item.trendLabel && (
                <p className="text-[11px] text-cin-gold mt-1">{item.trendLabel}</p>
              )}

              {/* Sponsored CTA */}
              {isSponsored && (
                <Button className="mt-3 w-full">Play Now</Button>
              )}
            </Card>
          );
        })}

        {/* Load more */}
        {feedHasMore && (
          <div className="text-center py-4 col-span-full">
            <Button variant="outline" onClick={handleLoadMore} disabled={isFeedLoading}>
              {isFeedLoading ? 'Loading...' : 'Load More'}
            </Button>
          </div>
        )}

        {!isFeedLoading && feed.length === 0 && (
          <div className="text-center py-12 col-span-full">
            <p className="text-3xl mb-3">🔍</p>
            <p className="text-sm text-cin-muted">No discoveries yet. Check back soon!</p>
          </div>
        )}
      </div>
    </div>
  );
}
