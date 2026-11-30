// Glitch event (no DOM code here).
// Every full hour there is a 1% chance that a Glitch event runs for the first 10 minutes of that hour.
// The chance is decided by the hour itself (seeded), so every device agrees and reloading can't re-roll it.
// While it runs:
//   - the Glitch aura can drop (it can never drop outside the event),
//   - all luck is secretly multiplied by GLITCH_LUCK (not shown anywhere in the game).

const GLITCH_CHANCE = 0.01;            // per hour
const GLITCH_DURATION = 10 * 60 * 1000; // 10 minutes
const GLITCH_LUCK = 4;                  // hidden luck boost during the event
const HOUR = 60 * 60 * 1000;

const GlitchEvent = (() => {
  const TEST_KEY = 'auraRng.glitchTest'; // test panel: forced start/stop

  // Small deterministic hash -> 0..1 for an hour number
  function hourRandom(hour) {
    let x = (hour ^ 0x5bd1e995) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
    x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
    x = (x ^ (x >>> 15)) >>> 0;
    return x / 4294967296;
  }

  function naturalActive(now) {
    const hour = Math.floor(now / HOUR);
    return hourRandom(hour) < GLITCH_CHANCE && now - hour * HOUR < GLITCH_DURATION;
  }

  function readTest() {
    try { return JSON.parse(localStorage.getItem(TEST_KEY)) || null; } catch (e) { return null; }
  }

  function writeTest(v) {
    try {
      if (v) localStorage.setItem(TEST_KEY, JSON.stringify(v));
      else localStorage.removeItem(TEST_KEY);
    } catch (e) {}
  }

  function active(now = Date.now()) {
    const test = readTest();
    if (test && now < test.until) return test.mode === 'on';
    return naturalActive(now);
  }

  // When the current event ends (ms timestamp), or 0 if none is running
  function endsAt(now = Date.now()) {
    if (!active(now)) return 0;
    const test = readTest();
    if (test && test.mode === 'on' && now < test.until) return test.until;
    return Math.floor(now / HOUR) * HOUR + GLITCH_DURATION;
  }

  // Hidden luck multiplier for rolls
  function luck(now = Date.now()) {
    return active(now) ? GLITCH_LUCK : 1;
  }

  // Test panel
  function startTest() {
    writeTest({ mode: 'on', until: Date.now() + GLITCH_DURATION });
  }

  function stopTest() {
    const now = Date.now();
    // Suppress until the end of the current hour so a natural event can't keep running
    writeTest({ mode: 'off', until: Math.floor(now / HOUR) * HOUR + HOUR });
  }

  return { active, endsAt, luck, startTest, stopTest, hourRandom };
})();
