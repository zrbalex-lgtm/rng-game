// Rewards UI: gift button + badge, rewards menu, crate / chest opening screen, test panel controls.
// Uses the small window.UI helpers exposed by ui.js.

(() => {
  if (typeof Rewards === 'undefined' || typeof UI === 'undefined') return;
  const $ = s => document.querySelector(s);

  const el = {
    btn: $('#btn-rewards'),
    modal: $('#modal-rewards'),
    cards: $('#reward-cards'),
    items: $('#reward-items'),
    loot: $('#loot'),
    title: $('#loot-title'),
    box: $('#loot-box'),
    tier: $('#loot-tier'),
    dots: $('#loot-dots'),
    hint: $('#loot-hint'),
    list: $('#loot-list'),
    collect: $('#loot-collect'),
    devModal: $('#modal-dev'),
    devChest: $('#dev-chest')
  };

  let chest = null;   // { run, real } while a chest is being tapped

  const fmt = n => n.toLocaleString('en-US');
  const tierColor = id => (TIERS[id] ? TIERS[id].color : '#ffffff');
  const tierLabel = id => (TIERS[id] ? TIERS[id].label : id);

  function fmtLeft(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    return `${m}m ${s % 60}s`;
  }

  function rewardSummary(period) {
    const r = REWARDS[period];
    const parts = Object.entries(r.potions).map(([id, n]) => `${n}× ${Potions.get(id).name}`);
    parts.push(`1× ${CRATES[r.crate].name}`, '1× Random Chest');
    return parts.join(', ');
  }

  // ---------- Rewards menu ----------

  function renderRewards() {
    const d = Game.data;
    if (!d) return;
    Rewards.state(d);
    el.cards.innerHTML = '';
    const colors = { daily: tierColor('epic'), weekly: tierColor('legendary'), monthly: tierColor('mythic') };
    for (const period of PERIODS) {
      const card = document.createElement('div');
      card.className = 'reward-card';
      card.style.setProperty('--c', colors[period]);
      const info = document.createElement('div');
      info.className = 'reward-info';
      const name = document.createElement('div');
      name.className = 'reward-name';
      name.textContent = REWARDS[period].name;
      const desc = document.createElement('div');
      desc.className = 'reward-desc';
      desc.textContent = rewardSummary(period);
      info.append(name, desc);
      card.appendChild(info);
      if (Rewards.canClaim(d, period)) {
        card.appendChild(UI.makeBtn('Claim', 'btn small primary', () => claim(period)));
      } else {
        const wait = document.createElement('div');
        wait.className = 'reward-wait';
        wait.textContent = 'in ' + fmtLeft(Rewards.nextReset(period) - new Date());
        card.appendChild(wait);
      }
      el.cards.appendChild(card);
    }
    renderItems();
  }

  function itemRow(text, color, btnText, onClick) {
    const row = document.createElement('div');
    row.className = 'reward-card';
    row.style.setProperty('--c', color);
    const info = document.createElement('div');
    info.className = 'reward-info';
    const name = document.createElement('div');
    name.className = 'reward-name';
    name.textContent = text;
    info.appendChild(name);
    row.append(info, UI.makeBtn(btnText, 'btn small primary', onClick));
    el.items.appendChild(row);
  }

  function renderItems() {
    const d = Game.data;
    el.items.innerHTML = '';
    if (d.chestRun) itemRow(`${tierLabel(CHEST_ORDER[d.chestRun.i])} Chest (unfinished)`, tierColor(CHEST_ORDER[d.chestRun.i]), 'Continue', () => startChest(true));
    if (d.chests > 0) itemRow(`Random Chest ×${d.chests}`, tierColor('uncommon'), 'Open', () => startChest(true));
    for (const type of Object.keys(CRATES)) {
      const n = d.crates[type] || 0;
      if (n > 0) itemRow(`${CRATES[type].name} ×${n}`, tierColor(CRATES[type].tier), 'Open', () => openCrate(type, false));
    }
    if (!el.items.children.length) {
      const empty = document.createElement('div');
      empty.className = 'potion-empty';
      empty.textContent = 'Nothing to open right now.';
      el.items.appendChild(empty);
    }
  }

  function updateBadge() {
    const on = !!Game.data && Rewards.anythingWaiting(Game.data);
    el.btn.classList.toggle('has-badge', on);
  }

  // ---------- Loot screen ----------

  function showLoot(title, color, label) {
    el.title.textContent = title;
    el.box.className = 'box';
    el.box.style.setProperty('--c', color);
    el.tier.style.setProperty('--c', color);
    el.tier.textContent = label;
    el.dots.innerHTML = '';
    el.hint.textContent = '';
    el.list.innerHTML = '';
    el.collect.style.display = 'none';
    el.loot.classList.add('show');
    el.loot.setAttribute('aria-hidden', 'false');
  }

  function lootRow(text, color) {
    const row = document.createElement('div');
    row.className = 'loot-row';
    row.style.setProperty('--c', color);
    row.textContent = text;
    el.list.appendChild(row);
  }

  function listLoot(loot) {
    if (loot.coins) lootRow(`+${fmt(loot.coins)} coins`, '#ffd36b');
    for (const [id, n] of Object.entries(loot.potions)) {
      const p = Potions.get(id);
      lootRow(`${p.name} ×${n}`, p.color);
    }
    el.collect.style.display = '';
  }

  function hideLoot() {
    pendingCrate = null;
    el.loot.classList.remove('show');
    el.loot.setAttribute('aria-hidden', 'true');
    chest = null;
    UI.updateHud();
    if (el.modal.classList.contains('open')) renderRewards();
    updateBadge();
  }

  // ---------- Actions ----------

  function claim(period) {
    const res = Rewards.claim(Game.data, period);
    if (!res) return;
    Game.persist();
    const crate = CRATES[res.crate];
    showLoot(REWARDS[period].name, tierColor(crate.tier), 'Claimed!');
    el.box.classList.add('open');
    for (const [id, n] of Object.entries(res.potions)) {
      const p = Potions.get(id);
      lootRow(`${p.name} ×${n}`, p.color);
    }
    lootRow(`${crate.name} ×1`, tierColor(crate.tier));
    lootRow('Random Chest ×1', tierColor('uncommon'));
    el.collect.style.display = '';
    renderRewards();
    updateBadge();
    // Tapping the box here opens the crate straight away
    el.box.classList.remove('open');
    el.hint.textContent = `Tap the box to open your ${crate.name}!`;
    pendingCrate = { type: res.crate, free: false };
  }

  // Shows a closed crate; one tap on it opens it
  let pendingCrate = null;   // { type, free }

  function openCrate(type, free) {
    const d = Rewards.state(Game.data);
    if (!free && !(d.crates[type] > 0)) return;
    const crate = CRATES[type];
    showLoot(crate.name, tierColor(crate.tier), crate.name);
    el.hint.textContent = 'Tap to open!';
    pendingCrate = { type, free };
  }

  function tapCrate() {
    const { type, free } = pendingCrate;
    pendingCrate = null;
    const loot = Rewards.openCrate(Game.data, type, free);
    if (!loot) return hideLoot();
    Game.persist();
    el.hint.textContent = '';
    el.box.classList.add('pop', 'open');
    el.loot.classList.remove('flash');
    void el.loot.offsetWidth;
    el.loot.classList.add('flash');
    listLoot(loot);
  }

  // real = uses a chest from the account; otherwise a test chest starting at startTier
  function startChest(real, startTier = 0) {
    let run;
    if (real) {
      run = Rewards.startChest(Game.data);
      if (!run) return;
      Game.persist();
    } else {
      run = { i: startTier, taps: 0 };
    }
    chest = { run, real };
    const id = CHEST_ORDER[run.i];
    showLoot(real ? 'Random Chest' : 'Test Chest', tierColor(id), `${tierLabel(id)} Chest`);
    renderChest();
  }

  function renderChest() {
    const { run } = chest;
    const id = CHEST_ORDER[run.i];
    el.box.style.setProperty('--c', tierColor(id));
    el.tier.style.setProperty('--c', tierColor(id));
    el.tier.textContent = `${tierLabel(id)} Chest`;
    el.dots.innerHTML = '';
    for (let i = 0; i < CHEST_TAPS; i++) {
      const dot = document.createElement('span');
      if (i < run.taps) dot.className = 'used';
      el.dots.appendChild(dot);
    }
    if (run.taps < CHEST_TAPS) el.hint.textContent = `Tap the chest! (${CHEST_TAPS - run.taps} left)`;
    else el.hint.textContent = 'Tap to open!';
  }

  function tapBox() {
    if (pendingCrate) {
      el.list.innerHTML = '';
      el.title.textContent = CRATES[pendingCrate.type].name;
      el.tier.textContent = CRATES[pendingCrate.type].name;
      return tapCrate();
    }
    if (!chest || el.box.classList.contains('open')) return;
    const { run, real } = chest;
    if (run.taps < CHEST_TAPS) {
      const up = Rewards.tapChest(run);
      if (real) Game.persist();
      el.box.classList.remove('tap', 'up');
      void el.box.offsetWidth; // restart animation
      el.box.classList.add(up ? 'up' : 'tap');
      if (up) {
        el.loot.classList.remove('flash');
        void el.loot.offsetWidth;
        el.loot.classList.add('flash');
      }
      renderChest();
      if (up) el.hint.textContent = `UPGRADE! ${tierLabel(CHEST_ORDER[run.i])}!`;
      return;
    }
    // Sixth tap: open it
    const loot = Rewards.openChest(Game.data, run);
    if (real) Game.persist();
    el.box.classList.add('open');
    el.dots.innerHTML = '';
    el.hint.textContent = '';
    listLoot(loot);
  }

  el.box.addEventListener('click', tapBox);
  el.collect.addEventListener('click', hideLoot);
  el.btn.addEventListener('click', () => { renderRewards(); UI.openModal(el.modal); });

  // ---------- Test panel ----------

  CHEST_ORDER.forEach((id, i) => {
    const o = document.createElement('option');
    o.value = i;
    o.textContent = `${tierLabel(id)} Chest`;
    el.devChest.appendChild(o);
  });

  el.devModal.addEventListener('click', e => {
    const btn = e.target.closest('[data-dev]');
    if (!btn || !Game.data) return;
    const act = btn.dataset.dev;
    if (act === 'rw-reset') {
      Rewards.resetClaim(Game.data, btn.dataset.period);
      Game.persist();
      updateBadge();
      UI.toast(`${REWARDS[btn.dataset.period].name} can be claimed again`);
    } else if (act === 'rw-crate') {
      const types = Object.keys(CRATES);
      UI.closeModal(el.devModal);
      openCrate(types[Math.floor(Math.random() * types.length)], true);
    } else if (act === 'rw-chest') {
      UI.closeModal(el.devModal);
      startChest(false, +el.devChest.value);
    } else if (act === 'rw-givechest') {
      Rewards.state(Game.data).chests++;
      Game.persist();
      updateBadge();
      UI.toast('Got 1 Random Chest');
    } else if (act === 'rw-coins') {
      Rewards.state(Game.data).coins += 10000;
      Game.persist();
      UI.updateHud();
      UI.toast('+10,000 coins');
    }
  });

  // Countdown refresh + badge check (dates can roll over while the game is open)
  setInterval(() => {
    updateBadge();
    if (el.modal.classList.contains('open')) renderRewards();
  }, 1000);
  document.addEventListener('hud-updated', updateBadge);
  updateBadge();
})();
