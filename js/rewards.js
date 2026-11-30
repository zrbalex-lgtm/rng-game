// Rewards: coins, crates, chests and daily / weekly / monthly rewards. No DOM code here.
//
// - Every rolled aura gives coins (rarer = more).
// - Crates (Epic / Legendary / Mythic) open straight away into coins + potions.
// - Chests start as Uncommon. Like a star drop: each of 5 taps may upgrade it one step
//   (the chance gets smaller the better it already is); the 6th tap opens it.
// - Daily / weekly / monthly rewards are checked against the device's local date.

// ---------- Coins ----------

// Coins for an aura: square root of its "1 in N", at least 1.
// Pebble 1, Raincloud 10, Galaxy 128, Hollow Purple 1,000, Infinity 10,000.
function auraCoins(aura) {
  return Math.max(1, Math.round(Math.sqrt(aura.chance)));
}

// Average coins per roll with no potions, worked out exactly from the real roll odds.
// Crate and chest coins are defined as "this many rolls' worth", so they stay balanced
// automatically when auras are added.
const COINS_PER_ROLL = (() => {
  const byRarity = AURAS.filter(a => !a.event && !a.mutationOf).sort((a, b) => b.chance - a.chance);
  let miss = 1;
  let total = 0;
  for (const a of byRarity.slice(0, -1)) {
    total += (miss / a.chance) * auraCoins(a);
    miss *= 1 - 1 / a.chance;
  }
  total += miss * auraCoins(byRarity[byRarity.length - 1]);
  return total;
})();

// ---------- Loot tables ----------
// coinRolls: average coins = this many rolls' worth (±25% random)
// count:     how many potions are picked from the pool
// pool:      [potionId, weight] for the picks
// extras:    [potionId, chance] bonus potions rolled on their own

// Weak potions make up the bulk of every drop (tens, hundreds for Unstable);
// the strong ones come from the extras.
const WEAK = [['luck1', 5], ['luck2', 3], ['speed1', 4], ['speed2', 2]];
const MID = [['luck2', 4], ['luck3', 3], ['speed2', 3], ['speed3', 2], ['luck1', 2], ['speed1', 2]];
const HIGH = [['luck3', 4], ['luck4', 2], ['speed3', 3], ['luck2', 3], ['speed2', 2]];

const CRATES = {
  epic: {
    name: 'Epic Crate', tier: 'epic', coinRolls: 1000, count: [8, 14], pool: WEAK,
    extras: [['luck3', 0.4], ['luck4', 0.08]]
  },
  legendary: {
    name: 'Legendary Crate', tier: 'legendary', coinRolls: 4000, count: [22, 35], pool: MID,
    extras: [['luck4', 1], ['luck4', 0.5], ['godly', 0.4]]
  },
  mythic: {
    name: 'Mythic Crate', tier: 'mythic', coinRolls: 15000, count: [50, 75], pool: HIGH,
    extras: [['godly', 1], ['godly', 0.6], ['fortune', 0.35], ['miracle', 0.06]]
  }
};

const CHEST_ORDER = ['uncommon', 'rare', 'epic', 'legendary', 'mythic', 'unstable'];
// Chance to go up one step from each tier (uncommon->rare, rare->epic, ...).
// Mythic -> Unstable is 1.6%: about 1 Unstable chest in ~7,000 chests.
const CHEST_UPGRADE = [0.6, 0.4, 0.25, 0.15, 0.016];
const CHEST_TAPS = 5;

const CHESTS = {
  uncommon: { coinRolls: 100, count: [3, 5], pool: WEAK, extras: [] },
  rare: { coinRolls: 250, count: [6, 10], pool: WEAK, extras: [['luck3', 0.2]] },
  epic: { coinRolls: 600, count: [12, 18], pool: MID, extras: [['luck4', 0.25], ['godly', 0.05]] },
  legendary: {
    coinRolls: 1500, count: [25, 40], pool: MID,
    extras: [['luck4', 1], ['godly', 0.4], ['fortune', 0.05]]
  },
  mythic: {
    coinRolls: 5000, count: [60, 90], pool: HIGH,
    extras: [['godly', 1], ['godly', 1], ['godly', 0.5], ['fortune', 0.4], ['miracle', 0.08]]
  },
  unstable: {
    // The rarest drop in the game: hundreds of potions, a pile of Godly, almost always a Fortune Drop
    coinRolls: 60000, count: [220, 320], pool: HIGH,
    extras: [
      ['godly', 1], ['godly', 1], ['godly', 1], ['godly', 1], ['godly', 1], ['godly', 0.5], ['godly', 0.5],
      ['fortune', 0.92], ['fortune', 0.5], ['fortune', 0.2],
      ['miracle', 0.3], ['miracle', 0.05]
    ]
  }
};

// What each periodic reward gives (every reward also adds 1 random chest)
const REWARDS = {
  daily:   { name: 'Daily reward',   potions: { luck1: 2, speed1: 1 },                       crate: 'epic' },
  weekly:  { name: 'Weekly reward',  potions: { godly: 1, luck2: 2, speed2: 2 },              crate: 'legendary' },
  monthly: { name: 'Monthly reward', potions: { fortune: 1, luck3: 2, luck4: 1, speed3: 2 },  crate: 'mythic' }
};
const PERIODS = ['daily', 'weekly', 'monthly'];

const Rewards = (() => {
  const pad = n => String(n).padStart(2, '0');

  function state(d) {
    d.coins = d.coins || 0;
    d.crates = d.crates || {};     // crateType -> count
    d.chests = d.chests || 0;      // unopened random chests
    d.rewards = d.rewards || {};   // period -> key of the last claim
    if (d.chestRun === undefined) d.chestRun = null; // chest being tapped right now
    return d;
  }

  // ---------- Device date ----------

  // ISO week (weeks start on Monday)
  function isoWeek(date) {
    const t = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = (t.getDay() + 6) % 7;
    t.setDate(t.getDate() - day + 3);            // Thursday of this week
    const firstThu = new Date(t.getFullYear(), 0, 4);
    const week = 1 + Math.round(((t - firstThu) / 86400000 - 3 + ((firstThu.getDay() + 6) % 7)) / 7);
    return `${t.getFullYear()}-W${pad(week)}`;
  }

  function key(period, now = new Date()) {
    if (period === 'daily') return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (period === 'weekly') return isoWeek(now);
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  }

  // When the next reward of this period becomes available (local midnight)
  function nextReset(period, now = new Date()) {
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    if (period === 'daily') return new Date(y, m, d + 1);
    if (period === 'weekly') {
      const toMonday = ((8 - now.getDay()) % 7) || 7;
      return new Date(y, m, d + toMonday);
    }
    return new Date(y, m + 1, 1);
  }

  function canClaim(d, period) {
    state(d);
    return d.rewards[period] !== key(period);
  }

  function claim(d, period) {
    if (!canClaim(d, period)) return null;
    const r = REWARDS[period];
    d.rewards[period] = key(period);
    for (const [id, n] of Object.entries(r.potions)) Potions.give(d, id, n);
    d.crates[r.crate] = (d.crates[r.crate] || 0) + 1;
    d.chests += 1;
    return { potions: { ...r.potions }, crate: r.crate, chests: 1 };
  }

  function resetClaim(d, period) {
    state(d);
    delete d.rewards[period];
  }

  // ---------- Loot ----------

  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

  function pickWeighted(pool) {
    const total = pool.reduce((s, [, w]) => s + w, 0);
    let x = Math.random() * total;
    for (const [id, w] of pool) {
      x -= w;
      if (x <= 0) return id;
    }
    return pool[pool.length - 1][0];
  }

  function rollLoot(table) {
    const loot = { coins: 0, potions: {} };
    loot.coins = Math.round(COINS_PER_ROLL * table.coinRolls * (0.75 + Math.random() * 0.5));
    const n = randInt(table.count[0], table.count[1]);
    for (let i = 0; i < n; i++) {
      const id = pickWeighted(table.pool);
      loot.potions[id] = (loot.potions[id] || 0) + 1;
    }
    for (const [id, chance] of table.extras) {
      if (Math.random() < chance) loot.potions[id] = (loot.potions[id] || 0) + 1;
    }
    return loot;
  }

  function applyLoot(d, loot) {
    state(d);
    d.coins += loot.coins;
    for (const [id, n] of Object.entries(loot.potions)) Potions.give(d, id, n);
  }

  // free = true is used by the test panel (no crate needed)
  function openCrate(d, type, free = false) {
    state(d);
    if (!free) {
      if (!(d.crates[type] > 0)) return null;
      d.crates[type]--;
      if (!d.crates[type]) delete d.crates[type];
    }
    const loot = rollLoot(CRATES[type]);
    applyLoot(d, loot);
    return loot;
  }

  // ---------- Chests (star-drop style) ----------
  // A "run" is { i: tier index in CHEST_ORDER, taps: taps used }.

  // Takes one unopened chest and starts a run, or continues an unfinished one.
  function startChest(d) {
    state(d);
    if (d.chestRun) return d.chestRun;
    if (d.chests <= 0) return null;
    d.chests--;
    d.chestRun = { i: 0, taps: 0 };
    return d.chestRun;
  }

  // One tap: returns true if the chest got better
  function tapChest(run) {
    if (run.taps >= CHEST_TAPS) return false;
    run.taps++;
    if (run.i < CHEST_UPGRADE.length && Math.random() < CHEST_UPGRADE[run.i]) {
      run.i++;
      return true;
    }
    return false;
  }

  function openChest(d, run) {
    const loot = rollLoot(CHESTS[CHEST_ORDER[run.i]]);
    applyLoot(d, loot);
    if (d.chestRun === run) d.chestRun = null;
    return loot;
  }

  function anythingWaiting(d) {
    state(d);
    return PERIODS.some(p => canClaim(d, p)) || d.chests > 0 || !!d.chestRun ||
      Object.values(d.crates).some(n => n > 0);
  }

  return {
    state, key, nextReset, canClaim, claim, resetClaim,
    rollLoot, openCrate, startChest, tapChest, openChest, anythingWaiting
  };
})();
