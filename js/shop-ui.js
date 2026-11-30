// Shop UI: shop button + badge, shop window with mystery deal tiles, VIP unlock, test panel controls.
// Uses the window.UI helpers exposed by ui.js.

(() => {
  if (typeof Shop === 'undefined' || typeof UI === 'undefined') return;
  const $ = s => document.querySelector(s);

  const el = {
    btn: $('#btn-shop'),
    modal: $('#modal-shop'),
    timer: $('#shop-timer'),
    coins: $('#shop-coins'),
    free: $('#shop-free'),
    vip: $('#shop-vip'),
    vipBar: $('#shop-vip-bar'),
    devModal: $('#modal-dev'),
    devRarity: $('#dev-deal-rarity')
  };

  const fmt = n => n.toLocaleString('en-US');
  const color = r => TIERS[r].color;
  const label = r => TIERS[r].label;
  let lastCycle = null;

  function fmtLeft(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
  }

  function div(cls, text) {
    const e = document.createElement('div');
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // One deal tile: mystery face (rarity only) or the revealed offer
  function tile(deal, kind, i, locked, justRevealed) {
    const t = div('deal-tile');
    t.style.setProperty('--c', color(deal.rarity));

    if (locked) {
      t.classList.add('locked');
      t.append(div('deal-rarity', 'VIP'), div('deal-q', '🔒'), div('deal-tap', 'Locked'));
      return t;
    }

    if (!deal.revealed) {
      t.classList.add('mystery');
      t.append(div('deal-rarity', `${label(deal.rarity)} deal`), div('deal-q', '?'), div('deal-tap', 'Tap to reveal'));
      t.addEventListener('click', () => reveal(kind, i));
      return t;
    }

    if (justRevealed) t.classList.add('flip');
    const p = Potions.get(deal.potion);
    const pot = div('deal-pot', p.name);
    pot.style.color = p.color;
    const priceRow = div('deal-price');
    const old = document.createElement('s');
    old.textContent = fmt(deal.fullPrice);
    priceRow.append(old, document.createElement('br'), document.createTextNode(`${fmt(deal.price)} coins`));
    t.append(div('deal-rarity', `${label(deal.rarity)} deal`), pot, div('deal-qty', `×${deal.qty}`), div('deal-off', `-${deal.discount}%`), priceRow);

    if (deal.bought) {
      t.classList.add('bought');
      t.appendChild(div('deal-done', 'Bought ✓'));
    } else {
      const canPay = (Game.data.coins || 0) >= deal.price;
      const b = UI.makeBtn(canPay ? 'Buy' : 'Too pricey', 'btn small primary deal-buy', () => buy(kind, i));
      b.disabled = !canPay;
      t.appendChild(b);
    }

    if (justRevealed) {
      const pop = div('deal-coins', `+${deal.coins} coins`);
      t.appendChild(pop);
    }
    return t;
  }

  function render(justRevealed) {
    const d = Game.data;
    if (!d) return;
    const s = Shop.state(d);
    lastCycle = s.cycle;
    el.timer.textContent = `Resets in ${fmtLeft(Shop.resetsIn())}`;
    el.coins.textContent = `${fmt(d.coins || 0)} coins`;

    el.free.innerHTML = '';
    s.free.forEach((deal, i) => el.free.appendChild(tile(deal, 'free', i, false, justRevealed === `free${i}`)));

    el.vip.innerHTML = '';
    s.vip.forEach((deal, i) => el.vip.appendChild(tile(deal, 'vip', i, !s.vipUnlocked, justRevealed === `vip${i}`)));

    el.vipBar.innerHTML = '';
    if (!s.vipUnlocked) {
      const can = (d.coins || 0) >= SHOP_VIP_PRICE;
      const b = UI.makeBtn(`Unlock VIP deals · ${fmt(SHOP_VIP_PRICE)} coins`, 'btn primary vip-btn', unlockVip);
      b.disabled = !can;
      el.vipBar.appendChild(b);
      el.vipBar.appendChild(div('vip-note', 'Better odds for Epic, Legendary and Mythic deals. Only until the shop resets.'));
    } else {
      el.vipBar.appendChild(div('vip-note', 'VIP unlocked for this shop ✓'));
    }
  }

  function reveal(kind, i) {
    const deal = Shop.reveal(Game.data, kind, i);
    if (!deal) return;
    Game.persist();
    UI.updateHud();
    render(`${kind}${i}`);
    updateBadge();
  }

  function buy(kind, i) {
    if (!Shop.buy(Game.data, kind, i)) return;
    Game.persist();
    const deal = Shop.state(Game.data)[kind][i];
    const p = Potions.get(deal.potion);
    UI.toast(`Bought ${p.name} ×${deal.qty}`, p.color);
    UI.updateHud();
    render();
  }

  function unlockVip() {
    if (!Shop.unlockVip(Game.data)) return;
    Game.persist();
    UI.toast('VIP deals unlocked!', '#ffd36b');
    UI.updateHud();
    render();
    updateBadge();
  }

  function updateBadge() {
    el.btn.classList.toggle('has-badge', !!Game.data && Shop.hasUnrevealed(Game.data));
  }

  el.btn.addEventListener('click', () => { render(); UI.openModal(el.modal); });

  // ---------- Test panel ----------

  DEAL_RARITIES.forEach(r => {
    const o = document.createElement('option');
    o.value = r;
    o.textContent = `${label(r)} deals`;
    el.devRarity.appendChild(o);
  });

  el.devModal.addEventListener('click', e => {
    const btn = e.target.closest('[data-dev]');
    if (!btn || !Game.data) return;
    const act = btn.dataset.dev;
    if (act === 'shop-restock') {
      Shop.fresh(Game.data);
      Game.persist();
      updateBadge();
      UI.toast('Shop restocked');
    } else if (act === 'shop-vip') {
      Shop.unlockVip(Game.data, true);
      Game.persist();
      UI.toast('VIP deals unlocked (free)');
    } else if (act === 'shop-fill') {
      Shop.fresh(Game.data, el.devRarity.value);
      Game.persist();
      updateBadge();
      UI.toast(`Shop filled with ${label(el.devRarity.value)} deals`);
    } else if (act === 'shop-million') {
      Game.data.coins = (Game.data.coins || 0) + 1000000;
      Game.persist();
      UI.updateHud();
      UI.toast('+1,000,000 coins');
    }
  });

  // Timer, reset at the 10-hour mark, badge
  setInterval(() => {
    if (!Game.data) return;
    updateBadge();
    if (el.modal.classList.contains('open')) {
      if (Shop.cycle() !== lastCycle) UI.toast('The shop has new deals!', '#ffd36b');
      render();
    }
  }, 1000);
  document.addEventListener('hud-updated', updateBadge);
})();
