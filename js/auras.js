// Aura and tier definitions. Pure data, no DOM code.
// "chance" means "1 in N". The aura with the smallest chance is the base (fallback) aura.

const TIERS = {
  common:    { label: 'Common',    color: '#b8c0cc' },
  uncommon:  { label: 'Uncommon',  color: '#6ee7a8' },
  rare:      { label: 'Rare',      color: '#5aa9ff' },
  epic:      { label: 'Epic',      color: '#b77bff' },
  legendary: { label: 'Legendary', color: '#ffb347' },
  mythic:    { label: 'Mythic',    color: '#ff5a7a' },
  secret:    { label: 'Secret',    color: '#fff27a' },
  divine:    { label: 'Divine',    color: '#7ff5ff' },
  cosmic:    { label: 'Cosmic',    color: '#ff8cf0' }
};

const AURAS = [
  { id: 'dust',        name: 'Dust',              chance: 2,    tier: 'common' },
  { id: 'ember',       name: 'Ember',             chance: 4,    tier: 'common' },
  { id: 'frostbite',   name: 'Frostbite',         chance: 8,    tier: 'uncommon' },
  { id: 'static',      name: 'Static',            chance: 12,   tier: 'uncommon' },
  { id: 'verdant',     name: 'Verdant',           chance: 16,   tier: 'uncommon' },
  { id: 'tidecaller',  name: 'Tidecaller',        chance: 25,   tier: 'rare' },
  { id: 'solarflare',  name: 'Solar Flare',       chance: 40,   tier: 'rare' },
  { id: 'nightshade',  name: 'Nightshade',        chance: 60,   tier: 'epic' },
  { id: 'stormbringer',name: 'Stormbringer',      chance: 100,  tier: 'epic' },
  { id: 'crystalline', name: 'Crystalline',       chance: 150,  tier: 'legendary' },
  { id: 'bloodmoon',   name: 'Blood Moon',        chance: 250,  tier: 'legendary' },
  { id: 'celestial',   name: 'Celestial',         chance: 400,  tier: 'mythic' },
  { id: 'voidwalker',  name: 'Void Walker',       chance: 600,  tier: 'mythic' },
  { id: 'eclipse',     name: 'Eclipse Sovereign', chance: 1000, tier: 'secret' },

  // Added in update 2
  { id: 'prism',       name: 'Prism',             chance: 75,    tier: 'epic' },
  { id: 'phantom',     name: 'Phantom',           chance: 300,   tier: 'legendary' },
  { id: 'starfall',    name: 'Starfall',          chance: 750,   tier: 'mythic' },
  { id: 'abyssal',     name: 'Abyssal Tide',      chance: 1500,  tier: 'secret' },
  { id: 'seraphim',    name: 'Seraphim',          chance: 2048,  tier: 'divine' },
  { id: 'chronos',     name: 'Chronos',           chance: 3000,  tier: 'divine' },
  { id: 'nebulacrown', name: 'Nebula Crown',      chance: 4096,  tier: 'divine' },
  { id: 'oblivion',    name: 'Oblivion',          chance: 6000,  tier: 'cosmic' },
  { id: 'genesis',     name: 'Genesis',           chance: 10000, tier: 'cosmic' },
  { id: 'singularity', name: 'Singularity',       chance: 16384, tier: 'cosmic' }
];

// Rolls at or above this chance get the longer "suspense" animation.
const RARE_THRESHOLD = 100;

function getAura(id) {
  return AURAS.find(a => a.id === id) || null;
}

function formatChance(n) {
  return '1 in ' + n.toLocaleString('en-US');
}
