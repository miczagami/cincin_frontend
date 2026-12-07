/**
 * A sponsored tasting's bonus (miczagami/cincin_backend#15): a flat number of points, once per
 * player per bottle, on their first completed game with it. The feed sends it on each sponsored
 * item as `bonusPoints`: the amount staff set (sponsoredBonusPoints), or 0 once the player has
 * earned it for that bottle. Always a flat bonus: never a multiplier or a time-limited offer.
 */

/** What a sponsored tasting's bonus pill says, or null when it offers this player none. */
export function sponsoredBonusText(bonusPoints) {
  if (!Number.isInteger(bonusPoints) || bonusPoints <= 0) return null;
  return `Featured · +${bonusPoints} bonus ${bonusPoints === 1 ? 'point' : 'points'}`;
}
