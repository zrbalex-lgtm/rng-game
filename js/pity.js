// Pity system (hidden from players).
// Counts rolls since the player last got a rarity (or better). When a counter reaches its
// limit, that roll is guaranteed to be at least that rarity.
//
// To turn it off: set PITY_ENABLED = false.
// To remove it completely: delete this file and its <script> tag in index.html
// (game.js and ui.js check `typeof Pity` and work without it).

const PITY_ENABLED = true;

const Pity = (() => {
  // Tier ids come from auras.js (shown labels in comments)
  const RULES = [
    { tier: 'epic',         at: 40 },       // Epic
    { tier: 'legendary',    at: 100 },      // Legendary
    { tier: 'mythic',       at: 300 },      // Mythic
    { tier: 'secret',       at: 800 },      // Elusive
    { tier: 'divine',       at: 2000 },     // Exotic
    { tier: 'cosmic',       at: 20000 },    // Exceptional
    { tier: 'phenomenal',   at: 200000 },   // Phenomenal
    { tier: 'transcendent', at: 1000000 },  // Transcendent
    { tier: 'unstable',     at: 250000000 } // Unstable
  ];

  const order = Object.keys(TIERS);
  const rank = tier => order.indexOf(tier);

  // Counters live in the save data, so each account has its own
  function counters(data) {
    data.pity = data.pity || {};
    for (const r of RULES) {
      if (typeof data.pity[r.tier] !== 'number') data.pity[r.tier] = 0;
    }
    return data.pity;
  }

  // Highest rule whose limit is reached on this roll, or null
  function due(data) {
    if (!PITY_ENABLED) return null;
    const c = counters(data);
    let best = null;
    for (const r of RULES) {
      if (c[r.tier] + 1 >= r.at) best = r;
    }
    return best;
  }

  // Roll restricted to auras of at least minRank. Rarer ones still need luck;
  // otherwise a weighted pick inside the minimum tier (more common = more likely).
  function rollAtLeast(minRank) {
    const pool = RNG.byRarity.filter(a => rank(a.tier) >= minRank && !a.event && !a.mutationOf); // rarest first, no event auras or mutations
    for (const a of pool) {
      if (Math.random() < 1 / a.chance) return a;
    }
    const tierAuras = pool.filter(a => rank(a.tier) === minRank);
    const total = tierAuras.reduce((s, a) => s + 1 / a.chance, 0);
    let x = Math.random() * total;
    for (const a of tierAuras) {
      x -= 1 / a.chance;
      if (x <= 0) return a;
    }
    return tierAuras[tierAuras.length - 1];
  }

  // Takes a normal roll result and upgrades it if a guarantee is due.
  function apply(aura, data) {
    const r = due(data);
    if (!r || rank(aura.tier) >= rank(r.tier)) return { aura, pity: null };
    return { aura: rollAtLeast(rank(r.tier)), pity: r.tier };
  }

  // Called after every roll: reset counters the result satisfies, count up the rest.
  function update(data, aura) {
    if (!PITY_ENABLED) return;
    const c = counters(data);
    const ar = rank(aura.tier);
    for (const r of RULES) {
      c[r.tier] = ar >= rank(r.tier) ? 0 : c[r.tier] + 1;
    }
  }

  return { RULES, apply, update, counters, rank, get enabled() { return PITY_ENABLED; } };
})();
