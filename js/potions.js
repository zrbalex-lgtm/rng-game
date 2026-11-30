// Potions: definitions and active effects. No DOM code here.
//
// Kinds:
//   luck  - timed, multiplies luck. Several active luck potions add up: ×2 and ×3 = ×4 total.
//   speed - timed, makes rolling faster. The strongest active one counts.
//   next  - boosts only the next roll's luck (multiplied with any timed luck).
// Using a timed potion that is already active adds its time to the running effect.
// Durations are in seconds and only count down while the game is open and visible.

const POTIONS = [
  { id: 'luck1',   name: 'Lucky Potion I',   kind: 'luck',  mult: 1.5,    duration: 180, color: '#6ee7a8' },
  { id: 'luck2',   name: 'Lucky Potion II',  kind: 'luck',  mult: 2,      duration: 120, color: '#4fe08a' },
  { id: 'luck3',   name: 'Lucky Potion III', kind: 'luck',  mult: 3,      duration: 90,  color: '#2fd17a' },
  { id: 'luck4',   name: 'Lucky Potion IV',  kind: 'luck',  mult: 5,      duration: 45,  color: '#14b866' },
  { id: 'speed1',  name: 'Speed Potion I',   kind: 'speed', mult: 1.25,   duration: 180, color: '#7fdcff' },
  { id: 'speed2',  name: 'Speed Potion II',  kind: 'speed', mult: 1.5,    duration: 120, color: '#4fc8ff' },
  { id: 'speed3',  name: 'Speed Potion III', kind: 'speed', mult: 2,      duration: 60,  color: '#2aa8ff' },
  { id: 'godly',   name: 'Godly Potion',     kind: 'next',  mult: 10000,  color: '#fff0a8' },
  { id: 'fortune', name: 'Fortune Drop',     kind: 'next',  mult: 60000,  color: '#ffd36b' },
  { id: 'miracle', name: 'Miracle Drop',     kind: 'next',  mult: 200000, color: '#ff8cf0' }
];

function formatTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function formatMult(m) {
  return '×' + m.toLocaleString('en-US');
}

const Potions = (() => {
  function get(id) {
    return POTIONS.find(p => p.id === id) || null;
  }

  function describe(p) {
    if (p.kind === 'luck') return `${formatMult(p.mult)} luck for ${formatTime(p.duration * 1000)}`;
    if (p.kind === 'speed') return `${formatMult(p.mult)} roll speed for ${formatTime(p.duration * 1000)}`;
    return `${formatMult(p.mult)} luck on your next roll`;
  }

  // Makes sure the save has the potion fields
  function state(data) {
    data.potions = data.potions || {};   // potionId -> count owned
    data.effects = data.effects || [];   // [{ id, kind, mult, left (ms) }]
    data.pending = data.pending || [];   // next-roll multipliers waiting to be used
    return data;
  }

  function give(data, id, n = 1) {
    state(data);
    data.potions[id] = (data.potions[id] || 0) + n;
  }

  function use(data, id) {
    state(data);
    const p = get(id);
    if (!p || !(data.potions[id] > 0)) return false;
    data.potions[id]--;
    if (!data.potions[id]) delete data.potions[id];

    if (p.kind === 'next') {
      data.pending.push(p.mult);
      data.pending.sort((a, b) => b - a); // strongest is used first
    } else {
      const active = data.effects.find(e => e.id === id);
      if (active) active.left += p.duration * 1000;
      else data.effects.push({ id, kind: p.kind, mult: p.mult, left: p.duration * 1000 });
    }
    return true;
  }

  // Counts down timed effects. Returns the potions that just ran out.
  function tick(data, ms) {
    state(data);
    const ended = [];
    for (const e of data.effects) {
      e.left -= ms;
      if (e.left <= 0) ended.push(get(e.id));
    }
    if (ended.length) data.effects = data.effects.filter(e => e.left > 0);
    return ended;
  }

  function timedLuck(data) {
    state(data);
    return 1 + data.effects.filter(e => e.kind === 'luck').reduce((s, e) => s + (e.mult - 1), 0);
  }

  function speed(data) {
    state(data);
    return Math.max(1, ...data.effects.filter(e => e.kind === 'speed').map(e => e.mult));
  }

  // Luck for the next roll; uses up one waiting next-roll potion if there is one.
  // extra = permanent device luck (0.25 = +25%), added like another luck potion
  function takeRollLuck(data, extra = 0) {
    state(data);
    const next = data.pending.length ? data.pending.shift() : 1;
    return (timedLuck(data) + extra) * next;
  }

  return { get, describe, state, give, use, tick, timedLuck, speed, takeRollLuck };
})();
