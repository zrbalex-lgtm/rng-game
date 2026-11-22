// Save slots in localStorage. Up to 3 accounts, each stored under its own key.

const Storage = (() => {
  const KEY = 'auraRng.slot.';
  const SLOTS = 3;

  function load(i) {
    try {
      const raw = localStorage.getItem(KEY + i);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function save(i, data) {
    try {
      localStorage.setItem(KEY + i, JSON.stringify(data));
    } catch (e) {
      // Storage may be full or blocked (private mode); the game keeps working in memory.
    }
  }

  function remove(i) {
    try { localStorage.removeItem(KEY + i); } catch (e) {}
  }

  function create(i, name) {
    const data = {
      version: 1,
      name: name,
      rolls: 0,
      inventory: {},      // auraId -> count
      achievements: {},   // achievementId -> timestamp
      best: null,         // id of the rarest aura ever rolled
      createdAt: Date.now()
    };
    save(i, data);
    return data;
  }

  return { SLOTS, load, save, remove, create };
})();
