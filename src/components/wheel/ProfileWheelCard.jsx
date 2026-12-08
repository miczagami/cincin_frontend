/**
 * The Palate Profile's wheel card (Priority 14, Pro): the player's hit rate on the flavour wheel,
 * each segment as strong as their hit rate on it (0.2 + 0.8 × rate). Fed from the palate stats by
 * node of the drink's tree (nodeAccuracy, Priority 11); from an API without them, from the stats by
 * category, matched to the wheel's nodes by name.
 * Starts on the drink the player has guessed most, and can be switched to another.
 */
import { useMemo, useState } from 'react';
import LazyFlavourWheel, { WheelPlaceholder } from './LazyFlavourWheel';
import useWheelTree from '../../hooks/useWheelTree';
import { heatFromStats, profileWheelStats } from '../../utils/wheelTree';
import { Card } from '../ui';

const DRINKS = [['WINE', 'Wine'], ['BEER', 'Beer'], ['SPIRITS', 'Spirits'], ['SAKE', 'Sake']];

function mostPlayed(drinkTypeAccuracy) {
  const top = [...(drinkTypeAccuracy || [])]
    .filter((d) => DRINKS.some(([key]) => key === d.drinkType))
    .sort((a, b) => (b.totalGuesses || 0) - (a.totalGuesses || 0))[0];
  return top?.drinkType || 'WINE';
}

export default function ProfileWheelCard({ nodeAccuracy, categoryAccuracy, drinkTypeAccuracy }) {
  const [drink, setDrink] = useState(() => mostPlayed(drinkTypeAccuracy));
  const { tree, status } = useWheelTree(drink);
  const heat = useMemo(
    () => (tree ? heatFromStats(tree, profileWheelStats(drink, { nodeAccuracy, categoryAccuracy })) : {}),
    [tree, drink, nodeAccuracy, categoryAccuracy]
  );
  const mapped = Object.keys(heat).length;

  return (
    <Card className="p-4 mb-4">
      <div className="flex items-center justify-between mb-3 gap-3">
        <p className="text-cin-cream text-sm font-medium">Your Flavour Wheel</p>
        <label className="sr-only" htmlFor="profile-wheel-drink">Drink</label>
        <select
          id="profile-wheel-drink"
          value={drink}
          onChange={(e) => setDrink(e.target.value)}
          className="bg-cin-surface border border-cin-border text-cin-text text-base rounded-full px-3 min-h-[44px] max-w-full"
        >
          {DRINKS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </div>
      {status === 'loading' && <WheelPlaceholder />}
      {status !== 'loading' && (!tree || !tree.children?.length) && (
        <p className="text-cin-muted text-sm text-center py-6">No flavour wheel for this drink yet.</p>
      )}
      {tree && tree.children?.length > 0 && (
        <>
          <LazyFlavourWheel tree={tree} variant="profile" heat={heat} label={`${tree.name} flavour wheel: your hit rate`} />
          {mapped === 0 && (
            <p className="text-cin-muted text-xs text-center mt-2">Play more {tree.name.toLowerCase()} to light up your wheel.</p>
          )}
        </>
      )}
    </Card>
  );
}
