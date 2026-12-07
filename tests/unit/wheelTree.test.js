// Unit tests: npm run test:unit
// Reading the flavour wheel's tree against a game (Priority 14): picks, claimed notes, the reveal,
// the profile's heat, and a wheel guess played offline and synced.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  wheelPick, matchWheelPick, claimedNodeIds, revealStates, heatFromStats, profileWheelStats, wheelDrinkOf, nodesByName,
} from '../../src/utils/wheelTree.js';
import { OfflineGameEngine } from '../../src/utils/offlineGame.js';

const TREE = {
  id: 'drink:WINE', name: 'Wine', level: 'DRINK', colour: null,
  children: [{ id: 'origin:fruity', name: 'fruity', level: 'ORIGIN', colour: null, children: [
    { id: 'cherry', name: 'cherry', level: 'CLUSTER', colour: '#D93A3A', children: [
      { id: 'rainier', name: 'Rainier cherry', level: 'DESCRIPTOR', colour: null, children: [] },
      { id: 'morello', name: 'Morello cherry', level: 'DESCRIPTOR', colour: null, children: [] },
    ] },
    { id: 'oak', name: 'oak', level: 'CLUSTER', colour: '#C99B4A', children: [
      { id: 'french', name: 'French oak', level: 'DESCRIPTOR', colour: null, children: [] },
    ] },
  ] }],
};
const NOTES = [
  { id: 'n1', note: 'Rainier cherry', genericNote: 'cherry', sourceTier: 'CRITIC' },
  { id: 'n2', note: 'French oak', genericNote: 'oak', sourceTier: 'PRODUCER' },
];

test('a pick of a cluster carries its descriptors; of a descriptor, itself', () => {
  assert.deepEqual(wheelPick(TREE, 'cherry'), {
    id: 'cherry', level: 'CLUSTER', name: 'cherry', ids: ['cherry', 'rainier', 'morello'], names: ['cherry', 'rainier cherry', 'morello cherry'],
  });
  assert.deepEqual(wheelPick(TREE, 'french').ids, ['french']);
  assert.equal(wheelPick(TREE, 'origin:fruity'), null);
  assert.equal(wheelPick(TREE, 'nope'), null);
});

test('a pick finds notes as the server does', () => {
  assert.deepEqual(matchWheelPick(wheelPick(TREE, 'rainier'), NOTES), { note: NOTES[0], isSpecific: true });
  assert.deepEqual(matchWheelPick(wheelPick(TREE, 'cherry'), NOTES), { note: NOTES[0], isSpecific: false });
  assert.equal(matchWheelPick(wheelPick(TREE, 'morello'), NOTES), null);
  // A descriptor that is only a note's generic name finds it, not specific
  const generic = [{ id: 'n3', note: 'Bing', genericNote: 'Morello cherry' }];
  assert.deepEqual(matchWheelPick(wheelPick(TREE, 'morello'), generic), { note: generic[0], isSpecific: false });
});

test('claimed notes grey out only the nodes they name', () => {
  assert.deepEqual([...claimedNodeIds(TREE, ['Rainier cherry', 'smoke'])], ['rainier']);
  assert.deepEqual([...claimedNodeIds(TREE, [])], []);
});

test('where a name is both a cluster and a descriptor, it names the descriptor', () => {
  const both = structuredClone(TREE);
  both.children[0].children[1].children.push({ id: 'oak-d', name: 'oak', level: 'DESCRIPTOR', colour: null, children: [] });
  assert.equal(nodesByName(both).get('oak').id, 'oak-d');
});

test('the reveal: notes found or missed, and wrong guesses with a node', () => {
  const results = {
    noteReveal: [
      { id: 'n1', note: 'Rainier cherry', guessed: true, flavourNodeId: 'rainier' },
      { id: 'n2', note: 'French oak', guessed: false, flavourNodeId: 'french' },
      { id: 'n4', note: 'Something unmapped', guessed: false, flavourNodeId: null },
    ],
    leaderboard: [{ guesses: [
      { guessText: 'Morello cherry', isCorrect: false, flavourNodeId: 'morello' },
      { guessText: 'French oak', isCorrect: false, flavourNodeId: 'french' },
      { guessText: 'wet dog', isCorrect: false, flavourNodeId: null },
    ] }],
  };
  assert.deepEqual(revealStates(results), { rainier: 'found', french: 'missed', morello: 'wrong' });
});

test('the profile heat: hit rate 0..1 by node id, else by name', () => {
  const heat = heatFromStats(TREE, [
    { category: 'cherry', accuracy: 75 },
    { category: 'French Oak', accuracy: 120 },
    { category: 'unknown', accuracy: 50 },
    { category: 'whatever', nodeId: 'morello', accuracy: 10 },
  ]);
  assert.deepEqual(heat, { cherry: 0.75, french: 1, morello: 0.1 });
});

test("a drink's profile wheel is lit by its own stats by node (Priority 11), not another drink's", () => {
  const profile = {
    nodeAccuracy: [
      { drinkType: 'WINE', nodeId: 'morello', category: 'morello cherry', accuracy: 40 },
      { drinkType: 'BEER', nodeId: 'beer-oak', category: 'oak', accuracy: 90 },
    ],
    categoryAccuracy: [{ category: 'oak', accuracy: 90 }],
  };
  const wine = profileWheelStats('WINE', profile);
  assert.deepEqual(wine.map((s) => s.nodeId), ['morello']);
  // Beer's oak is not wine's: by name, it would have lit it
  assert.deepEqual(heatFromStats(TREE, wine), { morello: 0.4 });
});

test('from an API without stats by node, the profile wheel is lit by category name', () => {
  assert.deepEqual(profileWheelStats('WINE', { categoryAccuracy: [{ category: 'oak', accuracy: 50 }] }), [{ category: 'oak', accuracy: 50 }]);
  assert.deepEqual(profileWheelStats('WINE', {}), []);
});

test("a bottle's category picks its drink's wheel", () => {
  assert.equal(wheelDrinkOf('BEER'), 'BEER');
  assert.equal(wheelDrinkOf('sake'), 'SAKE');
  assert.equal(wheelDrinkOf(undefined), 'WINE');
});

test('offline, a wheel guess is scored by its node and synced with it', () => {
  const game = new OfflineGameEngine({
    bottle: { id: 'b1', tastingNotes: NOTES },
    players: [{ name: 'Host' }],
    config: { mode: 'COMPETITIVE' },
  });
  const specific = game.submitGuess('Rainier cherry', wheelPick(TREE, 'rainier'));
  assert.deepEqual([specific.isCorrect, specific.isSpecific, specific.points], [true, true, 2]);
  // The note it found is claimed: the cluster can't find it again
  game.advanceTurn();
  const again = game.submitGuess('cherry', wheelPick(TREE, 'cherry'));
  assert.deepEqual([again.isCorrect, again.points], [false, -1]);
  game.advanceTurn();
  const producer = game.submitGuess('oak', wheelPick(TREE, 'oak'));
  assert.deepEqual([producer.isCorrect, producer.isSpecific, producer.points], [true, false, 2]);
  const turns = game.toSyncPayload().rounds.flatMap((r) => r.guesses);
  assert.deepEqual(turns.map((t) => t.flavourNodeId), ['rainier', 'cherry', 'oak']);
  // A typed guess syncs as before, with no node
  game.advanceTurn();
  game.submitGuess('vanilla');
  assert.equal('flavourNodeId' in game.toSyncPayload().rounds.at(-1).guesses.at(-1), false);
});
