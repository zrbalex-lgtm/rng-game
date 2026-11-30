// Crafting tab in the shop: device cards with recipe progress, two-tap craft, test panel controls.
// Uses the window.UI helpers exposed by ui.js.

(() => {
  if (typeof Devices === 'undefined' || typeof UI === 'undefined') return;
  const $ = s => document.querySelector(s);

  const el = {
    modal: $('#modal-shop'),
    tabs: document.querySelectorAll('#modal-shop .shop-tab'),
    deals: $('#shop-deals'),
    craft: $('#shop-craft'),
    summary: $('#craft-summary'),
    list: $('#craft-list'),
    devModal: $('#modal-dev'),
    devDevice: $('#dev-device')
  };

  const fmt = n => n.toLocaleString('en-US');
  let tab = 'deals';

  function boostText(dev) {
    const parts = [];
    if (dev.luck) parts.push(`+${fmt(dev.luck)}% luck`);
    if (dev.speed) parts.push(`+${dev.speed}% roll speed`);
    return parts.join(' · ');
  }

  function div(cls, text) {
    const e = document.createElement('div');
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function setTab(t) {
    tab = t;
    el.tabs.forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    el.deals.hidden = t !== 'deals';
    el.craft.hidden = t !== 'craft';
    if (t === 'craft') render();
  }

  function render() {
    const d = Game.data;
    if (!d) return;
    Devices.state(d);
    const made = DEVICES.filter(dev => d.devices[dev.id]).length;
    el.summary.textContent = `Your devices: +${fmt(Math.round(Devices.luckBonus(d) * 100))}% luck · +${Math.round(Devices.speedBonus(d) * 100)}% roll speed  (${made}/${DEVICES.length} crafted)`;

    el.list.innerHTML = '';
    for (const dev of DEVICES) {
      const done = Devices.crafted(d, dev.id);
      const ready = Devices.canCraft(d, dev.id);
      const card = div('device-card' + (done ? ' crafted' : ready ? ' ready' : ''));
      const head = div('device-head');
      head.append(div('device-name', dev.name), div('device-boost', boostText(dev)));
      card.appendChild(head);

      if (!done) {
        const rec = div('device-recipe');
        for (const p of Devices.progress(d, dev)) {
          const aura = getAura(p.id);
          const row = div('rec-row' + (p.have >= p.need ? ' ok' : ''));
          const name = div('rec-name', aura ? aura.name : `${p.id[0].toUpperCase()}${p.id.slice(1)} (not in the game yet)`);
          if (aura) name.style.color = TIERS[aura.tier].color;
          const count = div('rec-count', `${fmt(Math.min(p.have, p.need))} / ${fmt(p.need)}`);
          const bar = div('rec-bar');
          const fill = document.createElement('div');
          fill.style.width = `${Math.min(100, (p.have / p.need) * 100)}%`;
          bar.appendChild(fill);
          row.append(name, count, bar);
          rec.appendChild(row);
        }
        card.appendChild(rec);
        const btn = UI.makeBtn(ready ? 'Craft' : 'Missing auras', 'btn small primary device-btn', () => {
          // Two taps: crafting uses up the auras
          if (!btn.classList.contains('armed')) {
            btn.classList.add('armed');
            btn.textContent = 'Tap again to craft';
            setTimeout(() => { if (btn.isConnected) { btn.classList.remove('armed'); btn.textContent = 'Craft'; } }, 2500);
            return;
          }
          if (!Devices.craft(Game.data, dev.id)) return;
          Game.persist();
          UI.toast(`${dev.name} crafted! ${boostText(dev)}`, '#ffd36b');
          UI.updateHud();
          render();
        });
        btn.disabled = !ready;
        card.appendChild(btn);
      } else {
        card.appendChild(div('device-done', 'Crafted ✓ · active forever'));
      }
      el.list.appendChild(card);
    }
  }

  el.tabs.forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  // Opening the shop always starts on the deals
  $('#btn-shop').addEventListener('click', () => setTab('deals'));

  // ---------- Test panel ----------

  DEVICES.forEach(dev => {
    const o = document.createElement('option');
    o.value = dev.id;
    o.textContent = dev.name;
    el.devDevice.appendChild(o);
  });

  el.devModal.addEventListener('click', e => {
    const btn = e.target.closest('[data-dev]');
    if (!btn || !Game.data) return;
    const d = Game.data;
    if (btn.dataset.dev === 'dev-ingredients') {
      const dev = Devices.get(el.devDevice.value);
      d.discovered = d.discovered || {};
      for (const [id, need] of Object.entries(dev.recipe)) {
        if (!getAura(id)) continue;
        d.inventory[id] = Math.max(d.inventory[id] || 0, need);
        d.discovered[id] = true;
      }
      Game.persist();
      UI.toast(`Got the auras for ${dev.name}`);
    } else if (btn.dataset.dev === 'dev-reset-devices') {
      d.devices = {};
      Game.persist();
      UI.updateHud();
      UI.toast('All devices removed');
    }
  });
})();
