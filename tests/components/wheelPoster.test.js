// Component tests: npm run test:components
// The flavour wheel poster (Priority 14): laid out on the share-card pipeline at 2000px, with every
// label shown and the scoring line spelt right.
import { describe, test, expect } from 'vitest';
import { wheelPosterCard, POSTER_SCORING, POSTER_WHEEL_SIZE } from '../../src/utils/wheelPoster';

const TREE = {
  id: 'drink:BEER', name: 'Beer', level: 'DRINK', colour: null,
  children: [{ id: 'o', name: 'Origin', level: 'ORIGIN', colour: null, children: [
    { id: 'c', name: 'Group', level: 'CLUSTER', colour: '#EE8547', children: Array.from({ length: 60 }, (_, i) => (
      { id: `d${i}`, name: `Note number ${i}`, level: 'DESCRIPTOR', colour: null, children: [] }
    )) },
  ] }],
};

describe('wheelPosterCard', () => {
  const card = wheelPosterCard(TREE);
  const texts = card.ops.filter((op) => op.type === 'text').map((op) => op.text);

  test('the footer states the scoring, spelt right', () => {
    expect(POSTER_SCORING).toBe('Flavour group (inner ring) = 1 point · Specific note (outer ring) = 2 points');
    expect(texts).toContain(POSTER_SCORING);
    expect(texts.join(' ')).not.toMatch(/OUTTER|2 point\b(?!s)/);
  });

  test('the wheel is 2000px with every label shown', () => {
    const wheel = card.ops.find((op) => op.type === 'wheel');
    expect(wheel.radius * 2).toBe(POSTER_WHEEL_SIZE);
    expect(wheel.segments.length).toBe(1 + 1 + 60);
    expect(wheel.segments.every((s) => !s.label.hidden && s.label.text)).toBe(true);
    expect(card.width).toBeGreaterThanOrEqual(POSTER_WHEEL_SIZE);
  });
});
