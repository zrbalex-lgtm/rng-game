// Aura and tier definitions. Pure data, no DOM code.
// Names are display-only; ids are used in saves, so never change an id.
// "chance" means "1 in N". The aura with the smallest chance is the base (fallback) aura.

// Mutations: rare variants of an aura. When that aura is rolled, there is a
// 1 in MUTATION_ODDS chance it comes out mutated instead (so it is 50x rarer).
// A mutation can also set its own chance; its odds are then base chance / mutation chance.
const MUTATION_ODDS = 50;

const TIERS = {
  common:    { label: 'Common',    color: '#b8c0cc' },
  uncommon:  { label: 'Uncommon',  color: '#6ee7a8' },
  rare:      { label: 'Rare',      color: '#5aa9ff' },
  epic:      { label: 'Epic',      color: '#b77bff' },
  legendary: { label: 'Legendary', color: '#ffb347' },
  mythic:    { label: 'Mythic',    color: '#ff5a7a' },
  secret:    { label: 'Elusive',    color: '#fff27a' },
  divine:    { label: 'Exotic',    color: '#7ff5ff' },
  cosmic:    { label: 'Exceptional',    color: '#ff8cf0' },
  phenomenal: { label: 'Phenomenal',    color: '#00ffc8' },
  transcendent: { label: 'Transcendent', color: '#b26bff' },
  unstable:  { label: 'Unstable',       color: '#ff5c8a' },
  glitched:  { label: 'Glitched',       color: '#b6ff00' }
};

const AURAS = [
  { id: 'dust',        name: 'Pebble',              chance: 2,    tier: 'common' },
  { id: 'ember',       name: 'Spark',             chance: 4,    tier: 'common' },
  { id: 'frostbite',   name: 'Frost',         chance: 8,    tier: 'uncommon' },
  { id: 'static',      name: 'Breeze',            chance: 12,   tier: 'uncommon' },
  { id: 'verdant',     name: 'Leaf',           chance: 16,   tier: 'uncommon' },
  { id: 'tidecaller',  name: 'Ripple',        chance: 25,   tier: 'rare' },
  { id: 'solarflare',  name: 'Sunbeam',       chance: 40,   tier: 'rare' },
  { id: 'nightshade',  name: 'Dusk',        chance: 60,   tier: 'epic' },
  { id: 'stormbringer',name: 'Raincloud',      chance: 100,  tier: 'epic' },
  { id: 'crystalline', name: 'Crystal',       chance: 150,  tier: 'legendary' },
  { id: 'bloodmoon',   name: 'Moonlight',        chance: 250,  tier: 'legendary' },
  { id: 'celestial',   name: 'Starlight',         chance: 400,  tier: 'mythic' },
  { id: 'voidwalker',  name: 'Shadow',       chance: 600,  tier: 'mythic' },
  { id: 'eclipse',     name: 'Eclipse', chance: 1000, tier: 'secret' },

  // Added in update 2
  { id: 'prism',       name: 'Rainbow',             chance: 75,    tier: 'epic' },
  { id: 'phantom',     name: 'Mist',           chance: 300,   tier: 'legendary' },
  { id: 'starfall',    name: 'Shooting Star',          chance: 750,   tier: 'mythic' },
  { id: 'abyssal',     name: 'Deep Sea',      chance: 1500,  tier: 'secret' },
  { id: 'seraphim',    name: 'Halo',          chance: 2048,  tier: 'divine' },
  { id: 'chronos',     name: 'Hourglass',           chance: 3000,  tier: 'divine' },
  { id: 'nebulacrown', name: 'Nebula',      chance: 4096,  tier: 'divine' },
  { id: 'oblivion',    name: 'Comet',          chance: 6000,  tier: 'cosmic' },
  { id: 'genesis',     name: 'Aurora',           chance: 10000, tier: 'cosmic' },
  { id: 'singularity', name: 'Galaxy',       chance: 16384, tier: 'cosmic' },

  // Added in update 3
  // Lucky auras (ingredients for future crafting)
  { id: 'luck',         name: 'Luck',          chance: 77,      tier: 'epic' },
  { id: 'fortune',      name: 'Fortune',       chance: 777,     tier: 'mythic' },
  // Added in batch 1
  { id: 'thunderstorm', name: 'Thunderstorm',  chance: 2500,    tier: 'divine' },
  { id: 'sakura',       name: 'Sakura',        chance: 5000,    tier: 'cosmic' },
  { id: 'jackpot',      name: 'Jackpot',       chance: 7777,    tier: 'cosmic' },
  { id: 'volcano',      name: 'Volcano',       chance: 8000,    tier: 'cosmic' },
  { id: 'blackhole',    name: 'Black Hole',    chance: 30000,   tier: 'cosmic' },
  { id: 'nuclear',      name: 'Nuclear',       chance: 48000,   tier: 'cosmic' },
  // Added in batch 2
  { id: 'supernova',    name: 'Supernova',     chance: 75000,   tier: 'cosmic' },
  { id: 'phoenix',      name: 'Phoenix',       chance: 150000,  tier: 'phenomenal' },
  { id: 'leviathan',    name: 'Leviathan',     chance: 500000,  tier: 'phenomenal' },
  { id: 'null',         name: 'Null',          chance: 720000,  tier: 'phenomenal' },
  { id: 'bounded',      name: 'Bounded',       chance: 100000,  tier: 'phenomenal' },
  { id: 'virtual',      name: 'Virtual',       chance: 240000,  tier: 'phenomenal' },
  { id: 'hollowpurple', name: 'Hollow Purple', chance: 1000000, tier: 'transcendent' },
  { id: 'thesingularity', name: 'Singularity',   chance: 1200000, tier: 'transcendent' },

  // Added in batch 3
  { id: 'bigbang',      name: 'Big Bang',      chance: 5000000,   tier: 'transcendent' },
  { id: 'velocity',     name: 'Velocity',      chance: 7120780,   tier: 'transcendent' },
  { id: 'omega',        name: 'Omega',         chance: 9999999,   tier: 'transcendent' },
  { id: 'dimension',    name: 'Dimension',     chance: 15000000,  tier: 'transcendent' },
  { id: 'multiverse',   name: 'Multiverse',    chance: 20000000,  tier: 'transcendent' },
  { id: 'infinity',     name: 'Infinity',      chance: 100000000, tier: 'unstable' },

  // Mutations (see MUTATION_ODDS)
  { id: 'virtual_error',   name: 'Virtual: Error',   chance: 240000 * MUTATION_ODDS, tier: 'phenomenal', mutationOf: 'virtual' },
  { id: 'bounded_unbound', name: 'Bounded: Unbound', chance: 100000 * MUTATION_ODDS, tier: 'phenomenal', mutationOf: 'bounded' },
  { id: 'hollowpurple_overload', name: 'Hollow Purple: Overload', chance: 1000000 * MUTATION_ODDS, tier: 'transcendent', mutationOf: 'hollowpurple' },
  { id: 'nuclear_meltdown', name: 'Nuclear: Meltdown', chance: 48000 * MUTATION_ODDS, tier: 'cosmic', mutationOf: 'nuclear' },
  { id: 'singularity_collapse', name: 'Galaxy: Collapse', chance: 16384 * MUTATION_ODDS, tier: 'cosmic', mutationOf: 'singularity' },
  { id: 'blackhole_whitehole', name: 'Black Hole: White Hole', chance: 30000 * MUTATION_ODDS, tier: 'cosmic', mutationOf: 'blackhole' },
  { id: 'shadow_monarch', name: 'Shadow: Monarch', chance: 1200000000, tier: 'unstable', mutationOf: 'voidwalker' },
  { id: 'null_nihility', name: 'Null: Nihility', chance: 720000 * MUTATION_ODDS, tier: 'phenomenal', mutationOf: 'null' },

  // Event-only: can drop only during a Glitch event (see events.js)
  { id: 'glitch',       name: 'Glitch',        chance: 404404404, tier: 'glitched', event: 'glitch' }
];

// Auras at or above this chance (1 in N) can have a full-screen cutscene.
const CUTSCENE_THRESHOLD = 1000;

function getAura(id) {
  return AURAS.find(a => a.id === id) || null;
}

function formatChance(n) {
  return '1 in ' + n.toLocaleString('en-US');
}
