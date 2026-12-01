// Game state for the active account. No DOM code here, so a PC UI can reuse it as-is.

// Set to false to hide the temporary test panel button.
const DEV_MODE = true;

// Auto roll unlocks after this many rolls.
const AUTO_UNLOCK_ROLLS = 100;

const Game = (() => {
  let slot = -1;
  let data = null;

  function migrate(d) {
    d.inventory = d.inventory || {};
    d.achievements = d.achievements || {};
    d.rolls = d.rolls || 0;
    d.best = d.best || null;
    // Auras ever found stay "discovered" even when crafting uses them all up
    d.discovered = d.discovered || {};
    for (const [id, n] of Object.entries(d.inventory)) if (n > 0) d.discovered[id] = true;
    return d;
  }

  function start(i) {
    const d = Storage.load(i);
    if (!d) return false;
    slot = i;
    data = migrate(d);
    return true;
  }

  function stop() {
    slot = -1;
    data = null;
  }

  // Applies a roll result to the account and saves it.
  function record(aura, { save = true } = {}) {
    data.rolls++;
    const prev = data.inventory[aura.id] || 0;
    const wasKnown = prev > 0 || !!(data.discovered && data.discovered[aura.id]); // used-up auras aren't "new" again
    data.inventory[aura.id] = prev + 1;
    data.discovered = data.discovered || {};
    data.discovered[aura.id] = true;
    if (typeof Pity !== 'undefined') Pity.update(data, aura);
    const coins = typeof auraCoins === 'function' ? auraCoins(aura) : 0;
    data.coins = (data.coins || 0) + coins;

    const isRarest = aura.id === RNG.rarest.id;
    let firstRarest = false;
    // Key includes the aura id, so adding a new rarest aura later gives a fresh achievement.
    const achKey = 'rarest_' + aura.id;
    if (isRarest && !data.achievements[achKey]) {
      data.achievements[achKey] = Date.now();
      firstRarest = true;
    }

    const best = getAura(data.best);
    if (!best || aura.chance > best.chance) data.best = aura.id;

    if (save) persist();
    return { aura, isNew: !wasKnown, count: prev + 1, isRarest, firstRarest, coins };
  }

  // Normal roll for the active account (with the hidden pity guarantee if present).
  function nextAura() {
    const deviceLuck = typeof Devices !== 'undefined' ? Devices.luckBonus(data) : 0;
    const luck = typeof Potions !== 'undefined' ? Potions.takeRollLuck(data, deviceLuck) : 1 + deviceLuck;
    const glitch = typeof GlitchEvent !== 'undefined' && GlitchEvent.active();
    // The Glitch event secretly multiplies luck; it is not shown anywhere
    // The Null event doubles all luck and boosts the Null aura even more
    const nullEv = typeof NullEvent !== 'undefined' && NullEvent.active();
    const evLuck = (glitch ? GLITCH_LUCK : 1) * (nullEv ? NULL_LUCK : 1);
    const base = RNG.roll(luck * evLuck, glitch, nullEv ? NullEvent.auraBoost() : null);
    const res = typeof Pity === 'undefined' ? { aura: base, pity: null } : Pity.apply(base, data);
    res.aura = RNG.mutate(res.aura);
    res.luck = luck;
    return res;
  }

  function persist() {
    if (slot >= 0) Storage.save(slot, data);
  }

  // Discovered auras (found at least once, even if crafting used them up)
  function ownedCount(d = data) {
    const disc = d.discovered || {};
    return AURAS.filter(a => disc[a.id] || (d.inventory[a.id] || 0) > 0).length;
  }

  function reset() {
    data.rolls = 0;
    data.inventory = {};
    data.achievements = {};
    data.best = null;
    data.pity = {};
    data.potions = {};
    data.effects = [];
    data.pending = [];
    data.coins = 0;
    data.crates = {};
    data.chests = 0;
    data.rewards = {};
    data.chestRun = null;
    data.shop = null;
    data.devices = {};
    data.discovered = {};
    persist();
  }

  return {
    start, stop, record, persist, nextAura, ownedCount, reset,
    get data() { return data; },
    get slot() { return slot; }
  };
})();
