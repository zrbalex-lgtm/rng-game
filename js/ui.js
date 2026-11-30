// UI layer for the mobile layout. All DOM work lives here.
// For a PC version: keep auras/storage/rng/game, rewrite only this file + CSS.

(() => {
  const $ = s => document.querySelector(s);

  const el = {
    slotList: $('#slot-list'),
    playerName: $('#player-name'),
    rollCount: $('#roll-count'),
    bestAura: $('#best-aura'),
    coinCount: $('#coin-count'),
    card: $('#roll-card'),
    tier: $('#roll-tier'),
    name: $('#roll-name'),
    chance: $('#roll-chance'),
    btnRoll: $('#btn-roll'),
    btnInv: $('#btn-inventory'),
    btnSwitch: $('#btn-switch'),
    btnDev: $('#btn-dev'),
    btnAuto: $('#btn-auto'),
    btnPotions: $('#btn-potions'),
    potModal: $('#modal-potions'),
    potList: $('#potion-list'),
    effects: $('#effects'),
    devPotion: $('#dev-potion'),
    invModal: $('#modal-inventory'),
    invGrid: $('#inv-grid'),
    invProgress: $('#inv-progress'),
    devModal: $('#modal-dev'),
    devSelect: $('#dev-aura'),
    pityBox: $('#pity-box'),
    pityList: $('#pity-list'),
    pityLast: $('#pity-last'),
    pityTier: $('#pity-tier'),
    toastWrap: $('#toast-wrap'),
    ach: $('#achievement'),
    achTitle: $('#ach-title'),
    achName: $('#ach-name'),
    achText: $('#ach-text'),
    achClose: $('#ach-close'),
    achSparks: $('#ach-sparks')
  };

  let rolling = false;
  let lastPity = null; // last guarantee that fired (shown only in the test panel)

  // ---------- Screens ----------

  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  }

  // ---------- Account slots ----------

  function renderSlots() {
    el.slotList.innerHTML = '';
    for (let i = 0; i < Storage.SLOTS; i++) {
      el.slotList.appendChild(buildSlot(i));
    }
  }

  function buildSlot(i) {
    const data = Storage.load(i);
    const slot = document.createElement('div');
    slot.className = 'slot';

    const info = document.createElement('div');
    info.className = 'slot-info';
    const name = document.createElement('div');
    name.className = 'slot-name';
    const meta = document.createElement('div');
    meta.className = 'slot-meta';
    info.append(name, meta);

    const actions = document.createElement('div');
    actions.className = 'slot-actions';
    slot.append(info, actions);

    if (data) {
      name.textContent = data.name; // textContent avoids HTML injection from names
      meta.textContent = `${(data.rolls || 0).toLocaleString('en-US')} rolls · ${Game.ownedCount({ inventory: data.inventory || {}, discovered: data.discovered || {} })}/${AURAS.length} auras`;

      const play = makeBtn('Play', 'btn small primary', () => enterGame(i));
      const del = makeBtn('Delete', 'btn small danger', () => {
        // Two taps to delete, no browser confirm() dialog.
        if (del.classList.contains('armed')) {
          Storage.remove(i);
          renderSlots();
        } else {
          del.classList.add('armed');
          del.textContent = 'Sure?';
          setTimeout(() => { del.classList.remove('armed'); del.textContent = 'Delete'; }, 2500);
        }
      });
      actions.append(play, del);
      slot.addEventListener('click', e => { if (e.target === slot || info.contains(e.target)) enterGame(i); });
    } else {
      slot.classList.add('empty');
      name.textContent = `Slot ${i + 1}`;
      meta.textContent = 'Empty';
      actions.append(makeBtn('New', 'btn small primary', () => showCreateForm(slot, i)));
    }
    return slot;
  }

  function showCreateForm(slot, i) {
    slot.innerHTML = '';
    slot.classList.add('creating');
    const input = document.createElement('input');
    input.className = 'name-input';
    input.maxLength = 16;
    input.placeholder = `Player ${i + 1}`;
    const ok = makeBtn('Create', 'btn small primary', submit);
    const cancel = makeBtn('✕', 'btn small secondary', renderSlots);
    slot.append(input, ok, cancel);
    input.focus();
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });

    function submit() {
      const n = input.value.trim() || `Player ${i + 1}`;
      Storage.create(i, n);
      enterGame(i);
    }
  }

  function makeBtn(text, cls, onClick) {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = text;
    b.addEventListener('click', e => { e.stopPropagation(); onClick(); });
    return b;
  }

  function enterGame(i) {
    if (!Game.start(i)) return;
    resetCard();
    updateHud();
    showScreen('screen-game');
  }

  // ---------- HUD ----------

  function updateHud() {
    const d = Game.data;
    el.playerName.textContent = d.name;
    el.rollCount.textContent = d.rolls.toLocaleString('en-US');
    const best = getAura(d.best);
    el.bestAura.textContent = best ? best.name : '—';
    el.bestAura.style.color = best ? TIERS[best.tier].color : '';
    if (el.coinCount) el.coinCount.textContent = (d.coins || 0).toLocaleString('en-US');
    updateAutoBtn();
    document.dispatchEvent(new Event('hud-updated')); // lets rewards-ui refresh its badge
    renderEffects();
  }

  // ---------- Roll card ----------

  function resetCard() {
    el.card.className = 'roll-card';
    el.card.style.setProperty('--c', TIERS.common.color);
    el.tier.innerHTML = '&nbsp;';
    el.name.textContent = 'Tap Roll';
    el.chance.innerHTML = '&nbsp;';
  }

  function paint(aura, final) {
    el.card.style.setProperty('--c', TIERS[aura.tier].color);
    el.name.textContent = aura.name;
    el.tier.textContent = final ? TIERS[aura.tier].label + (aura.mutationOf ? ' · Mutation' : '') : ' ';
    el.chance.textContent = final ? formatChance(aura.chance) : ' ';
  }

  // Cheap "tick" pulse using the Web Animations API (transform only, GPU friendly).
  function pulse() {
    if (el.name.animate) {
      el.name.animate(
        [{ transform: 'scale(1.12)', opacity: 0.6 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 110, easing: 'ease-out' }
      );
    }
  }

  function startRoll(forced) {
    if (rolling || !Game.data) return;
    rolling = true;
    el.btnRoll.disabled = true;

    // Every roll spins the same way; very rare auras get a cutscene afterwards instead.
    let result = forced;
    if (!result) {
      const next = Game.nextAura();
      result = next.aura;
      renderEffects();
      if (next.pity) lastPity = { tier: next.pity, aura: result.name, roll: Game.data.rolls + 1 };
    }
    const steps = 14;
    let step = 0;
    const speed = rollSpeed();
    // Spin names follow timed luck only (not a waiting next-roll drop)
    const spinLuck = Game.data && typeof Potions !== 'undefined' ? Potions.timedLuck(Game.data) + (typeof Devices !== 'undefined' ? Devices.luckBonus(Game.data) : 0) : 1;
    let delay = 45 / speed; // speed potions shorten the whole spin

    el.card.className = 'roll-card spinning';

    const tick = () => {
      step++;
      if (step >= steps) {
        if (Cutscene.has(result)) Cutscene.play(result, () => reveal(result));
        else reveal(result);
        return;
      }
      paint(RNG.randomDisplay(spinLuck), false);
      pulse();
      delay *= 1.13;
      setTimeout(tick, delay);
    };
    tick();
  }

  function reveal(aura) {
    paint(aura, true);
    el.card.className = `roll-card revealed tier-${aura.tier}`;

    const res = Game.record(aura);
    updateHud();
    if (res.coins) el.chance.textContent = `${formatChance(aura.chance)} · +${res.coins.toLocaleString('en-US')} coins`;

    if (el.devModal.classList.contains('open')) renderPity();
    if (res.isNew) toast(`New aura discovered: ${aura.name}`, TIERS[aura.tier].color);
    if (Game.data.rolls === AUTO_UNLOCK_ROLLS) toast('Auto Roll unlocked!', '#4fd1ff');
    if (res.isRarest) setTimeout(() => showAchievement(aura, res.firstRarest), 450);

    setTimeout(() => {
      rolling = false;
      el.btnRoll.disabled = false;
      scheduleAuto();
    }, 250 / rollSpeed());
  }

  // ---------- Auto roll ----------

  let auto = false;
  let autoTimer = 0;

  function updateAutoBtn() {
    const rolls = Game.data ? Game.data.rolls : 0;
    if (rolls < AUTO_UNLOCK_ROLLS) {
      auto = false;
      el.btnAuto.disabled = true;
      el.btnAuto.classList.remove('on');
      el.btnAuto.textContent = `🔒 ${rolls}/${AUTO_UNLOCK_ROLLS}`;
    } else {
      el.btnAuto.disabled = false;
      el.btnAuto.classList.toggle('on', auto);
      el.btnAuto.textContent = auto ? 'Auto: ON' : 'Auto: OFF';
    }
  }

  // Starts the next auto roll unless something is on screen that needs the player.
  function scheduleAuto() {
    clearTimeout(autoTimer);
    if (!auto || rolling || Cutscene.active || el.ach.classList.contains('show')) return;
    autoTimer = setTimeout(() => { if (auto) startRoll(); }, 400 / rollSpeed());
  }

  function setAuto(on) {
    auto = on;
    clearTimeout(autoTimer);
    updateAutoBtn();
    scheduleAuto();
  }

  // ---------- Potions ----------

  function rollSpeed() {
    if (!Game.data) return 1;
    const potion = typeof Potions !== 'undefined' ? Potions.speed(Game.data) : 1;
    return potion + (typeof Devices !== 'undefined' ? Devices.speedBonus(Game.data) : 0); // devices add on top
  }

  function renderPotions() {
    const d = Potions.state(Game.data);
    el.potList.innerHTML = '';
    const owned = POTIONS.filter(p => d.potions[p.id] > 0);
    if (!owned.length) {
      const empty = document.createElement('div');
      empty.className = 'potion-empty';
      empty.textContent = 'You have no potions yet.';
      el.potList.appendChild(empty);
      return;
    }
    for (const p of owned) {
      const item = document.createElement('div');
      item.className = 'potion-item';
      item.style.setProperty('--c', p.color);
      const info = document.createElement('div');
      info.className = 'potion-info';
      const name = document.createElement('div');
      name.className = 'potion-name';
      name.textContent = p.name;
      const desc = document.createElement('div');
      desc.className = 'potion-desc';
      desc.textContent = Potions.describe(p);
      info.append(name, desc);
      const count = document.createElement('div');
      count.className = 'potion-count';
      count.textContent = `×${d.potions[p.id]}`;
      const btn = makeBtn('Use', 'btn small primary', () => {
        if (!Potions.use(Game.data, p.id)) return;
        Game.persist();
        toast(p.kind === 'next' ? `${p.name}: next roll ${formatMult(p.mult)} luck` : `${p.name} active: ${Potions.describe(p)}`, p.color);
        renderPotions();
        renderEffects();
      });
      item.append(info, count, btn);
      el.potList.appendChild(item);
    }
  }

  // Active effect chips above the roll card
  function renderEffects() {
    el.effects.innerHTML = '';
    if (!Game.data || typeof Potions === 'undefined') return;
    const d = Potions.state(Game.data);
    const chip = (text, color) => {
      const c = document.createElement('div');
      c.className = 'effect-chip';
      c.style.setProperty('--c', color);
      c.textContent = text;
      el.effects.appendChild(c);
    };
    for (const e of d.effects) {
      const p = Potions.get(e.id);
      const what = e.kind === 'luck' ? 'luck' : 'speed';
      chip(`${formatMult(e.mult)} ${what} · ${formatTime(e.left)}`, p ? p.color : '#fff');
    }
    if (d.pending.length) {
      const more = d.pending.length > 1 ? ` (+${d.pending.length - 1})` : '';
      chip(`Next roll ${formatMult(d.pending[0])}${more}`, '#ffd36b');
    }
    if (typeof Devices !== 'undefined') {
      const dl = Math.round(Devices.luckBonus(d) * 100), ds = Math.round(Devices.speedBonus(d) * 100);
      if (dl || ds) chip(`Devices: ${[dl ? `+${dl.toLocaleString('en-US')}% luck` : '', ds ? `+${ds}% speed` : ''].filter(Boolean).join(' · ')}`, '#ffd36b');
    }
    const luck = Potions.timedLuck(d);
    if (d.effects.filter(e => e.kind === 'luck').length > 1) chip(`Total luck ${formatMult(+luck.toFixed(2))}`, '#6ee7a8');
  }

  // Timer for timed potions: only counts while the game screen is open and the page is visible
  let lastTick = performance.now();
  let saveAcc = 0;
  setInterval(() => {
    const now = performance.now();
    const ms = now - lastTick;
    lastTick = now;
    if (!Game.data || document.hidden || typeof Potions === 'undefined') return;
    const ended = Potions.tick(Game.data, ms);
    saveAcc += ms;
    if (ended.length || saveAcc > 5000) {
      Game.persist();
      saveAcc = 0;
    }
    ended.forEach(p => p && toast(`${p.name} wore off`, p.color));
    renderEffects();
  }, 250);

  // ---------- Toasts ----------

  function toast(text, color) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    if (color) t.style.setProperty('--c', color);
    el.toastWrap.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3000);
  }

  // ---------- Rarest aura achievement ----------

  function buildSparks() {
    // Built once; the CSS animation restarts each time the popup is shown.
    const count = 14;
    for (let i = 0; i < count; i++) {
      const s = document.createElement('span');
      const angle = (i / count) * Math.PI * 2;
      const dist = 110 + Math.random() * 50;
      s.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      s.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
      s.style.animationDelay = `${Math.random() * 0.15}s`;
      el.achSparks.appendChild(s);
    }
  }

  function showAchievement(aura, first) {
    el.achTitle.textContent = first ? 'ACHIEVEMENT UNLOCKED' : 'LEGENDARY PULL AGAIN!';
    el.achName.textContent = aura.name;
    el.achText.textContent = first
      ? `You rolled the rarest aura in the game (${formatChance(aura.chance)}). Almost nobody gets this!`
      : `You got the rarest aura again (${formatChance(aura.chance)}). You now own ${Game.data.inventory[aura.id]}.`;
    el.ach.classList.remove('show');
    void el.ach.offsetWidth; // restart CSS animations
    el.ach.classList.add('show');
    el.ach.setAttribute('aria-hidden', 'false');
  }

  function hideAchievement() {
    if (!el.ach.classList.contains('show')) return;
    el.ach.classList.remove('show');
    el.ach.setAttribute('aria-hidden', 'true');
    scheduleAuto();
  }

  // ---------- Inventory ----------

  function renderInventory() {
    const inv = Game.data.inventory;
    el.invGrid.innerHTML = '';
    // Most common first, rarest at the bottom.
    // Mutations are listed right after their normal aura
    const baseChance = a => (a.mutationOf ? getAura(a.mutationOf).chance + 0.5 : a.chance);
    [...AURAS].sort((a, b) => baseChance(a) - baseChance(b)).forEach(aura => {
      const count = inv[aura.id] || 0;
      const known = count > 0 || !!(Game.data.discovered || {})[aura.id];
      const item = document.createElement('div');
      item.className = 'inv-item' + (known ? '' : ' locked');
      item.style.setProperty('--c', TIERS[aura.tier].color);

      const name = document.createElement('div');
      name.className = 'inv-name';
      name.textContent = known ? aura.name : '???';

      const tier = document.createElement('div');
      tier.className = 'inv-tier';
      tier.textContent = known ? TIERS[aura.tier].label + (aura.mutationOf ? ' · Mutation' : '') : (aura.mutationOf ? 'Locked mutation' : 'Locked');

      const chance = document.createElement('div');
      chance.className = 'inv-chance';
      chance.textContent = formatChance(aura.chance);

      const cnt = document.createElement('div');
      cnt.className = 'inv-count';
      cnt.textContent = known ? `×${count.toLocaleString('en-US')}` : '';

      item.append(name, tier, chance, cnt);
      el.invGrid.appendChild(item);
    });
    el.invProgress.textContent = `${Game.ownedCount()}/${AURAS.length}`;
  }

  // ---------- Modals ----------

  function openModal(m) {
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
  }

  function closeModal(m) {
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
  }

  function anyModalOpen() {
    return !!document.querySelector('.modal.open') || el.ach.classList.contains('show') || !!document.querySelector('.loot-overlay.show');
  }

  document.querySelectorAll('.modal').forEach(m => {
    m.addEventListener('click', e => {
      if (e.target === m || e.target.closest('[data-close]')) closeModal(m);
    });
  });

  // ---------- Test panel (temporary) ----------

  // ---------- Pity counters view (test panel only) ----------

  function renderPity() {
    if (!DEV_MODE || typeof Pity === 'undefined' || !Game.data) {
      if (el.pityBox) el.pityBox.style.display = 'none';
      return;
    }
    const c = Pity.counters(Game.data);
    el.pityList.innerHTML = '';
    for (const r of Pity.RULES) {
      const row = document.createElement('div');
      row.className = 'pity-row';
      row.style.setProperty('--c', TIERS[r.tier].color);
      const name = document.createElement('span');
      name.className = 'pity-name';
      name.textContent = TIERS[r.tier].label + '+';
      const count = document.createElement('span');
      count.className = 'pity-count';
      count.textContent = `${c[r.tier].toLocaleString('en-US')} / ${r.at.toLocaleString('en-US')}`;
      const bar = document.createElement('div');
      bar.className = 'pity-bar';
      const fill = document.createElement('div');
      fill.style.width = `${Math.min(100, c[r.tier] / r.at * 100)}%`;
      bar.appendChild(fill);
      row.append(name, count, bar);
      el.pityList.appendChild(row);
    }
    el.pityLast.textContent = Pity.enabled
      ? (lastPity
        ? `Last guarantee: ${TIERS[lastPity.tier].label}+ → ${lastPity.aura} (roll #${lastPity.roll.toLocaleString('en-US')})`
        : 'No guarantee triggered this session')
      : 'Pity is turned OFF (PITY_ENABLED = false)';
  }

  function setupDev() {
    if (!DEV_MODE) {
      el.btnDev.style.display = 'none';
      return;
    }
    POTIONS.forEach(p => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = `${p.name} (${Potions.describe(p)})`;
      el.devPotion.appendChild(o);
    });
    if (typeof Pity !== 'undefined') {
      Pity.RULES.forEach(r => {
        const o = document.createElement('option');
        o.value = r.tier;
        o.textContent = `${TIERS[r.tier].label}+ (${r.at.toLocaleString('en-US')})`;
        el.pityTier.appendChild(o);
      });
    }
    RNG.byRarity.forEach(a => {
      const o = document.createElement('option');
      o.value = a.id;
      o.textContent = `${a.name} (${formatChance(a.chance)})`;
      el.devSelect.appendChild(o);
    });

    el.devModal.addEventListener('click', e => {
      const btn = e.target.closest('[data-dev]');
      if (!btn) return;
      const act = btn.dataset.dev;

      if (act === 'force') {
        closeModal(el.devModal);
        startRoll(getAura(el.devSelect.value));
      } else if (act === 'potion-give') {
        const pot = Potions.get(el.devPotion.value);
        Potions.give(Game.data, pot.id, 1);
        Game.persist();
        toast(`Got 1 ${pot.name}`, pot.color);
      } else if (act === 'potion-all') {
        POTIONS.forEach(pt => Potions.give(Game.data, pt.id, 5));
        Game.persist();
        toast('Got 5 of every potion');
      } else if (act === 'pity-fill') {
        // Sets the counter to one below its limit, so the next normal roll triggers it
        const r = Pity.RULES.find(x => x.tier === el.pityTier.value);
        Pity.counters(Game.data)[r.tier] = r.at - 1;
        Game.persist();
        renderPity();
        toast(`Next roll guarantees ${TIERS[r.tier].label}+`);
      } else if (act === 'bulk') {
        let fresh = 0;
        let best = null;
        let gotRarest = false;
        const before = Game.data.rolls;
        for (let i = 0; i < 100; i++) {
          const next = Game.nextAura();
          if (next.pity) lastPity = { tier: next.pity, aura: next.aura.name, roll: Game.data.rolls + 1 };
          const r = Game.record(next.aura, { save: false });
          if (r.isNew) fresh++;
          if (r.isRarest) gotRarest = true;
          if (!best || r.aura.chance > best.chance) best = r.aura;
        }
        Game.persist();
        updateHud();
        renderPity();
        closeModal(el.devModal);
        toast(`100 rolls: ${fresh} new, best ${best.name}`, TIERS[best.tier].color);
        if (before < AUTO_UNLOCK_ROLLS && Game.data.rolls >= AUTO_UNLOCK_ROLLS) toast('Auto Roll unlocked!', '#4fd1ff');
        if (gotRarest) showAchievement(RNG.rarest, false);
      } else if (act === 'unlock') {
        AURAS.forEach(a => { if (!Game.data.inventory[a.id]) Game.data.inventory[a.id] = 1; });
        Game.data.best = RNG.rarest.id;
        Game.persist();
        updateHud();
        toast('All auras unlocked');
      } else if (act === 'reset') {
        if (btn.classList.contains('armed')) {
          Game.reset();
          resetCard();
          updateHud();
          closeModal(el.devModal);
          toast('Account reset');
        } else {
          btn.classList.add('armed');
          const old = btn.textContent;
          btn.textContent = 'Tap again to confirm';
          setTimeout(() => { btn.classList.remove('armed'); btn.textContent = old; }, 2500);
        }
      }
    });
  }

  // ---------- Events ----------

  el.btnRoll.addEventListener('click', () => startRoll());
  el.btnAuto.addEventListener('click', () => setAuto(!auto));
  el.btnInv.addEventListener('click', () => { renderInventory(); openModal(el.invModal); });
  el.btnPotions.addEventListener('click', () => { renderPotions(); openModal(el.potModal); });
  el.btnDev.addEventListener('click', () => { renderPity(); openModal(el.devModal); });
  el.btnSwitch.addEventListener('click', () => {
    if (rolling) return;
    setAuto(false);
    Game.stop();
    renderSlots();
    showScreen('screen-accounts');
  });
  el.achClose.addEventListener('click', hideAchievement);
  el.ach.addEventListener('click', e => { if (e.target === el.ach) hideAchievement(); });

  // Keyboard shortcuts for PC: Space = roll, A = auto, I = inventory, P = potions, Esc = close.
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const inGame = $('#screen-game').classList.contains('active');
    if (Cutscene.active) {
      if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); Cutscene.tap(); }
      return;
    }
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal.open').forEach(closeModal);
      hideAchievement();
      return;
    }
    if (!inGame || anyModalOpen()) return;
    if (e.code === 'Space') { e.preventDefault(); startRoll(); }
    if (e.key === 'i' || e.key === 'I') { renderInventory(); openModal(el.invModal); }
    if (e.key === 'p' || e.key === 'P') { renderPotions(); openModal(el.potModal); }
    if ((e.key === 'a' || e.key === 'A') && !el.btnAuto.disabled) setAuto(!auto);
  });

  // ---------- Init ----------

  // Small helper API for other UI files (rewards-ui.js)
  window.UI = { toast, openModal, closeModal, makeBtn, updateHud: () => Game.data && updateHud() };

  Cutscene.setup();
  buildSparks();
  setupDev();
  renderSlots();
})();
