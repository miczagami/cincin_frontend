/**
 * Reading the flavour wheel's tree (GET /api/taxonomy/wheel, Priority 14) against a game: which
 * node a pick is, which notes it finds, and the per-node state the wheel's variants draw. Pure, and
 * free of any flavour's name: everything comes from the tree and the game's own data.
 */

const lower = (text) => String(text || '').trim().toLowerCase();

/** The bottle category a wheel is fetched for: the API's drink names. */
export const WHEEL_DRINKS = ['WINE', 'BEER', 'SPIRITS', 'SAKE', 'OTHER'];
/** The drinks with a flavour tree of their own (Priority 10): OTHER has none. */
export const TREE_DRINKS = ['WINE', 'BEER', 'SPIRITS', 'SAKE'];

export function wheelDrinkOf(category) {
  const drink = String(category || '').toUpperCase();
  return WHEEL_DRINKS.includes(drink) ? drink : 'WINE';
}

/** Every cluster and descriptor of `tree`, with its cluster, in order. */
export function wheelNodes(tree) {
  const out = [];
  for (const origin of tree?.children || []) {
    for (const cluster of origin.children || []) {
      out.push({ ...cluster, clusterId: cluster.id, clusterName: cluster.name, descriptors: cluster.children || [] });
      for (const descriptor of cluster.children || []) {
        out.push({ ...descriptor, clusterId: cluster.id, clusterName: cluster.name, descriptors: [] });
      }
    }
  }
  return out;
}

/** Clusters and descriptors by lowercased name: where one name is both, the descriptor. */
export function nodesByName(tree) {
  const byName = new Map();
  for (const node of wheelNodes(tree)) {
    const key = lower(node.name);
    const held = byName.get(key);
    if (!held || (held.level === 'CLUSTER' && node.level === 'DESCRIPTOR')) byName.set(key, node);
  }
  return byName;
}

/**
 * The pick a guess on the wheel makes of `nodeId`: { id, level, name, ids, names } (`ids` and
 * lowercased `names` are its own and, for a cluster, its descriptors'), or null if the tree hasn't it.
 */
export function wheelPick(tree, nodeId) {
  const node = wheelNodes(tree).find((n) => n.id === nodeId);
  if (!node) return null;
  const members = [node, ...node.descriptors];
  return {
    id: node.id,
    level: node.level,
    name: node.name,
    ids: members.map((m) => m.id),
    names: members.map((m) => lower(m.name)),
  };
}

/**
 * The note a wheel pick finds among `notes` (each { note, genericNote, flavourNodeId? }), as the
 * server judges it: { note, isSpecific } or null. A descriptor finds the note it names (specific), or
 * one it is the generic name of; a cluster finds any note in it by either name.
 */
export function matchWheelPick(pick, notes) {
  if (!pick) return null;
  if (pick.level === 'DESCRIPTOR') {
    const specific = notes.find((n) => n.flavourNodeId === pick.id)
      || notes.find((n) => lower(n.note) === lower(pick.name));
    if (specific) return { note: specific, isSpecific: true };
    const generic = notes.find((n) => lower(n.genericNote) === lower(pick.name));
    return generic ? { note: generic, isSpecific: false } : null;
  }
  const names = new Set(pick.names);
  const ids = new Set(pick.ids);
  const found = notes.find((n) => n.flavourNodeId && ids.has(n.flavourNodeId))
    || notes.find((n) => names.has(lower(n.note)) || names.has(lower(n.genericNote)));
  return found ? { note: found, isSpecific: false } : null;
}

/**
 * The nodes to grey out for the notes already claimed: those the claimed notes (as the game shows
 * them, by name) name, and nothing else, so the wheel tells no more than the list does.
 */
export function claimedNodeIds(tree, claimedNotes) {
  const byName = nodesByName(tree);
  const ids = new Set();
  for (const claimed of claimedNotes || []) {
    const name = typeof claimed === 'string' ? claimed : claimed?.note || claimed?.name;
    const node = byName.get(lower(name));
    if (node) ids.add(node.id);
  }
  return ids;
}

/**
 * The reveal wheel's state from a game's results: each revealed note's node 'found' or 'missed',
 * and each wrong guess's node 'wrong' (unless a note already holds it). Notes and guesses with no
 * node aren't on the wheel.
 */
export function revealStates(results) {
  const states = {};
  for (const note of results?.noteReveal || []) {
    if (!note.flavourNodeId) continue;
    // A node two notes share is found if either was
    if (states[note.flavourNodeId] !== 'found') states[note.flavourNodeId] = note.guessed ? 'found' : 'missed';
  }
  for (const player of results?.leaderboard || []) {
    for (const guess of player.guesses || []) {
      if (!guess.isCorrect && guess.flavourNodeId && !states[guess.flavourNodeId]) states[guess.flavourNodeId] = 'wrong';
    }
  }
  return states;
}

/**
 * The palate stats a drink's profile wheel is lit from: the profile's stats by node of that drink's
 * tree (nodeAccuracy, Priority 11), or, from an API without them, its stats by category name.
 */
export function profileWheelStats(drink, { nodeAccuracy, categoryAccuracy } = {}) {
  if (Array.isArray(nodeAccuracy)) return nodeAccuracy.filter((stat) => stat.drinkType === drink);
  return categoryAccuracy || [];
}

/**
 * The profile wheel's heat (0..1, the hit rate) per node, from the palate stats: by the node the
 * stat names (nodeId), else by its category's name.
 */
export function heatFromStats(tree, categoryAccuracy) {
  const byName = nodesByName(tree);
  const ids = new Set(wheelNodes(tree).map((n) => n.id));
  const heat = {};
  for (const stat of categoryAccuracy || []) {
    const node = stat.nodeId && ids.has(stat.nodeId) ? { id: stat.nodeId } : byName.get(lower(stat.category));
    if (!node) continue;
    heat[node.id] = Math.max(0, Math.min(1, Number(stat.accuracy) / 100 || 0));
  }
  return heat;
}
