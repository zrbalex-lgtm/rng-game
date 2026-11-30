// Devices (artifacts): crafted once from auras in the shop's Crafting tab, permanent after that.
// - Crafting uses up the auras (they stay "discovered" in the inventory).
// - Boosts stack additively with potions: +25% device luck with a x2 potion = x2.25 luck.
// No DOM code here.

// recipe: auraId -> how many. luck / speed in percent.
const DEVICES = [
  { id: 'pebble',      name: 'Pebble Device',      luck: 25,  speed: 0,   recipe: { dust: 100, ember: 50, frostbite: 25 } },
  { id: 'breeze',      name: 'Breeze Device',      luck: 0,   speed: 10,  recipe: { static: 500, verdant: 200, stormbringer: 50 } },
  { id: 'rainbow',     name: 'Rainbow Device',     luck: 60,  speed: 0,   recipe: { prism: 150, solarflare: 100, nightshade: 75, luck: 10 } },
  { id: 'lunar',       name: 'Lunar Device',       luck: 100, speed: 0,   recipe: { bloodmoon: 75, celestial: 50, phantom: 30, fortune: 3 } },
  { id: 'shadow',      name: 'Shadow Device',      luck: 150, speed: 0,   recipe: { voidwalker: 100, starfall: 40, eclipse: 5 } },
  { id: 'tide',        name: 'Tide Device',        luck: 175, speed: 0,   recipe: { abyssal: 250, tidecaller: 5000, thunderstorm: 100 } },
  { id: 'clock',       name: 'Clock Device',       luck: 0,   speed: 30,  recipe: { chronos: 300, seraphim: 200, nightshade: 3000 } },
  { id: 'luckdevice',  name: 'Luck Device',        luck: 177, speed: 0,   recipe: { luck: 777, fortune: 77, jackpot: 7 } },
  { id: 'storm',       name: 'Storm Device',       luck: 200, speed: 10,  recipe: { thunderstorm: 400, nebulacrown: 150, oblivion: 25 } },
  { id: 'bloom',       name: 'Bloom Device',       luck: 250, speed: 0,   recipe: { sakura: 250, genesis: 100, luck: 777, fortune: 77 } },
  { id: 'code',        name: 'Code Device',        luck: 300, speed: 40,  recipe: { virtual: 40, virtual_error: 1, static: 10000 } },
  { id: 'magma',       name: 'Magma Device',       luck: 350, speed: 0,   recipe: { volcano: 300, nuclear: 50, nuclear_meltdown: 2 } },
  { id: 'cosmos',      name: 'Cosmos Device',      luck: 450, speed: 0,   recipe: { singularity: 150, blackhole: 60, singularity_collapse: 2, blackhole_whitehole: 1 } },
  { id: 'nova',        name: 'Nova Device',        luck: 600, speed: 20,  recipe: { supernova: 80, bounded: 30, phoenix: 15, bounded_unbound: 1 } },
  { id: 'abyss',       name: 'Abyss Device',       luck: 800, speed: 0,   recipe: { leviathan: 10, phoenix: 25, abyssal: 500, thesingularity: 1 } },
  { id: 'purple',      name: 'Purple Device',      luck: 1200, speed: 60, recipe: { hollowpurple: 8, hollowpurple_overload: 1, leviathan: 5, thesingularity: 2 } },
  { id: 'singularity', name: 'Singularity Device', luck: 2000, speed: 100, recipe: { bigbang: 1, blackhole_whitehole: 2, bounded: 12, supernova: 100, blackhole: 250, seraphim: 1000, voidwalker: 2000, thesingularity: 3 } }
];

const Devices = (() => {
  function get(id) {
    return DEVICES.find(d => d.id === id) || null;
  }

  function state(d) {
    d.devices = d.devices || {};   // deviceId -> timestamp crafted
    return d;
  }

  // [{ id, need, have, exists }] for one device
  function progress(d, dev) {
    return Object.entries(dev.recipe).map(([id, need]) => ({
      id, need, have: (d.inventory[id] || 0), exists: !!getAura(id)
    }));
  }

  function crafted(d, id) {
    return !!state(d).devices[id];
  }

  function canCraft(d, id) {
    const dev = get(id);
    if (!dev || crafted(d, id)) return false;
    return progress(d, dev).every(p => p.exists && p.have >= p.need);
  }

  function craft(d, id) {
    if (!canCraft(d, id)) return false;
    const dev = get(id);
    for (const [auraId, need] of Object.entries(dev.recipe)) {
      d.discovered = d.discovered || {};
      d.discovered[auraId] = true;     // stays known at 0 copies
      d.inventory[auraId] -= need;
    }
    state(d).devices[id] = Date.now();
    return true;
  }

  // Total permanent bonuses as fractions (0.25 = +25%)
  function luckBonus(d) {
    state(d);
    return DEVICES.reduce((s, dev) => s + (d.devices[dev.id] ? dev.luck : 0), 0) / 100;
  }

  function speedBonus(d) {
    state(d);
    return DEVICES.reduce((s, dev) => s + (d.devices[dev.id] ? dev.speed : 0), 0) / 100;
  }

  return { get, state, progress, crafted, canCraft, craft, luckBonus, speedBonus };
})();
