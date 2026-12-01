// Roll logic, Sol's RNG style: check auras from rarest to most common,
// each with probability luck / chance. If none hits, the base aura is returned.

const RNG = (() => {
  const byRarity = [...AURAS].sort((a, b) => b.chance - a.chance); // rarest first
  const base = byRarity[byRarity.length - 1];
  const rarest = byRarity[0];

  // glitch = true only during a Glitch event; event auras are skipped otherwise
  // boost = optional { auraId: extra luck multiplier } (e.g. the Null event)
  function roll(luck = 1, glitch = false, boost = null) {
    for (const aura of byRarity) {
      if (aura === base) break;
      if (aura.event && !(aura.event === 'glitch' && glitch)) continue;
      if (aura.mutationOf) continue; // mutations only come from mutate()
      const l = boost && boost[aura.id] ? luck * boost[aura.id] : luck;
      if (Math.random() < l / aura.chance) return aura;
    }
    return base;
  }

  // Aura for the "spinning" part of the animation (purely visual).
  // Uses the real odds (plus active timed luck), so rare auras flash by as rarely as they drop.
  // Avoids showing the same name twice in a row so the spin still looks like it's moving.
  let last = null;
  function randomDisplay(luck = 1) {
    let a = roll(luck);
    for (let i = 0; i < 10 && a === last; i++) a = roll(luck);
    last = a;
    return a;
  }

  // Each mutation has its own odds: base chance / mutation chance
  // (1 in MUTATION_ODDS for the usual 50x-rarer ones, much rarer for e.g. Shadow: Monarch)
  function mutate(aura) {
    for (const m of AURAS) {
      if (m.mutationOf === aura.id && Math.random() < aura.chance / m.chance) return m;
    }
    return aura;
  }

  return { roll, randomDisplay, mutate, rarest, base, byRarity };
})();
