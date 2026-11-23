// Full-screen cutscenes for very rare auras (1 in CUTSCENE_THRESHOLD or rarer).
// Each scene is registered by aura id and draws on one canvas with requestAnimationFrame.
// Auras without a registered scene simply skip the cutscene.

const Cutscene = (() => {
  const SCENES = {};

  let overlay, canvas, ctx, teaserEl, textEl, nameEl, subEl, hintEl, flashEl;
  let scene = null;
  let running = false;
  let raf = 0;
  let onDone = null;
  let startTs = 0;
  let lastTs = 0;
  let w = 0, h = 0;
  let flags = {};

  // ---------- Helpers shared by scenes ----------

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = {
    inQuad: x => x * x,
    inCubic: x => x * x * x,
    outCubic: x => 1 - Math.pow(1 - x, 3),
    inOut: x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
  };
  // Progress 0..1 of time t inside [from, to].
  const prog = (t, from, to) => clamp((t - from) / (to - from), 0, 1);

  function glow(c, x, y, radius, color, alpha) {
    if (radius <= 0 || alpha <= 0) return;
    const g = c.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.35, `rgba(${color},${alpha * 0.35})`);
    g.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = g;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  // ---------- Runner ----------

  function setup() {
    overlay = document.getElementById('cutscene');
    canvas = overlay.querySelector('canvas');
    ctx = canvas.getContext('2d');
    teaserEl = overlay.querySelector('.cs-teaser');
    textEl = overlay.querySelector('.cs-text');
    nameEl = overlay.querySelector('.cs-name');
    subEl = overlay.querySelector('.cs-sub');
    hintEl = overlay.querySelector('.cs-hint');
    flashEl = overlay.querySelector('.cs-flash');
    overlay.addEventListener('click', tap);
    window.addEventListener('resize', resize);
  }

  function resize() {
    if (!running) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // cap for phone performance
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene && scene.resize) scene.resize(w, h);
  }

  function has(aura) {
    return !!SCENES[aura.id] && aura.chance >= CUTSCENE_THRESHOLD;
  }

  function play(aura, done) {
    scene = SCENES[aura.id]();
    onDone = done;
    flags = {};
    running = true;

    overlay.style.setProperty('--c', TIERS[aura.tier].color);
    nameEl.textContent = aura.name;
    subEl.textContent = `${TIERS[aura.tier].label} · ${formatChance(aura.chance)}`;
    teaserEl.textContent = scene.teaser || '';
    [teaserEl, textEl, hintEl].forEach(e => e.classList.remove('show'));
    flashEl.classList.remove('go');

    resize();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    scene.init(w, h);

    overlay.classList.add('show');
    overlay.setAttribute('aria-hidden', 'false');
    startTs = lastTs = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    if (!running) return;
    const t = (now - startTs) / 1000;
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;

    scene.draw(ctx, t, dt, w, h);

    // Timed UI events defined by the scene
    if (scene.teaserAt != null) {
      if (!flags.teaserOn && t >= scene.teaserAt) { flags.teaserOn = true; teaserEl.classList.add('show'); }
      if (!flags.teaserOff && t >= scene.teaserEnd) { flags.teaserOff = true; teaserEl.classList.remove('show'); }
    }
    if (!flags.flash && scene.flashAt != null && t >= scene.flashAt) {
      flags.flash = true;
      flashEl.classList.add('go');
    }
    if (!flags.text && t >= scene.textAt) { flags.text = true; textEl.classList.add('show'); }
    if (!flags.hint && t >= scene.textAt + 1.5) { flags.hint = true; hintEl.classList.add('show'); }
    if (t >= scene.autoCloseAt) { finish(); return; }

    raf = requestAnimationFrame(frame);
  }

  // Tapping only works once the aura name is shown, so the build-up can't be skipped by accident.
  function tap() {
    if (running && flags.text) finish();
  }

  function finish() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    overlay.classList.remove('show');
    overlay.setAttribute('aria-hidden', 'true');
    const cb = onDone;
    onDone = null;
    setTimeout(() => cb && cb(), 450);
  }

  // =====================================================================
  // Scene: Galaxy (1 in 16,384)
  // Black screen -> stars fade in -> stars swirl and fall into the center
  // -> white flash -> a spiral galaxy unfolds and spins -> name appears.
  // =====================================================================
  SCENES.singularity = () => {
    const N = 1100;    // galaxy particles
    const BG = 140;    // distant background stars
    let parts = [];
    let bg = [];
    let cx, cy, R, far;

    const T_PULL = 3.2;   // stars start falling in
    const T_BANG = 5.4;   // flash, galaxy is born

    function layout(width, height) {
      cx = width / 2;
      cy = height * 0.44;
      R = Math.min(width, height * 0.9) * 0.48;
      far = Math.hypot(width, height) * 0.6;
    }

    return {
      teaser: 'the stars begin to move…',
      teaserAt: 1.0,
      teaserEnd: 3.4,
      flashAt: T_BANG,
      textAt: 8.6,
      autoCloseAt: 20,

      init(width, height) {
        layout(width, height);
        parts = [];
        for (let i = 0; i < N; i++) {
          const d = Math.pow(Math.random(), 0.75); // position along the arm, 0 = core
          const hue = 320 - d * 135;               // pink core -> purple -> cyan edge
          const light = 92 - d * 28;
          parts.push({
            a: Math.random() * Math.PI * 2,         // start angle in the starfield
            r: (0.12 + Math.random() * 0.88),       // start radius (fraction of far)
            delay: Math.random() * 2.4,             // fade-in delay
            s: 0.7 + Math.random() * 1.5,           // size
            arm: i % 3,
            d: d,
            // Arm thickness offset; every 5th particle is scattered wider as a soft disk haze
            jit: ((Math.random() - 0.5) + (Math.random() - 0.5)) * (i % 5 === 0 ? 3.2 : 1),
            col: `hsl(${hue},100%,${light}%)`
          });
        }
        bg = [];
        for (let i = 0; i < BG; i++) {
          bg.push({ x: Math.random(), y: Math.random(), p: Math.random() * 6.28, s: 0.5 + Math.random() });
        }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        if (t < T_BANG) {
          // ---- Phase 1 + 2: starfield, then everything is pulled into the center ----
          const pull = ease.inCubic(prog(t, T_PULL, T_BANG));
          // Darker fill = sharp stars; lighter fill = streak trails while falling.
          c.globalCompositeOperation = 'source-over';
          c.fillStyle = `rgba(0,0,0,${pull > 0 ? 0.28 : 1})`;
          c.fillRect(0, 0, width, height);
          c.globalCompositeOperation = 'lighter';

          const swirl = t * 0.06 + pull * pull * 4.5;
          c.fillStyle = '#e9eaff';
          for (const p of parts) {
            const vis = clamp((t - p.delay * 0.9) / 0.8, 0, 1);
            if (vis <= 0) continue;
            const r = p.r * far * (1 - pull);
            const a = p.a + swirl * (1 + (1 - p.r) * 1.5);
            c.globalAlpha = vis * (0.5 + p.d * 0.5);
            c.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, p.s, p.s);
          }
          c.globalAlpha = 1;

          // Growing light in the center as the stars gather
          if (pull > 0) {
            const pulse = 1 + Math.sin(t * 18) * 0.08 * pull;
            glow(c, cx, cy, (20 + pull * 120) * pulse, '255,200,250', 0.25 + pull * 0.75);
          }
        } else {
          // ---- Phase 3: the galaxy unfolds from the center and spins ----
          const tt = t - T_BANG;
          const grow = ease.outCubic(prog(tt, 0, 2.6));
          const spin = tt * 0.32 + grow * 1.2;
          const zoom = 0.92 + Math.min(tt, 12) * 0.012; // very slow camera push-in

          c.globalCompositeOperation = 'source-over';
          c.fillStyle = 'rgba(0,0,0,0.45)';
          c.fillRect(0, 0, width, height);
          c.globalCompositeOperation = 'lighter';

          // Twinkling background stars
          const bgVis = prog(tt, 0.5, 2.5);
          c.fillStyle = '#ffffff';
          for (const s of bg) {
            c.globalAlpha = bgVis * (0.25 + 0.25 * Math.sin(t * 2 + s.p));
            c.fillRect(s.x * width, s.y * height, s.s, s.s);
          }

          // Spiral arms, viewed at a tilt (y squashed) for a 3D feel
          const tilt = 0.58;
          for (const p of parts) {
            const r = p.d * grow * R * zoom;
            const ang = p.arm * (Math.PI * 2 / 3) + p.d * 5.4 - spin * (1.25 - p.d * 0.55)
              + p.jit * (0.24 + p.d * 0.42);
            c.globalAlpha = 0.55 + (1 - p.d) * 0.45;
            c.fillStyle = p.col;
            c.fillRect(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * tilt, p.s, p.s);
          }
          c.globalAlpha = 1;

          // Bright core, breathing slowly
          const breathe = 1 + Math.sin(tt * 1.6) * 0.06;
          glow(c, cx, cy, R * 0.42 * grow * zoom * breathe, '255,170,240', 0.55);
          glow(c, cx, cy, R * 0.12 * zoom * breathe, '255,255,255', 0.9);

          // Shockwave ring right after the bang
          const ring = prog(tt, 0, 1.4);
          if (ring < 1) {
            c.globalAlpha = (1 - ring) * 0.8;
            c.strokeStyle = '#ffd6fb';
            c.lineWidth = 3 * (1 - ring) + 0.5;
            c.beginPath();
            c.ellipse(cx, cy, ring * R * 1.6, ring * R * 1.6 * tilt, 0, 0, Math.PI * 2);
            c.stroke();
            c.globalAlpha = 1;
          }
        }
      }
    };
  };

  return { setup, has, play, tap, get active() { return running; } };
})();
