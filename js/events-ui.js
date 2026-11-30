// Glitch event UI: glitchy banner with countdown, start/end messages, test panel controls.
// The hidden luck boost is never shown.

(() => {
  if (typeof GlitchEvent === 'undefined' || typeof UI === 'undefined') return;
  const $ = s => document.querySelector(s);
  const banner = $('#event-banner');
  const time = $('#event-time');
  let wasActive = null;

  function update() {
    const on = GlitchEvent.active();
    banner.hidden = !on;
    document.body.classList.toggle('glitching', on);
    if (on) {
      const left = Math.max(0, GlitchEvent.endsAt() - Date.now());
      const s = Math.ceil(left / 1000);
      time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    // Messages only when it changes while playing (not on page load)
    if (wasActive !== null && on !== wasActive && Game.data) {
      UI.toast(on ? 'Something is wrong… A GLITCH EVENT has started!' : 'The glitch is gone… for now.', '#b6ff00');
    }
    wasActive = on;
  }

  $('#modal-dev').addEventListener('click', e => {
    const btn = e.target.closest('[data-dev]');
    if (!btn) return;
    if (btn.dataset.dev === 'glitch-start') { GlitchEvent.startTest(); update(); }
    else if (btn.dataset.dev === 'glitch-stop') { GlitchEvent.stopTest(); update(); }
  });

  setInterval(update, 1000);
  update();
})();
