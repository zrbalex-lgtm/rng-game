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
    nameEl.style.display = scene.hideName ? 'none' : '';
    subEl.textContent = `${TIERS[aura.tier].label} · ${formatChance(aura.chance)}`;
    teaserEl.textContent = scene.teaser || '';
    // Hide leftover text instantly (no fade) so the previous cutscene's name never shows
    [teaserEl, textEl, hintEl].forEach(e => {
      e.style.transition = 'none';
      e.classList.remove('show');
      void e.offsetWidth;
      e.style.transition = '';
    });
    // Shrink the title for long words so it always fits the screen width
    const longest = Math.max(...aura.name.split(' ').map(word => word.length));
    nameEl.style.fontSize = `min(76px, ${Math.min(12, 86 / (longest * 0.98)).toFixed(2)}vw)`;
    flashEl.classList.remove('go');
    flashEl.style.background = scene.flashColor || '#fff';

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

  // =====================================================================
  // Smaller cutscenes (1 in 1,000 to 1 in 4,096). Short and simple,
  // each one a little longer and richer the rarer the aura is.
  // =====================================================================

  // Shared starfield helper for the small scenes
  function makeStars(n) {
    const arr = [];
    for (let i = 0; i < n; i++) {
      arr.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random(), p: Math.random() * 6.28, d: Math.random() * 0.8 });
    }
    return arr;
  }

  function drawStars(c, arr, t, width, height, vis) {
    c.fillStyle = '#e6eaff';
    for (const s of arr) {
      c.globalAlpha = vis * prog(t, s.d, s.d + 0.8) * (0.3 + 0.25 * Math.sin(t * 2.2 + s.p));
      c.fillRect(s.x * width, s.y * height, s.s, s.s);
    }
    c.globalAlpha = 1;
  }

  // ---------- Eclipse (1 in 1,000, ~3.5 s): moon slides over the sun, corona appears ----------
  SCENES.eclipse = () => {
    let stars, cx, cy, R;
    const layout = (w, h) => { cx = w / 2; cy = h * 0.42; R = Math.min(w, h) * 0.17; };
    return {
      textAt: 3.0,
      autoCloseAt: 14,
      init(w, h) { layout(w, h); stars = makeStars(110); },
      resize: layout,
      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        c.globalCompositeOperation = 'lighter';

        const cover = ease.inOut(prog(t, 0.6, 2.4));   // 0 = sun visible, 1 = fully covered
        drawStars(c, stars, t, width, height, 0.3 + cover * 0.7);

        // Sun
        const sunVis = prog(t, 0.1, 0.7);
        glow(c, cx, cy, R * (3 - cover * 1.2), '255,210,120', sunVis * (0.6 - cover * 0.3));
        c.globalAlpha = sunVis;
        c.fillStyle = '#fff4d6';
        c.beginPath();
        c.arc(cx, cy, R, 0, Math.PI * 2);
        c.fill();

        // Corona rays once the sun is covered
        const corona = prog(t, 2.2, 3.0);
        if (corona > 0) {
          c.strokeStyle = '#ffe6b0';
          c.lineWidth = 1.2;
          for (let i = 0; i < 36; i++) {
            const a = i / 36 * Math.PI * 2 + t * 0.15;
            const len = R * (0.35 + 0.35 * Math.abs(Math.sin(i * 2.7 + t * 0.8)));
            c.globalAlpha = corona * 0.45;
            c.beginPath();
            c.moveTo(cx + Math.cos(a) * R * 1.02, cy + Math.sin(a) * R * 1.02);
            c.lineTo(cx + Math.cos(a) * (R + len), cy + Math.sin(a) * (R + len));
            c.stroke();
          }
          c.globalAlpha = 1;
          glow(c, cx, cy, R * 1.9, '255,225,170', corona * 0.6);
        }

        // Moon (solid black) slides in from the left
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        const mx = cx - R * 2.6 * (1 - cover);
        c.beginPath();
        c.arc(mx, cy + R * 0.12 * (1 - cover), R * 1.01, 0, Math.PI * 2);
        c.fill();

        // "Diamond ring": a bright spark on the edge right at totality
        const spark = prog(t, 2.25, 2.45) * (1 - prog(t, 2.6, 3.2));
        if (spark > 0) {
          c.globalCompositeOperation = 'lighter';
          glow(c, cx + R * 0.72, cy - R * 0.72, R * 0.9, '255,255,255', spark);
        }
      }
    };
  };

  // ---------- Deep Sea (1 in 1,500, ~4 s): sinking into dark water, glowing creatures light up ----------
  SCENES.abyssal = () => {
    let bubbles, glows, cx, cy;
    const layout = (w, h) => { cx = w / 2; cy = h * 0.42; };
    return {
      teaser: 'sinking deeper…',
      teaserAt: 0.3,
      teaserEnd: 2.0,
      textAt: 3.6,
      autoCloseAt: 15,
      init(w, h) {
        layout(w, h);
        bubbles = [];
        for (let i = 0; i < 70; i++) {
          bubbles.push({ x: Math.random(), y: Math.random() * 1.2, r: 1 + Math.random() * 3.5, v: 30 + Math.random() * 70, p: Math.random() * 6.28 });
        }
        glows = [];
        for (let i = 0; i < 260; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = Math.pow(Math.random(), 0.7);
          glows.push({ a, d, s: 1.5 + Math.random() * 2.5, p: Math.random() * 6.28, col: Math.random() < 0.7 ? '#4ff0ff' : '#9d7bff' });
        }
      },
      resize: layout,
      draw(c, t, dt, width, height) {
        // Water gets darker as we sink
        const depth = prog(t, 0, 2.2);
        const g = c.createLinearGradient(0, 0, 0, height);
        g.addColorStop(0, `rgb(${Math.round(10 - depth * 8)},${Math.round(60 - depth * 50)},${Math.round(110 - depth * 90)})`);
        g.addColorStop(1, '#00030a');
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = g;
        c.fillRect(0, 0, width, height);
        c.globalCompositeOperation = 'lighter';

        // Light rays from the surface, fading as we go down
        const rayVis = 1 - depth * 0.85;
        for (let i = 0; i < 5; i++) {
          const x = width * (0.1 + i * 0.2) + Math.sin(t * 0.6 + i) * 20;
          const rg = c.createLinearGradient(0, 0, 0, height * 0.8);
          rg.addColorStop(0, 'rgba(140,220,255,0.18)');
          rg.addColorStop(1, 'rgba(140,220,255,0)');
          c.globalAlpha = rayVis;
          c.fillStyle = rg;
          c.beginPath();
          c.moveTo(x - 12, 0);
          c.lineTo(x + 12, 0);
          c.lineTo(x + 60, height * 0.8);
          c.lineTo(x + 10, height * 0.8);
          c.closePath();
          c.fill();
        }

        // Rising bubbles
        c.strokeStyle = '#bfefff';
        c.lineWidth = 1;
        for (const b of bubbles) {
          b.y -= b.v * dt / height;
          if (b.y < -0.05) { b.y = 1.05; b.x = Math.random(); }
          c.globalAlpha = 0.35;
          c.beginPath();
          c.arc(b.x * width + Math.sin(t * 2 + b.p) * 6, b.y * height, b.r, 0, Math.PI * 2);
          c.stroke();
        }

        // Glowing creatures light up in a wave spreading from the center
        const wave = prog(t, 2.0, 3.4);
        if (wave > 0) {
          const maxR = Math.min(width, height) * 0.55;
          for (const p of glows) {
            const on = clamp((wave - p.d) * 4, 0, 1);
            if (on <= 0) continue;
            c.globalAlpha = on * (0.65 + 0.35 * Math.sin(t * 3 + p.p));
            c.fillStyle = p.col;
            const r = p.d * maxR + Math.sin(t + p.p) * 4;
            c.fillRect(cx + Math.cos(p.a) * r, cy + Math.sin(p.a) * r * 0.8, p.s, p.s);
          }
          c.globalAlpha = 1;
          glow(c, cx, cy, 60 + wave * 90, '80,230,255', 0.55 * wave);
        }
        c.globalAlpha = 1;
      }
    };
  };

  // ---------- Halo (1 in 2,048, ~4.5 s): golden light, a ring draws itself, feathers of light fall ----------
  SCENES.seraphim = () => {
    let motes, cx, cy, R;
    const layout = (w, h) => { cx = w / 2; cy = h * 0.36; R = Math.min(w, h) * 0.26; };
    return {
      flashAt: 3.2,
      flashColor: '#fff4d0',
      textAt: 4.0,
      autoCloseAt: 15,
      init(w, h) {
        layout(w, h);
        motes = [];
        for (let i = 0; i < 90; i++) {
          motes.push({ x: Math.random(), y: Math.random() * -1, v: 15 + Math.random() * 35, s: 1 + Math.random() * 2, p: Math.random() * 6.28 });
        }
      },
      resize: layout,
      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        c.globalCompositeOperation = 'lighter';

        // Soft light from above
        const light = prog(t, 0.2, 2.0);
        glow(c, cx, -height * 0.1, height * 0.8, '255,220,150', 0.35 * light);

        // Light rays behind the ring
        const rays = prog(t, 1.6, 3.2);
        if (rays > 0) {
          c.strokeStyle = '#ffe9b8';
          c.lineWidth = 2;
          for (let i = 0; i < 24; i++) {
            const a = i / 24 * Math.PI * 2 + t * 0.1;
            c.globalAlpha = rays * 0.18;
            c.beginPath();
            c.moveTo(cx, cy);
            c.lineTo(cx + Math.cos(a) * height, cy + Math.sin(a) * height);
            c.stroke();
          }
        }

        // The ring draws itself, then brightens
        const drawK = ease.inOut(prog(t, 0.7, 2.6));
        const bright = prog(t, 3.0, 3.6);
        if (drawK > 0) {
          c.globalAlpha = 1;
          glow(c, cx, cy, R * 1.6, '255,215,140', 0.25 + bright * 0.4);
          c.lineCap = 'round';
          for (const [lw, col, al] of [[14, '#ffcf70', 0.25], [6, '#ffe7a8', 0.6], [2.5, '#ffffff', 1]]) {
            c.lineWidth = lw;
            c.strokeStyle = col;
            c.globalAlpha = al;
            c.beginPath();
            c.ellipse(cx, cy, R, R * 0.32, 0, -Math.PI / 2, -Math.PI / 2 + drawK * Math.PI * 2);
            c.stroke();
          }
          c.lineCap = 'butt';
          // Spark at the tip while drawing
          if (drawK < 1) {
            const a = -Math.PI / 2 + drawK * Math.PI * 2;
            glow(c, cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.32, 26, '255,255,255', 1);
          }
        }

        // Falling light motes
        const mv = prog(t, 1.0, 2.5);
        c.fillStyle = '#fff1c9';
        for (const m of motes) {
          m.y += m.v * dt / height;
          if (m.y > 1.05) { m.y = -0.05; m.x = Math.random(); }
          c.globalAlpha = mv * (0.4 + 0.4 * Math.sin(t * 3 + m.p));
          c.fillRect(m.x * width + Math.sin(t * 1.5 + m.p) * 10, m.y * height, m.s, m.s);
        }
        c.globalAlpha = 1;
      }
    };
  };

  // ---------- Hourglass (1 in 3,000, ~4.5 s): sand runs out, time stops, a clock ring appears ----------
  SCENES.chronos = () => {
    let stars, grains, cx, cy, S;
    const layout = (w, h) => { cx = w / 2; cy = h * 0.42; S = Math.min(w, h) * 0.2; };
    return {
      flashAt: 3.0,
      flashColor: '#ffe7b0',
      textAt: 4.2,
      autoCloseAt: 15,
      init(w, h) {
        layout(w, h);
        stars = makeStars(90);
        grains = [];
        for (let i = 0; i < 60; i++) grains.push({ y: Math.random(), v: 0.8 + Math.random() * 0.6, x: (Math.random() - 0.5) * 2 });
      },
      resize: layout,
      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);

        const frozen = t >= 3.0;
        const run = prog(t, 0.6, 3.0);          // how much sand has fallen
        const shown = prog(t, 0.1, 0.7);
        const topY = cy - S * 1.2, botY = cy + S * 1.2, half = S * 0.75;

        c.globalCompositeOperation = 'lighter';
        drawStars(c, stars, t, width, height, 0.6);
        glow(c, cx, cy, S * 2.2, '255,200,110', 0.15 * shown + (frozen ? 0.25 * prog(t, 3.0, 3.6) : 0));

        // Sand in the top bulb (shrinking triangle)
        c.globalCompositeOperation = 'source-over';
        c.fillStyle = '#e9b55a';
        c.globalAlpha = shown;
        const topLevel = 1 - run;
        if (topLevel > 0.01) {
          const yTop = cy - S * 1.1 * topLevel;
          c.beginPath();
          c.moveTo(cx - half * topLevel, yTop);
          c.lineTo(cx + half * topLevel, yTop);
          c.lineTo(cx, cy);
          c.closePath();
          c.fill();
        }
        // Sand pile in the bottom bulb (growing mound)
        if (run > 0.01) {
          const hPile = S * 1.05 * run;
          c.beginPath();
          c.moveTo(cx - half * 0.98, botY - 2);
          c.lineTo(cx + half * 0.98, botY - 2);
          c.lineTo(cx + half * 0.98 * (1 - run * 0.6), botY - 2 - hPile * 0.4);
          c.lineTo(cx, botY - 2 - hPile);
          c.lineTo(cx - half * 0.98 * (1 - run * 0.6), botY - 2 - hPile * 0.4);
          c.closePath();
          c.fill();
        }

        // Falling stream of grains (stops when time freezes)
        c.globalCompositeOperation = 'lighter';
        if (run > 0 && run < 1) {
          c.fillStyle = '#ffd88a';
          for (const g of grains) {
            if (!frozen) g.y = (g.y + g.v * dt * 1.6) % 1;
            c.globalAlpha = 0.9;
            c.fillRect(cx + g.x, cy + g.y * (S * 1.15), 1.6, 1.6);
          }
        }

        // Glass outline
        c.globalAlpha = shown;
        c.strokeStyle = '#ffe2a8';
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(cx - half, topY);
        c.lineTo(cx + half, topY);
        c.lineTo(cx + 4, cy);
        c.lineTo(cx + half, botY);
        c.lineTo(cx - half, botY);
        c.lineTo(cx - 4, cy);
        c.closePath();
        c.stroke();
        c.lineWidth = 5;
        c.beginPath();
        c.moveTo(cx - half - 10, topY); c.lineTo(cx + half + 10, topY);
        c.moveTo(cx - half - 10, botY); c.lineTo(cx + half + 10, botY);
        c.stroke();

        // Time stops: a clock ring with 12 ticks fades in and turns slowly
        if (frozen) {
          const k = ease.outCubic(prog(t, 3.0, 3.8));
          const rr = S * (1.9 + (1 - k) * 0.6);
          c.globalAlpha = k * 0.8;
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(cx, cy, rr, 0, Math.PI * 2);
          c.stroke();
          for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2 + (t - 3) * 0.2;
            const inner = rr - (i % 3 === 0 ? 14 : 7);
            c.lineWidth = i % 3 === 0 ? 3 : 1.5;
            c.beginPath();
            c.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
            c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
            c.stroke();
          }
        }
        c.globalAlpha = 1;
      }
    };
  };

  // ---------- Nebula (1 in 4,096, ~5 s): colored gas clouds swirl, new stars ignite ----------
  SCENES.nebulacrown = () => {
    let stars, clouds, births, cx, cy, M;
    const layout = (w, h) => { cx = w / 2; cy = h * 0.42; M = Math.min(w, h); };
    return {
      teaser: 'a cloud of color is forming…',
      teaserAt: 0.4,
      teaserEnd: 2.2,
      flashAt: 3.8,
      flashColor: '#ffd0f4',
      textAt: 4.6,
      autoCloseAt: 16,
      init(w, h) {
        layout(w, h);
        stars = makeStars(150);
        const cols = ['255,90,200', '120,110,255', '80,200,255', '200,90,255', '255,140,120'];
        clouds = [];
        for (let i = 0; i < 9; i++) {
          clouds.push({
            a: Math.random() * Math.PI * 2, d: 0.1 + Math.random() * 0.3,
            r: 0.25 + Math.random() * 0.25, col: cols[i % cols.length],
            sp: (Math.random() < 0.5 ? -1 : 1) * (0.08 + Math.random() * 0.12), delay: i * 0.18
          });
        }
        births = [];
        for (let i = 0; i < 7; i++) {
          births.push({ x: (Math.random() - 0.5) * 0.6, y: (Math.random() - 0.5) * 0.5, at: 2.2 + i * 0.25 });
        }
      },
      resize: layout,
      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        c.globalCompositeOperation = 'lighter';
        drawStars(c, stars, t, width, height, 1);

        // Drifting gas clouds that slowly grow
        const swell = 0.7 + 0.3 * ease.outCubic(prog(t, 0.5, 4));
        for (const cl of clouds) {
          const vis = prog(t, 0.3 + cl.delay, 1.8 + cl.delay);
          const a = cl.a + t * cl.sp;
          const x = cx + Math.cos(a) * cl.d * M, y = cy + Math.sin(a) * cl.d * M * 0.7;
          glow(c, x, y, cl.r * M * swell, cl.col, 0.28 * vis);
        }

        // Newborn stars ignite one by one
        for (const b of births) {
          const k = prog(t, b.at, b.at + 0.3);
          if (k <= 0) continue;
          const pop = 1 + (1 - prog(t, b.at, b.at + 0.6)) * 1.5;
          const x = cx + b.x * M, y = cy + b.y * M;
          glow(c, x, y, 26 * pop, '255,255,255', 0.9 * k);
          c.globalAlpha = k * 0.5;
          c.strokeStyle = '#ffffff';
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(x - 14 * pop, y); c.lineTo(x + 14 * pop, y);
          c.moveTo(x, y - 14 * pop); c.lineTo(x, y + 14 * pop);
          c.stroke();
          c.globalAlpha = 1;
        }

        // Bright heart of the nebula after the flash
        const heart = prog(t, 3.8, 4.6);
        if (heart > 0) glow(c, cx, cy, M * 0.18 * (1 + Math.sin(t * 2) * 0.05), '255,200,240', 0.6 * heart);
        c.globalAlpha = 1;
      }
    };
  };

  // =====================================================================
  // Batch 1 cutscenes: Thunderstorm, Sakura, Volcano, Black Hole
  // =====================================================================

  // ---------- Thunderstorm (1 in 2,500, ~4 s): rain, distant flashes, one huge bolt ----------
  SCENES.thunderstorm = () => {
    const T_STRIKE = 3.0;
    const FAR = [1.0, 1.9];   // distant lightning flickers
    let rain = [], clouds = [], bolt = null, farBolts = [];
    let W, H, cx, hitY;

    function layout(width, height) { W = width; H = height; cx = width / 2; hitY = height * 0.66; }

    // Jagged bolt from (x, y0) down to (x2, y1), with a few side branches
    function makeBolt(x, y0, x2, y1, spread) {
      const pts = [[x, y0]];
      const n = 14;
      for (let i = 1; i < n; i++) {
        const k = i / n;
        pts.push([x + (x2 - x) * k + (Math.random() - 0.5) * spread, y0 + (y1 - y0) * k]);
      }
      pts.push([x2, y1]);
      const branches = [];
      for (let b = 0; b < 3; b++) {
        const start = pts[3 + Math.floor(Math.random() * (n - 6))];
        const dir = Math.random() < 0.5 ? -1 : 1;
        const br = [start];
        for (let i = 1; i < 5; i++) {
          const last = br[br.length - 1];
          br.push([last[0] + dir * (10 + Math.random() * 18), last[1] + 12 + Math.random() * 16]);
        }
        branches.push(br);
      }
      return { pts, branches };
    }

    function strokePath(c, pts) {
      c.beginPath();
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
      c.stroke();
    }

    return {
      teaser: 'a storm is coming…',
      teaserAt: 0.3,
      teaserEnd: 2.3,
      flashAt: T_STRIKE,
      flashColor: '#dfe8ff',
      textAt: 3.8,
      autoCloseAt: 15,

      init(width, height) {
        layout(width, height);
        rain = [];
        for (let i = 0; i < 220; i++) rain.push({ x: Math.random() * 1.2 - 0.1, y: Math.random(), v: 0.9 + Math.random() * 0.6, l: 8 + Math.random() * 12 });
        clouds = [];
        for (let i = 0; i < 14; i++) clouds.push({ x: Math.random(), y: 0.02 + Math.random() * 0.16, r: 0.18 + Math.random() * 0.2, v: 0.004 + Math.random() * 0.008 });
        farBolts = FAR.map((t, i) => {
          const x = width * (i === 0 ? 0.22 : 0.8);
          return makeBolt(x, height * 0.12, x + (Math.random() - 0.5) * 40, height * 0.42, 22);
        });
        bolt = null;
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        // Brightness of the sky from lightning
        let lit = 0;
        FAR.forEach(ft => { const d = t - ft; if (d >= 0 && d < 0.35) lit = Math.max(lit, 0.35 * (1 - d / 0.35) * (d < 0.08 || d > 0.15 ? 1 : 0.3)); });
        const sd = t - T_STRIKE;
        if (sd >= 0) lit = Math.max(lit, 0.6 * Math.max(0, 1 - sd / 0.9));

        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        const sky = c.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, `rgb(${Math.round(14 + lit * 120)},${Math.round(17 + lit * 130)},${Math.round(28 + lit * 160)})`);
        sky.addColorStop(1, '#020306');
        c.fillStyle = sky;
        c.fillRect(0, 0, width, height);

        c.save();
        const shake = sd >= 0 ? 10 * Math.max(0, 1 - sd / 0.6) : 0;
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        // Dark clouds drifting at the top, lit from below during flashes
        for (const cl of clouds) {
          cl.x += cl.v * dt;
          if (cl.x > 1.3) cl.x = -0.3;
          c.fillStyle = `rgb(${Math.round(24 + lit * 140)},${Math.round(28 + lit * 145)},${Math.round(40 + lit * 160)})`;
          c.beginPath();
          c.ellipse(cl.x * width, cl.y * height, cl.r * width, cl.r * width * 0.45, 0, 0, Math.PI * 2);
          c.fill();
        }

        c.globalCompositeOperation = 'lighter';

        // Distant bolts
        FAR.forEach((ft, i) => {
          const d = t - ft;
          if (d < 0 || d > 0.3) return;
          c.globalAlpha = 0.7 * (1 - d / 0.3);
          c.strokeStyle = '#cfe0ff';
          c.lineWidth = 1.5;
          strokePath(c, farBolts[i].pts);
        });

        // The big strike
        if (sd >= 0) {
          if (!bolt || (sd < 0.5 && Math.random() < 0.25)) bolt = makeBolt(cx + (Math.random() - 0.5) * 30, -10, cx, hitY, 46);
          const fade = sd < 0.6 ? 1 : Math.max(0, 1 - (sd - 0.6) / 1.2);
          const flicker = sd < 0.6 ? (Math.random() < 0.8 ? 1 : 0.4) : (0.5 + 0.5 * Math.random());
          const a = fade * flicker;
          if (a > 0.02) {
            for (const [lw, col, al] of [[14, '#6f8fff', 0.25], [6, '#b9ccff', 0.6], [2.5, '#ffffff', 1]]) {
              c.globalAlpha = a * al;
              c.strokeStyle = col;
              c.lineWidth = lw;
              c.lineJoin = 'round';
              strokePath(c, bolt.pts);
              c.lineWidth = lw * 0.5;
              bolt.branches.forEach(b => strokePath(c, b));
            }
            c.globalAlpha = 1;
            glow(c, cx, hitY, 90 + (1 - fade) * 60, '170,200,255', 0.8 * a);
          }
          // Glowing impact spot stays a little
          glow(c, cx, hitY, 40, '200,220,255', 0.5 * Math.max(0, 1 - sd / 3));
        }

        // Rain (one path for all drops)
        c.globalAlpha = 0.35 + lit * 0.4;
        c.strokeStyle = '#9fb4d8';
        c.lineWidth = 1;
        c.beginPath();
        for (const r of rain) {
          r.y += r.v * dt * 1.4;
          if (r.y > 1.05) { r.y = -0.05; r.x = Math.random() * 1.2 - 0.1; }
          const x = r.x * width, y = r.y * height;
          c.moveTo(x, y);
          c.lineTo(x - r.l * 0.25, y + r.l);
        }
        c.stroke();

        c.restore();
        c.globalAlpha = 1;
        c.lineJoin = 'miter';
      }
    };
  };

  // ---------- Sakura (1 in 5,000, ~5 s): blossom tree at dusk, a gust swirls the petals ----------
  SCENES.sakura = () => {
    const T_GUST = 2.8;
    const T_BURST = 4.4;
    let petals = [], blossoms = [], branches = [], stars;
    let W, H, cx, cy, baseY;

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.6; baseY = height * 0.78; // cy = swirl center, in front of the trunk
    }

    // Simple recursive tree, stored as line segments + blossom spots (in fractions of width/height)
    function growTree() {
      branches = [];
      blossoms = [];
      (function grow(x, y, ang, len, depth) {
        const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
        branches.push({ x, y, x2, y2, w: Math.max(1, depth * 2.2) });
        if (depth <= 3) {
          // Blossoms on the outer branches too, so the crown looks full instead of an arch
          for (let i = 0; i < (depth <= 1 ? 3 : 2); i++) blossoms.push({ x: x2 + (Math.random() - 0.5) * 0.05, y: y2 + (Math.random() - 0.5) * 0.04, r: 0.03 + Math.random() * 0.035, p: Math.random() });
          if (depth <= 1) return;
        }
        grow(x2, y2, ang - 0.35 - Math.random() * 0.25, len * 0.72, depth - 1);
        grow(x2, y2, ang + 0.35 + Math.random() * 0.25, len * 0.72, depth - 1);
      })(0.5, 0.78, -Math.PI / 2, 0.16, 6);
    }

    return {
      teaser: 'a soft wind is blowing…',
      teaserAt: 0.3,
      teaserEnd: 2.6,
      flashAt: T_BURST,
      flashColor: '#ffd6ea',
      textAt: 5.1,
      autoCloseAt: 16,

      init(width, height) {
        layout(width, height);
        growTree();
        stars = makeStars(80);
        petals = [];
        for (let i = 0; i < 190; i++) {
          const b = blossoms[Math.floor(Math.random() * blossoms.length)];
          petals.push({
            x: b.x * width, y: b.y * height - Math.random() * height * 0.3,
            vx: 10 + Math.random() * 25, vy: 25 + Math.random() * 35,
            rot: Math.random() * 6.28, spin: (Math.random() - 0.5) * 6,
            orbit: 25 + Math.random() * Math.min(width, height) * 0.22, th: Math.random() * 6.28,
            s: 3 + Math.random() * 3, delay: Math.random() * 1.2,
            col: Math.random() < 0.5 ? '#ffc4dd' : '#ff9cc8'
          });
        }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        const sky = c.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, '#0d0a24');
        sky.addColorStop(0.6, '#3b1e4a');
        sky.addColorStop(1, '#6b2f55');
        c.fillStyle = sky;
        c.fillRect(0, 0, width, height);

        c.globalCompositeOperation = 'lighter';
        drawStars(c, stars, t, width, height * 0.6, 0.8);
        glow(c, width * 0.8, height * 0.14, 50, '255,230,240', 0.5 * prog(t, 0.2, 1.2)); // moon
        c.globalCompositeOperation = 'source-over';

        // Ground hill and tree silhouette
        c.fillStyle = '#12081a';
        c.beginPath();
        c.ellipse(cx, height * 0.98, width * 0.9, height * 0.22, 0, Math.PI, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#1a0d22';
        c.lineCap = 'round';
        for (const b of branches) {
          c.lineWidth = b.w;
          c.beginPath();
          c.moveTo(b.x * width, b.y * height);
          c.lineTo(b.x2 * width, b.y2 * height);
          c.stroke();
        }
        c.lineCap = 'butt';

        // Blossom clouds (sway in the wind, thin out after the gust)
        const sway = Math.sin(t * 1.2) * 3 + (t > T_GUST ? Math.sin(t * 6) * 4 * (1 - prog(t, T_GUST + 1, T_GUST + 2)) : 0);
        const bloom = 1 - prog(t, T_GUST, T_BURST) * 0.6;
        for (const bl of blossoms) {
          c.globalAlpha = 0.55 * bloom * prog(t, bl.p * 0.8, bl.p * 0.8 + 0.6);
          c.fillStyle = bl.p < 0.5 ? '#ff9cc8' : '#ffc4dd';
          c.beginPath();
          c.arc(bl.x * width + sway, bl.y * height, bl.r * width, 0, Math.PI * 2);
          c.fill();
        }

        // Petals: drift down, then the gust pulls them into a swirl, then they burst outward
        const gust = ease.inOut(prog(t, T_GUST, T_GUST + 0.6));
        const burst = ease.outCubic(prog(t, T_BURST, T_BURST + 1.2));
        for (const p of petals) {
          if (t < p.delay) continue;
          p.x += p.vx * dt + Math.sin(t * 2 + p.th) * 15 * dt;
          p.y += p.vy * dt;
          if (p.y > height + 10 && t < T_GUST) { p.y = -10; p.x = Math.random() * width; }
          p.th += dt * (1 + gust * 2.4);
          p.rot += p.spin * dt;
          let x = p.x, y = p.y;
          if (gust > 0) {
            const r = p.orbit * (1 + burst * 1.6);
            const ox = cx + Math.cos(p.th) * r, oy = cy + Math.sin(p.th) * r * 0.75;
            x = p.x + (ox - p.x) * gust;
            y = p.y + (oy - p.y) * gust;
          }
          c.globalAlpha = 0.9 * (1 - burst * 0.5);
          c.fillStyle = p.col;
          const ps = p.s * (1 + gust * 0.5);
          c.save();
          c.translate(x, y);
          c.rotate(p.rot);
          c.beginPath();
          c.ellipse(0, 0, ps, ps * 0.55, 0, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }

        if (gust > 0) {
          c.globalCompositeOperation = 'lighter';
          glow(c, cx, cy, 120 * (1 + burst), '255,150,200', 0.25 * gust * (1 - burst * 0.6));
        }
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // ---------- Volcano (1 in 8,000, ~6 s): rumbling, glowing cracks, eruption with lava and ash ----------
  SCENES.volcano = () => {
    const T_ERUPT = 4.0;
    let cracks = [], lava = [], ash = [], rocks = [], stars;
    let W, H, cx, peakY, baseY, craterW;

    function layout(width, height) {
      W = width; H = height; cx = width / 2; peakY = height * 0.46; baseY = height * 0.82; craterW = width * 0.09;
    }

    function slopeX(side, y) {
      // x on the mountain's slope at height y (side -1 = left, 1 = right)
      const k = (y - peakY) / (baseY - peakY);
      return cx + side * (craterW + k * W * 0.55);
    }

    function spawnLava(p) {
      p.x = cx + (Math.random() - 0.5) * craterW * 1.4;
      p.y = peakY;
      p.vx = (Math.random() - 0.5) * 180;
      p.vy = -(220 + Math.random() * 300);
      p.life = 0;
      p.s = 1.5 + Math.random() * 2.5;
    }

    return {
      teaser: 'the ground is shaking…',
      teaserAt: 0.3,
      teaserEnd: 2.8,
      flashAt: T_ERUPT,
      flashColor: '#ffb070',
      textAt: 6.0,
      autoCloseAt: 18,

      init(width, height) {
        layout(width, height);
        stars = makeStars(70);
        cracks = [];
        for (let i = 0; i < 7; i++) {
          const side = i % 2 ? 1 : -1;
          const pts = [];
          let y = peakY + 4;
          let off = (Math.random() * 0.6 + 0.1);
          while (y < baseY) {
            const k = (y - peakY) / (baseY - peakY);
            const x = cx + side * (craterW * off + k * W * 0.55 * off * (0.5 + Math.random() * 0.5));
            pts.push([x + (Math.random() - 0.5) * 8, y]);
            y += 12 + Math.random() * 14;
          }
          cracks.push({ pts, delay: Math.random() * 1.6 });
        }
        lava = [];
        for (let i = 0; i < 160; i++) { const p = {}; spawnLava(p); p.life = -Math.random() * 1.5; lava.push(p); }
        ash = [];
        for (let i = 0; i < 26; i++) ash.push({ x: (Math.random() - 0.5) * 0.3, v: 30 + Math.random() * 40, y: Math.random(), s: Math.random() });
        rocks = [];
        for (let i = 0; i < 6; i++) rocks.push({ vx: (Math.random() - 0.5) * 260, vy: -(380 + Math.random() * 200), x: 0, y: 0 });
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const rumble = prog(t, 0.5, T_ERUPT);
        const ed = t - T_ERUPT;
        let shake = rumble * 5;
        if (ed >= 0) shake = 12 * Math.max(0, 1 - ed / 1.2) + 2;

        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        const glowSky = ed >= 0 ? 0.6 + 0.4 * Math.sin(t * 3) * 0.3 : rumble * 0.25;
        const sky = c.createLinearGradient(0, 0, 0, baseY);
        sky.addColorStop(0, '#07040a');
        sky.addColorStop(1, `rgb(${Math.round(40 + glowSky * 140)},${Math.round(10 + glowSky * 40)},${Math.round(8 + glowSky * 10)})`);
        c.fillStyle = sky;
        c.fillRect(0, 0, width, height);

        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake);

        c.globalCompositeOperation = 'lighter';
        drawStars(c, stars, t, width, height * 0.45, 0.6 * (1 - prog(ed, 0, 2)));

        // Ash clouds rising after the eruption
        if (ed >= 0) {
          for (const a of ash) {
            a.y = (a.y + a.v * dt / height) % 1;
            const y = peakY - a.y * peakY * 1.1;
            const x = cx + a.x * width * (0.5 + a.y * 2);
            glow(c, x, y, width * (0.08 + a.y * 0.12) * (0.6 + a.s * 0.4), '90,60,55', 0.35 * prog(ed, 0, 1));
          }
        }

        // Crater glow
        glow(c, cx, peakY, craterW * (2 + rumble * 2 + (ed >= 0 ? 3 : 0)), '255,110,30', 0.25 + rumble * 0.4);

        // Mountain
        c.globalCompositeOperation = 'source-over';
        c.fillStyle = '#120808';
        c.beginPath();
        c.moveTo(slopeX(-1, baseY) - 40, baseY);
        c.lineTo(cx - craterW, peakY);
        c.lineTo(cx + craterW, peakY);
        c.lineTo(slopeX(1, baseY) + 40, baseY);
        c.lineTo(width + 20, height + 20);
        c.lineTo(-20, height + 20);
        c.closePath();
        c.fill();
        c.fillStyle = '#090404';
        c.fillRect(-20, baseY, width + 40, height - baseY + 20);

        c.globalCompositeOperation = 'lighter';
        // Glowing cracks, turning into lava rivers after the eruption
        cracks.forEach(cr => {
          const k = prog(t, 1.0 + cr.delay, 2.2 + cr.delay);
          if (k <= 0) return;
          const n = Math.max(2, Math.floor(cr.pts.length * (ed >= 0 ? 1 : k)));
          const river = ed >= 0 ? ease.outCubic(prog(ed, 0.3, 2)) : 0;
          c.strokeStyle = river > 0 ? '#ff7a1a' : '#ff5a10';
          c.lineWidth = 1.5 + river * 3.5;
          c.globalAlpha = (0.5 + 0.4 * Math.sin(t * 8 + cr.delay * 5)) * k;
          c.beginPath();
          c.moveTo(cr.pts[0][0], cr.pts[0][1]);
          for (let i = 1; i < n; i++) c.lineTo(cr.pts[i][0], cr.pts[i][1]);
          c.stroke();
        });
        c.globalAlpha = 1;

        // Lava fountain
        if (ed >= 0) {
          for (const p of lava) {
            p.life += dt;
            if (p.life < 0) continue;
            p.vy += 420 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.y > baseY || p.life > 3) spawnLava(p);
            const hot = Math.max(0, 1 - p.life / 1.6);
            c.globalAlpha = 0.9;
            c.fillStyle = hot > 0.5 ? '#ffd27a' : hot > 0.2 ? '#ff8a2a' : '#d6401a';
            c.fillRect(p.x, p.y, p.s, p.s);
          }
          // Big glowing rocks with short trails
          for (const r of rocks) {
            const tt = ed;
            const x = cx + r.vx * tt, y = peakY + r.vy * tt + 210 * tt * tt;
            if (y > baseY) continue;
            c.globalAlpha = 1;
            glow(c, x, y, 14, '255,150,60', 0.8);
            c.fillStyle = '#ffe0a0';
            c.fillRect(x - 2, y - 2, 4, 4);
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // ---------- Black Hole (1 in 30,000, ~8 s): stars bend, a glowing disk forms, everything falls in ----------
  SCENES.blackhole = () => {
    const T_HOLE = 1.2;     // the dark circle appears
    const T_DISK = 2.4;     // accretion disk forms
    const T_FALL = 5.2;     // everything spirals in
    const T_GONE = 7.0;     // only the dark remains, a ripple goes out
    let stars = [], disk = [];
    let W, H, cx, cy, rh, M;

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); rh = M * 0.15;
    }

    return {
      teaser: 'the stars are bending…',
      teaserAt: 0.4,
      teaserEnd: 2.6,
      textAt: 7.8,
      autoCloseAt: 22,

      init(width, height) {
        layout(width, height);
        stars = [];
        for (let i = 0; i < 450; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = 30 + Math.random() * Math.hypot(width, height) * 0.6;
          stars.push({ a, d, s: 0.8 + Math.random() * 1.6, p: Math.random() * 6.28 });
        }
        disk = [];
        for (let i = 0; i < 520; i++) {
          const r = 1.4 + Math.pow(Math.random(), 0.7) * 2.4; // in units of rh
          disk.push({ a: Math.random() * Math.PI * 2, r, s: 1.2 + Math.random() * 2, hot: Math.random() });
        }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const hole = ease.outCubic(prog(t, T_HOLE, T_HOLE + 1.4));
        const r0 = rh * hole;
        const fall = ease.inCubic(prog(t, T_FALL, T_GONE));
        const gone = t >= T_GONE;

        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(0, 0, width, height);
        c.globalCompositeOperation = 'lighter';

        // Stars: bent outward around the hole (lensing), then dragged into a spiral
        c.fillStyle = '#e8ecff';
        for (const s of stars) {
          const spin = (prog(t, 2.6, T_GONE) * 2 + fall * 3) * (60 / (s.d + 40));
          s.a += spin * dt * 3;
          s.d = Math.max(0, s.d - (fall * 260 + prog(t, 3.2, T_FALL) * 12) * dt * (120 / (s.d + 60)));
          if (s.d < r0 * 0.9 && hole > 0.5) continue;
          const lens = r0 > 0 ? (r0 * r0 * 1.2) / Math.max(s.d, 1) : 0;
          const d = s.d + lens;
          const vis = prog(t, 0, 1) * (gone ? 0.2 : 1);
          c.globalAlpha = vis * (0.6 + 0.3 * Math.sin(t * 2 + s.p));
          c.fillRect(cx + Math.cos(s.a) * d, cy + Math.sin(s.a) * d, s.s, s.s);
        }

        // Accretion disk: back half first, then the hole, then the front half
        const diskVis = prog(t, T_DISK, T_DISK + 1.4) * (1 - prog(t, T_GONE - 0.6, T_GONE));
        const drawDisk = front => {
          if (diskVis <= 0) return;
          for (const p of disk) {
            const r = p.r * rh * (1 - fall * 0.85);
            if (front === null) {
              p.a += dt * (2.2 / Math.sqrt(p.r)) * (1 + fall * 4);
              continue;
            }
            const isFront = Math.sin(p.a) > 0;
            if (isFront !== front) continue;
            const x = cx + Math.cos(p.a) * r, y = cy + Math.sin(p.a) * r * 0.28;
            c.globalAlpha = diskVis * (0.75 + 0.25 * (1 - (p.r - 1.4) / 2.4));
            c.fillStyle = p.hot > 0.7 ? '#fff4d6' : p.hot > 0.3 ? '#ffb45a' : '#ff6a2a';
            c.fillRect(x, y, p.s, p.s);
          }
        };
        drawDisk(null); // advance angles
        drawDisk(false);
        if (diskVis > 0) {
          // Light from the back of the disk bent over the top of the hole
          c.globalAlpha = diskVis * 0.7;
          c.strokeStyle = '#ffcf8a';
          c.lineWidth = 5;
          c.beginPath();
          c.ellipse(cx, cy, r0 * 1.35 * (1 - fall * 0.6), r0 * 1.1 * (1 - fall * 0.6), 0, Math.PI, Math.PI * 2);
          c.stroke();
          glow(c, cx, cy, rh * 4.2, '255,150,70', 0.32 * diskVis);
          glow(c, cx, cy, rh * 2, '255,210,150', 0.25 * diskVis);
        }

        // The hole itself, with a thin bright photon ring
        if (r0 > 0) {
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 1;
          c.fillStyle = '#000';
          c.beginPath();
          c.arc(cx, cy, r0, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 0.9 * hole;
          c.strokeStyle = '#ffe2b0';
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(cx, cy, r0 * 1.04, 0, Math.PI * 2);
          c.stroke();
        }
        drawDisk(true);

        // After everything has fallen in: a ripple goes out through space
        if (gone) {
          const k = prog(t, T_GONE, T_GONE + 1.8);
          c.globalAlpha = (1 - k) * 0.6;
          c.strokeStyle = '#ffd6a0';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(cx, cy, r0 + k * M * 0.9, 0, Math.PI * 2);
          c.stroke();
          glow(c, cx, cy, r0 * 1.6, '255,190,120', 0.3 * (0.6 + 0.4 * Math.sin(t * 2)));
        }
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Batch 2 cutscenes: Supernova, Phoenix, Leviathan
  // =====================================================================

  // ---------- Supernova (1 in 75,000, ~7.5 s): a star swells red, collapses, explodes into a shell ----------
  SCENES.supernova = () => {
    const T_SWELL = 0.6, T_COLLAPSE = 3.2, T_BOOM = 4.0;
    let stars, shell = [];
    let W, H, cx, cy, M;

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); }

    return {
      teaser: 'a star is growing unstable…',
      teaserAt: 0.4,
      teaserEnd: 2.8,
      flashAt: T_BOOM,
      flashColor: '#e6efff',
      textAt: 7.0,
      autoCloseAt: 20,

      init(width, height) {
        layout(width, height);
        stars = makeStars(160);
        shell = [];
        const cols = ['#7fb8ff', '#b48cff', '#ff8cd2', '#ffb070', '#ffffff'];
        for (let i = 0; i < 520; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 0.55 + Math.random() * 0.45; // most particles near the shell edge
          shell.push({ a, sp, s: 0.8 + Math.random() * 1.8, col: cols[Math.floor(Math.random() * cols.length)], wob: Math.random() * 6.28 });
        }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        c.save();
        const bd = t - T_BOOM;
        const shake = bd >= 0 ? 12 * Math.max(0, 1 - bd / 1.2) : prog(t, 2.0, T_COLLAPSE) * 3;
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        // Background stars dim during the collapse
        const dim = t < T_BOOM ? 1 - prog(t, T_COLLAPSE, T_BOOM) * 0.85 : 0.4 + prog(bd, 0, 2) * 0.5;
        drawStars(c, stars, t, width, height, dim);

        if (t < T_BOOM) {
          // ---- The star swells and reddens, wobbling faster, then collapses ----
          const swell = ease.inOut(prog(t, T_SWELL, T_COLLAPSE));
          const col = prog(t, T_SWELL, T_COLLAPSE);
          const r = 255, g = Math.round(235 - col * 150), b = Math.round(190 - col * 160);
          const wobble = 1 + Math.sin(t * (6 + swell * 20)) * 0.05 * swell;
          const collapse = ease.inCubic(prog(t, T_COLLAPSE, T_BOOM - 0.1));
          const size = M * (0.05 + swell * 0.1) * wobble * (1 - collapse * 0.97);
          const vis = prog(t, 0, 0.6);
          glow(c, cx, cy, size * 4, `${r},${g},${b}`, 0.45 * vis);
          glow(c, cx, cy, size * 1.4, `${r},${Math.min(255, g + 40)},${Math.min(255, b + 50)}`, 0.95 * vis);
          if (collapse > 0) glow(c, cx, cy, 6 + collapse * 10, '255,255,255', collapse);
        } else {
          // ---- Explosion: expanding shell of colored gas + a spinning pulsar in the middle ----
          const grow = ease.outCubic(prog(bd, 0, 3.2));
          const R = M * 0.55 * grow;
          for (const p of shell) {
            const r = R * p.sp * (1 + Math.sin(p.a * 7 + p.wob) * 0.06);
            c.globalAlpha = 0.85 * (1 - grow * 0.35);
            c.fillStyle = p.col;
            c.fillRect(cx + Math.cos(p.a) * r, cy + Math.sin(p.a) * r, p.s, p.s);
          }
          c.globalAlpha = 1;
          glow(c, cx, cy, R * 1.05, '140,120,255', 0.22);
          glow(c, cx, cy, R * 0.6, '255,140,210', 0.18);
          // Shock ring
          c.globalAlpha = 0.6 * (1 - prog(bd, 0, 2.5));
          c.strokeStyle = '#dfe8ff';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
          c.stroke();

          // Pulsar: two thin light beams turning around a tiny bright core
          const pv = prog(bd, 0.6, 1.6);
          if (pv > 0) {
            const a = bd * 2.6;
            for (const side of [0, Math.PI]) {
              const len = M * 0.7;
              const g = c.createLinearGradient(cx, cy, cx + Math.cos(a + side) * len, cy + Math.sin(a + side) * len);
              g.addColorStop(0, 'rgba(200,230,255,0.8)');
              g.addColorStop(1, 'rgba(200,230,255,0)');
              c.globalAlpha = pv;
              c.fillStyle = g;
              c.beginPath();
              c.moveTo(cx, cy);
              c.lineTo(cx + Math.cos(a + side - 0.06) * len, cy + Math.sin(a + side - 0.06) * len);
              c.lineTo(cx + Math.cos(a + side + 0.06) * len, cy + Math.sin(a + side + 0.06) * len);
              c.closePath();
              c.fill();
            }
            c.globalAlpha = 1;
            glow(c, cx, cy, 14, '230,240,255', pv);
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // ---------- Phoenix (1 in 150,000, ~8 s): embers gather into a fire bird that flaps and bursts into flame ----------
  SCENES.phoenix = () => {
    const T_GATHER = 2.2, T_FORMED = 3.8, T_BLAZE = 5.4;
    let parts = [], rain = [];
    let W, H, cx, cy, S;

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.4; S = Math.min(width, height * 0.6); }

    // Target position of a particle on the bird.
    // flap: wing position (-1 down .. 1 up), spread: wing width, rise: extra height
    function target(p, flap, spread, rise) {
      const by = cy - rise;
      if (p.part === 'wing') {
        // Wing = area between a leading edge (top) and a scalloped trailing edge (feathers)
        const u = p.u, v = p.v, side = p.side;
        const tipX = S * 0.5 * spread;
        const tipY = -S * (0.12 + flap * 0.28);
        const leadX = u * tipX, leadY = u * tipY - Math.sin(u * Math.PI) * S * 0.1;
        const feather = Math.abs(Math.sin(u * Math.PI * 5)) * S * 0.04;
        const trailX = u * tipX * 0.92, trailY = u * tipY + (1 - u) * S * 0.16 + S * 0.03 + feather;
        const x = leadX + (trailX - leadX) * v;
        const y = leadY + (trailY - leadY) * v;
        return [cx + side * (S * 0.03 + x), by + y];
      }
      if (p.part === 'body') {
        return [cx + Math.cos(p.u * 6.28) * S * 0.045 * Math.sqrt(p.v), by + S * 0.04 + Math.sin(p.u * 6.28) * S * 0.11 * Math.sqrt(p.v)];
      }
      if (p.part === 'head') {
        if (p.v > 0.8) {
          // Crest of three flame feathers sweeping back
          const k = p.u, f = Math.floor(p.v * 15) % 3;
          return [cx - k * S * (0.05 + f * 0.02), by - S * 0.13 - k * S * (0.07 - f * 0.02)];
        }
        if (p.v > 0.65) return [cx + S * 0.035 + p.u * S * 0.03, by - S * 0.1 + p.u * S * 0.01]; // beak
        return [cx + Math.cos(p.u * 6.28) * S * 0.035 * Math.sqrt(p.v), by - S * 0.1 + Math.sin(p.u * 6.28) * S * 0.035 * Math.sqrt(p.v)];
      }
      // Tail: a fan of five long flowing feathers, each a tapering band
      const k = p.u;
      const ang = Math.PI / 2 + (p.side - 2) * 0.22 + Math.sin(k * 3 + p.side) * 0.08;
      const len = S * (0.45 + (p.side === 2 ? 0.15 : 0)) * k;
      const width = S * 0.035 * (1 - k * 0.6) * (p.v - 0.5) * 2;
      const x = cx + Math.cos(ang) * len + Math.cos(ang + Math.PI / 2) * width;
      const y = by + S * 0.14 + Math.sin(ang) * len + Math.sin(ang + Math.PI / 2) * width;
      return [x, y];
    }

    function colorFor(p) {
      if (p.part === 'head') return '#fff2c0';
      if (p.part === 'body') return '#ffd27a';
      if (p.part === 'wing') return p.u < 0.35 ? '#ffd27a' : p.u < 0.7 ? '#ff9a3a' : '#ff5a20';
      return p.u < 0.4 ? '#ff9a3a' : p.u < 0.75 ? '#ff6a28' : '#e8381c';
    }

    return {
      teaser: 'embers are rising…',
      teaserAt: 0.3,
      teaserEnd: 2.3,
      flashAt: T_BLAZE,
      flashColor: '#ffcf8a',
      textAt: 7.6,
      autoCloseAt: 22,

      init(width, height) {
        layout(width, height);
        parts = [];
        const add = (n, part, extra) => {
          for (let i = 0; i < n; i++) {
            const p = Object.assign({
              part, u: Math.random(), v: Math.random(), s: 1 + Math.random() * 1.8,
              x: Math.random() * width, y: height + Math.random() * height * 0.5,
              vy: 40 + Math.random() * 70, ph: Math.random() * 6.28
            }, extra ? extra(i) : {});
            p.col = colorFor(p);
            parts.push(p);
          }
        };
        add(460, 'wing', i => ({ side: i % 2 ? 1 : -1 }));
        add(70, 'body');
        add(60, 'head');
        add(280, 'tail', i => ({ side: i % 5 }));
        rain = [];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = 'rgba(8,2,2,0.75)'; // short trails so flapping wings stay crisp
        c.fillRect(0, 0, width, height);
        c.save();
        const bz = t - T_BLAZE;
        const shake = bz >= 0 ? 8 * Math.max(0, 1 - bz / 0.8) : 0;
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        const gather = ease.inOut(prog(t, T_GATHER, T_FORMED));
        // Two slow flaps after forming, then wings spread wide when it blazes
        const flapT = prog(t, T_FORMED, T_BLAZE);
        let flap = flapT > 0 ? Math.sin(flapT * Math.PI * 4) * 0.8 : 0.2;
        let spread = 1;
        let rise = 0;
        if (bz >= 0) {
          const k = ease.outCubic(prog(bz, 0, 1));
          flap = 0.55 * k + Math.sin(t * 3) * 0.08;
          spread = 1 + 0.12 * k;
          rise = S * 0.08 * k + Math.sin(t * 1.5) * 4;
        }

        for (const p of parts) {
          // Free embers float up before the gathering
          p.y -= p.vy * dt * (1 - gather);
          p.x += Math.sin(t * 2 + p.ph) * 12 * dt;
          if (p.y < -20 && gather === 0) p.y = height + 20;
          let x = p.x, y = p.y;
          if (gather > 0) {
            const [tx, ty] = target(p, flap, spread, rise);
            const jitter = bz >= 0 ? 2.5 : 1;
            x = p.x + (tx - p.x) * gather + (Math.random() - 0.5) * jitter;
            y = p.y + (ty - p.y) * gather + (Math.random() - 0.5) * jitter;
          }
          c.globalAlpha = prog(t, 0, 0.8) * (0.65 + 0.35 * Math.sin(t * 9 + p.ph));
          c.fillStyle = p.col;
          c.fillRect(x, y, p.s, p.s);
          // Flames lick upward off the bird once it blazes
          if (bz >= 0 && Math.random() < 0.03) rain.push({ x, y, vx: (Math.random() - 0.5) * 40, vy: -(60 + Math.random() * 120), life: 0 });
        }

        // Glow of the body
        if (gather > 0) {
          glow(c, cx, cy - rise, S * (0.25 + (bz >= 0 ? 0.25 : 0)), '255,140,50', 0.35 * gather);
          glow(c, cx, cy - rise - S * 0.05, S * 0.08, '255,240,200', 0.7 * gather);
        }

        // Flame sparks: shoot up, then fall back down as fiery rain
        for (let i = rain.length - 1; i >= 0; i--) {
          const r = rain[i];
          r.life += dt;
          r.vy += 140 * dt;
          r.x += r.vx * dt;
          r.y += r.vy * dt;
          if (r.life > 3 || r.y > height + 10) { rain.splice(i, 1); continue; }
          c.globalAlpha = Math.max(0, 1 - r.life / 3);
          c.fillStyle = r.life < 0.6 ? '#ffe2a0' : '#ff7a30';
          c.fillRect(r.x, r.y, 2, 2);
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // ---------- Leviathan (1 in 500,000, ~9 s): quiet sea, a giant shadow, a glowing eye, a crashing wave ----------
  SCENES.leviathan = () => {
    const T_SHADOW = 2.2, T_EYE = 4.8, T_WAVE = 6.9, T_UNDER = 8.1;
    let stars, spots = [], bubbles = [], foam = [];
    let W, H, cx, horizon, eyeY;

    function layout(width, height) { W = width; H = height; cx = width / 2; horizon = height * 0.32; eyeY = height * 0.58; }

    // Almond-shaped eye with a glowing iris and a slit pupil. open: 0 closed .. 1 open
    function drawEye(c, x, y, ew, open, look, bright) {
      const eh = ew * 0.42 * open;
      if (eh < 0.5) return;
      c.globalCompositeOperation = 'lighter';
      glow(c, x, y, ew * 1.8, '40,255,190', 0.3 * bright * open);
      c.save();
      c.beginPath();
      c.moveTo(x - ew, y);
      c.quadraticCurveTo(x, y - eh * 2, x + ew, y);
      c.quadraticCurveTo(x, y + eh * 2, x - ew, y);
      c.closePath();
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.fillStyle = '#06241f';
      c.fill();
      c.clip();
      // Iris: bright yellow-green center fading to teal
      const ir = ew * 0.55;
      const ig = c.createRadialGradient(x + look, y, 0, x + look, y, ir);
      ig.addColorStop(0, '#fbffb0');
      ig.addColorStop(0.35, '#7dffb0');
      ig.addColorStop(0.8, '#14b89a');
      ig.addColorStop(1, 'rgba(10,80,70,0)');
      c.globalAlpha = bright;
      c.fillStyle = ig;
      c.fillRect(x - ew, y - eh * 2, ew * 2, eh * 4);
      // Slit pupil
      c.globalAlpha = 1;
      c.fillStyle = '#000';
      c.beginPath();
      c.ellipse(x + look, y, ew * 0.05, eh * 1.3, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
      // Rim light
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = 0.6 * bright;
      c.strokeStyle = '#6fffd8';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(x - ew, y);
      c.quadraticCurveTo(x, y - eh * 2, x + ew, y);
      c.quadraticCurveTo(x, y + eh * 2, x - ew, y);
      c.stroke();
      c.globalAlpha = 1;
    }

    return {
      teaser: 'the sea is too quiet…',
      teaserAt: 0.4,
      teaserEnd: 2.8,
      flashAt: T_UNDER,
      flashColor: '#c8fff4',
      textAt: 9.2,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        stars = makeStars(120);
        spots = [];
        for (let i = 0; i < 60; i++) spots.push({ u: Math.random(), v: (Math.random() - 0.5) * 0.8, p: Math.random() * 6.28 });
        bubbles = [];
        for (let i = 0; i < 80; i++) bubbles.push({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 4, v: 30 + Math.random() * 80 });
        foam = [];
        for (let i = 0; i < 120; i++) foam.push({ x: Math.random(), o: Math.random() * 20, s: 1 + Math.random() * 3 });
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const under = t >= T_UNDER;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.save();
        let shake = 0;
        if (t > T_EYE - 0.5 && t < T_WAVE) shake = 2 + prog(t, T_EYE, T_WAVE) * 4;
        if (t >= T_WAVE && t < T_UNDER + 0.8) shake = 10;
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        if (!under) {
          // ---- Night sky and moon ----
          const sky = c.createLinearGradient(0, 0, 0, horizon);
          sky.addColorStop(0, '#02040c');
          sky.addColorStop(1, '#0a1830');
          c.fillStyle = sky;
          c.fillRect(-20, -20, width + 40, horizon + 20);
          c.globalCompositeOperation = 'lighter';
          drawStars(c, stars, t, width, horizon, 0.8);
          glow(c, width * 0.72, horizon * 0.45, 40, '220,235,255', 0.7);

          // ---- Sea ----
          c.globalCompositeOperation = 'source-over';
          const sea = c.createLinearGradient(0, horizon, 0, height);
          sea.addColorStop(0, '#0a1a2e');
          sea.addColorStop(1, '#020812');
          c.fillStyle = sea;
          c.fillRect(-20, horizon, width + 40, height - horizon + 20);

          // Giant shadow passing underneath, then rising toward the eye
          const pass = prog(t, T_SHADOW, T_EYE + 0.4);
          if (pass > 0) {
            const sx = -width * 0.9 + pass * width * 1.4;
            const sy = eyeY + Math.sin(pass * 3) * 10;
            const darkA = 0.92 * Math.min(1, pass * 3);
            c.fillStyle = `rgba(0,3,8,${darkA})`;
            c.beginPath();
            c.ellipse(sx, sy, width * 0.75, height * 0.11, -0.05, 0, Math.PI * 2);
            c.fill();
            // Tail
            c.beginPath();
            c.ellipse(sx - width * 0.85, sy + 10 + Math.sin(t * 2) * 8, width * 0.35, height * 0.04, 0.1, 0, Math.PI * 2);
            c.fill();
            // Glowing spots along the body
            c.globalCompositeOperation = 'lighter';
            c.fillStyle = '#4ff0d8';
            for (const s of spots) {
              const x = sx - width * 0.7 + s.u * width * 1.4;
              const y = sy + s.v * height * 0.16;
              c.globalAlpha = Math.min(1, pass * 3) * (0.55 + 0.4 * Math.sin(t * 3 + s.p));
              c.fillRect(x, y, 3, 3);
            }
            c.globalCompositeOperation = 'source-over';
          }

          // Moonlight ripples on the surface (drawn over the shadow)
          c.globalCompositeOperation = 'lighter';
          c.strokeStyle = '#9fc4ff';
          c.lineWidth = 1;
          for (let i = 0; i < 26; i++) {
            const k = i / 26;
            const y = horizon + (height - horizon) * k * k + 4;
            const bulge = pass > 0 ? Math.exp(-Math.pow((y - eyeY) / 60, 2)) * 6 * Math.sin(t * 3) : 0;
            c.globalAlpha = 0.12 + 0.12 * (1 - k);
            c.beginPath();
            for (let x = 0; x <= width; x += 20) {
              const yy = y + Math.sin(x * 0.03 + t * 1.5 + i) * (1 + k * 3) + bulge;
              if (x === 0) c.moveTo(x, yy); else c.lineTo(x, yy);
            }
            c.stroke();
          }
          // Moon reflection streak
          c.globalAlpha = 0.25;
          c.fillStyle = '#cfe0ff';
          for (let i = 0; i < 12; i++) {
            const y = horizon + 6 + i * 14;
            c.fillRect(width * 0.72 - 20 + Math.sin(t * 2 + i) * 6, y, 40 - i * 2, 1.5);
          }

          // ---- The eye opens under the surface ----
          const open = ease.outCubic(prog(t, T_EYE, T_EYE + 1.4));
          if (open > 0) drawEye(c, cx, eyeY, width * 0.34, open, Math.sin(t * 0.8) * width * 0.03, 1);

          // ---- The wave rises and crashes over the screen ----
          if (t >= T_WAVE) {
            const k = ease.inOut(prog(t, T_WAVE, T_UNDER));
            const top = height - k * height * 1.3;
            c.globalCompositeOperation = 'source-over';
            const wg = c.createLinearGradient(0, top, 0, height);
            wg.addColorStop(0, '#2a7f9a');
            wg.addColorStop(0.15, '#0d3f5c');
            wg.addColorStop(1, '#041a2a');
            c.fillStyle = wg;
            c.beginPath();
            c.moveTo(-20, height + 20);
            for (let x = -20; x <= width + 20; x += 15) c.lineTo(x, top + Math.sin(x * 0.025 + t * 5) * 18);
            c.lineTo(width + 20, height + 20);
            c.closePath();
            c.fill();
            // Foam along the crest
            c.globalCompositeOperation = 'lighter';
            c.fillStyle = '#e8fffb';
            // Thick white crest line
            c.globalAlpha = 0.85;
            c.strokeStyle = '#e8fffb';
            c.lineWidth = 5;
            c.beginPath();
            for (let x = -20; x <= width + 20; x += 15) {
              const y = top + Math.sin(x * 0.025 + t * 5) * 18;
              if (x === -20) c.moveTo(x, y); else c.lineTo(x, y);
            }
            c.stroke();
            for (const f of foam) {
              const x = f.x * width;
              c.globalAlpha = 0.8;
              c.fillRect(x, top + Math.sin(x * 0.025 + t * 5) * 18 - f.o * 1.6, f.s, f.s);
            }
          }
        } else {
          // ---- Underwater after the crash ----
          const u = t - T_UNDER;
          const deep = c.createLinearGradient(0, 0, 0, height);
          deep.addColorStop(0, '#0b4a5e');
          deep.addColorStop(1, '#010a12');
          c.fillStyle = deep;
          c.fillRect(-20, -20, width + 40, height + 40);
          c.globalCompositeOperation = 'lighter';
          // Light rays from above
          for (let i = 0; i < 5; i++) {
            const x = width * (0.1 + i * 0.2) + Math.sin(t * 0.5 + i) * 15;
            c.globalAlpha = 0.07;
            c.fillStyle = '#bff6ff';
            c.beginPath();
            c.moveTo(x - 10, 0);
            c.lineTo(x + 10, 0);
            c.lineTo(x + 70, height * 0.7);
            c.lineTo(x + 20, height * 0.7);
            c.closePath();
            c.fill();
          }
          // Bubbles rising
          c.strokeStyle = '#cffaff';
          c.lineWidth = 1;
          for (const b of bubbles) {
            b.y -= b.v * dt / height * (1 + Math.max(0, 1 - u) * 3);
            if (b.y < -0.05) { b.y = 1.05; b.x = Math.random(); }
            c.globalAlpha = 0.4;
            c.beginPath();
            c.arc(b.x * width, b.y * height, b.r, 0, Math.PI * 2);
            c.stroke();
          }
          // The eye glows far down in the deep, then slowly closes
          const close = 1 - prog(u, 2.5, 4.5) * 0.75;
          drawEye(c, cx, height * 0.62, width * 0.2, close, Math.sin(t * 0.8) * 4, 0.85);
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Comet (1 in 6,000)
  // Black screen -> stars -> a comet streaks in from the corner toward
  // the viewer -> it bursts in the center -> glittering debris drifts.
  // =====================================================================
  SCENES.oblivion = () => {
    const STARS = 160;
    const T_IN = 1.3;     // comet appears
    const T_HIT = 4.4;    // comet bursts
    let stars = [];
    let tail = [];        // particles shed by the comet head
    let debris = [];      // particles from the burst
    let cx, cy, sx, sy, kx, ky;
    let prevX = 0, prevY = 0;

    function layout(width, height) {
      cx = width / 2;
      cy = height * 0.42;
      sx = -width * 0.15;     // start point (off screen, top left)
      sy = height * 0.08;
      kx = width * 0.15;      // curve control point
      ky = height * 0.55;
    }

    // Point on the comet's curved path, u = 0..1
    function pathAt(u) {
      const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
      return [a * sx + b * kx + c * cx, a * sy + b * ky + c * cy];
    }

    function burst() {
      for (let i = 0; i < 380; i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = 40 + Math.pow(Math.random(), 0.6) * 360;
        const pick = Math.random();
        debris.push({
          x: cx, y: cy,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp,
          life: 2.5 + Math.random() * 3,
          age: 0,
          s: 0.8 + Math.random() * 1.8,
          tw: Math.random() * 6.28,
          col: pick < 0.4 ? '#9fe8ff' : pick < 0.75 ? '#ff9cf2' : '#ffffff'
        });
      }
    }

    return {
      teaser: 'something is falling…',
      teaserAt: 0.6,
      teaserEnd: 2.8,
      flashAt: T_HIT,
      flashColor: '#d6f3ff',
      textAt: 6.0,
      autoCloseAt: 18,

      init(width, height) {
        layout(width, height);
        stars = [];
        for (let i = 0; i < STARS; i++) {
          stars.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.1, p: Math.random() * 6.28, d: Math.random() * 1.2 });
        }
        tail = [];
        debris = [];
        const p = pathAt(0);
        prevX = p[0];
        prevY = p[1];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        // Partial clear leaves short motion trails
        c.globalCompositeOperation = 'source-over';
        c.fillStyle = 'rgba(0,0,0,0.38)';
        c.fillRect(0, 0, width, height);
        c.globalCompositeOperation = 'lighter';

        // Starfield
        c.fillStyle = '#dfe6ff';
        for (const s of stars) {
          const vis = prog(t, s.d, s.d + 1);
          c.globalAlpha = vis * (0.35 + 0.25 * Math.sin(t * 2.2 + s.p));
          c.fillRect(s.x * width, s.y * height, s.s, s.s);
        }

        // Comet flight
        if (t >= T_IN && t < T_HIT) {
          const u = ease.inQuad(prog(t, T_IN, T_HIT));
          const [x, y] = pathAt(u);
          const size = 2 + u * 9; // grows as it comes closer
          const dx = x - prevX, dy = y - prevY;
          const len = Math.hypot(dx, dy) || 1;

          // Shed tail particles backwards along the flight direction
          const emit = 5 + Math.round(u * 10);
          for (let i = 0; i < emit; i++) {
            const back = Math.random();
            tail.push({
              x: x - dx * back + (Math.random() - 0.5) * size,
              y: y - dy * back + (Math.random() - 0.5) * size,
              vx: -dx / len * (30 + Math.random() * 60) + (Math.random() - 0.5) * 25,
              vy: -dy / len * (30 + Math.random() * 60) + (Math.random() - 0.5) * 25,
              life: 0.7 + Math.random() * 0.8,
              age: 0,
              s: 1 + Math.random() * size * 0.35
            });
          }
          glow(c, x, y, size * 6, '150,220,255', 0.55);
          glow(c, x, y, size * 1.6, '255,255,255', 1);
          prevX = x;
          prevY = y;
        }

        if (t >= T_HIT && debris.length === 0) burst();

        // Tail particles: white-cyan when fresh, pink as they fade
        for (let i = tail.length - 1; i >= 0; i--) {
          const p = tail[i];
          p.age += dt;
          if (p.age >= p.life) { tail.splice(i, 1); continue; }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          const k = p.age / p.life;
          c.globalAlpha = (1 - k) * 0.8;
          c.fillStyle = k < 0.3 ? '#e6f8ff' : k < 0.65 ? '#8fdcff' : '#ff8ef0';
          c.fillRect(p.x, p.y, p.s, p.s);
        }

        // Burst debris: slows down, drifts slightly downward and twinkles
        if (debris.length) {
          const drag = Math.pow(0.965, dt * 60);
          for (const p of debris) {
            p.age += dt;
            if (p.age >= p.life) continue;
            p.vx *= drag;
            p.vy = p.vy * drag + 14 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            const fade = 1 - p.age / p.life;
            c.globalAlpha = fade * (0.6 + 0.4 * Math.sin(t * 9 + p.tw));
            c.fillStyle = p.col;
            c.fillRect(p.x, p.y, p.s, p.s);
          }

          const tt = t - T_HIT;
          // Shockwave ring
          const ring = prog(tt, 0, 1.1);
          if (ring < 1) {
            c.globalAlpha = (1 - ring) * 0.9;
            c.strokeStyle = '#c9f1ff';
            c.lineWidth = 4 * (1 - ring) + 0.5;
            c.beginPath();
            c.arc(cx, cy, ring * Math.min(width, height) * 0.55, 0, Math.PI * 2);
            c.stroke();
          }
          c.globalAlpha = 1;
          // A small new star stays where the comet hit
          const pulse = 1 + Math.sin(tt * 3) * 0.12;
          glow(c, cx, cy, (70 - Math.min(tt, 1) * 30) * pulse, '255,170,240', 0.5);
          glow(c, cx, cy, 10 * pulse, '255,255,255', 0.95);
        }
        c.globalAlpha = 1;
      }
    };
  };

  // =====================================================================
  // Scene: Aurora (1 in 10,000)
  // Black screen -> night sky over dark mountains and a lake -> faint
  // northern lights appear and slowly grow -> shooting stars -> the lights
  // surge and shift from green to pink, mirrored in the lake.
  // =====================================================================
  SCENES.genesis = () => {
    const STARS = 220;
    const T_LIGHTS = 1.6;   // first faint lights
    const T_SURGE = 5.6;    // lights surge (with flash)
    const COLUMN = 4;       // px between light columns (higher = faster)
    let stars = [];
    let ribbons = [];
    let ridge = [];
    let shooters = [];
    let horizon, skyH, spriteGreen, spritePink;

    // 1px-wide vertical gradient image; stretched per column it gives each curtain
    // a bright lower edge and a soft top that fades out (cheap drawImage per column).
    function makeSprite(stops) {
      const cv = document.createElement('canvas');
      cv.width = 1;
      cv.height = 128;
      const g = cv.getContext('2d');
      const gr = g.createLinearGradient(0, 128, 0, 0);
      stops.forEach(([pos, col]) => gr.addColorStop(pos, col));
      g.fillStyle = gr;
      g.fillRect(0, 0, 1, 128);
      return cv;
    }

    function layout(width, height) {
      horizon = height * 0.62;
      skyH = horizon;
      if (!spriteGreen) {
        spriteGreen = makeSprite([
          [0, 'rgba(150,255,200,0.95)'], [0.06, 'rgba(60,255,160,0.85)'], [0.4, 'rgba(40,200,170,0.45)'],
          [0.75, 'rgba(90,110,255,0.18)'], [1, 'rgba(120,80,255,0)']
        ]);
        spritePink = makeSprite([
          [0, 'rgba(190,255,235,0.95)'], [0.06, 'rgba(110,255,210,0.8)'], [0.35, 'rgba(255,110,220,0.5)'],
          [0.75, 'rgba(160,80,255,0.2)'], [1, 'rgba(120,60,255,0)']
        ]);
      }
      // Mountain ridge (midpoint displacement), stored as fractions so resize keeps the shape
      if (!ridge.length) {
        const n = 65;
        ridge = new Array(n).fill(0);
        ridge[0] = 0.5; ridge[n - 1] = 0.35;
        (function split(a, b, rough) {
          if (b - a < 2) return;
          const m = (a + b) >> 1;
          ridge[m] = (ridge[a] + ridge[b]) / 2 + (Math.random() - 0.5) * rough;
          split(a, m, rough * 0.55);
          split(m, b, rough * 0.55);
        })(0, n - 1, 0.9);
      }
    }

    // singlePass draws only the dominant color (used for the dim reflection to save work).
    function drawRibbons(c, t, width, intensity, colorMix, alphaScale, singlePass) {
      for (const r of ribbons) {
        const rIntensity = intensity * prog(t, T_LIGHTS + r.delay, T_LIGHTS + r.delay + 2.2);
        if (rIntensity <= 0) continue;
        for (let x = 0; x < width; x += COLUMN) {
          // Lower edge of the curtain waves slowly; height and brightness vary along it
          const base = horizon - r.lift
            + Math.sin(x * 0.007 + t * 0.55 + r.ph) * 26
            + Math.sin(x * 0.019 - t * 0.8 + r.ph * 2) * 10;
          const height = skyH * r.size * (0.3
            + 0.2 * Math.sin(x * 0.011 + t * 0.35 + r.ph)
            + 0.08 * Math.sin(x * 0.043 - t * 0.9 + r.ph * 5));
          const rays = 0.4 + 0.6 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.045 + t * 1.7 + r.ph * 3), 2);
          const edge = Math.min(1, x / (width * 0.12), (width - x) / (width * 0.12)); // soft screen edges
          const a = rIntensity * rays * (0.35 + 0.65 * edge) * r.bright * alphaScale;
          if (a < 0.02) continue;
          const top = base - height;
          if (singlePass) {
            c.globalAlpha = a;
            c.drawImage(colorMix < 0.5 ? spriteGreen : spritePink, x, top, COLUMN + 0.6, height);
            continue;
          }
          if (colorMix < 1) {
            c.globalAlpha = a * (1 - colorMix);
            c.drawImage(spriteGreen, x, top, COLUMN + 0.6, height);
          }
          if (colorMix > 0) {
            c.globalAlpha = a * colorMix;
            c.drawImage(spritePink, x, top, COLUMN + 0.6, height);
          }
        }
      }
    }

    function drawRidge(c, width, height) {
      c.beginPath();
      c.moveTo(0, horizon + 2);
      const step = width / (ridge.length - 1);
      for (let i = 0; i < ridge.length; i++) {
        c.lineTo(i * step, horizon - ridge[i] * height * 0.12 - 4);
      }
      c.lineTo(width, horizon + 2);
      c.closePath();
      c.fill();
    }

    return {
      teaser: 'the night sky is waking up…',
      teaserAt: 0.8,
      teaserEnd: 3.6,
      flashAt: T_SURGE,
      flashColor: '#c8ffe8',
      textAt: 7.4,
      autoCloseAt: 20,

      init(width, height) {
        ridge = [];
        layout(width, height);
        stars = [];
        for (let i = 0; i < STARS; i++) {
          stars.push({ x: Math.random(), y: Math.pow(Math.random(), 1.4) * 0.6, s: 0.5 + Math.random() * 1.2, p: Math.random() * 6.28, d: Math.random() * 1.5 });
        }
        ribbons = [
          { lift: 70,  size: 1.0,  ph: 0.0, delay: 0.0, bright: 0.8 },
          { lift: 120, size: 0.85, ph: 2.1, delay: 0.7, bright: 0.6 },
          { lift: 40,  size: 0.7,  ph: 4.3, delay: 1.4, bright: 0.5 }
        ];
        shooters = [
          { at: 3.0, x: 0.15, y: 0.10, dx: 0.45, dy: 0.12 },
          { at: 4.3, x: 0.85, y: 0.06, dx: -0.40, dy: 0.15 },
          { at: 6.6, x: 0.30, y: 0.04, dx: 0.50, dy: 0.10 }
        ];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        // Night sky: deep blue at the top fading to black
        const sky = c.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, '#04061a');
        sky.addColorStop(0.62, '#000');
        c.fillStyle = sky;
        c.globalAlpha = 1;
        c.fillRect(0, 0, width, height);

        c.globalCompositeOperation = 'lighter';

        // Stars
        c.fillStyle = '#e8ecff';
        for (const s of stars) {
          c.globalAlpha = prog(t, s.d, s.d + 1.2) * (0.35 + 0.3 * Math.sin(t * 2 + s.p));
          c.fillRect(s.x * width, s.y * height, s.s, s.s);
        }

        // Shooting stars
        for (const sh of shooters) {
          const k = prog(t, sh.at, sh.at + 0.7);
          if (k <= 0 || k >= 1) continue;
          const hx = (sh.x + sh.dx * k) * width, hy = (sh.y + sh.dy * k) * height;
          const tx = hx - sh.dx * width * 0.18, ty = hy - sh.dy * height * 0.18;
          const g = c.createLinearGradient(tx, ty, hx, hy);
          g.addColorStop(0, 'rgba(255,255,255,0)');
          g.addColorStop(1, 'rgba(255,255,255,0.9)');
          c.globalAlpha = Math.sin(k * Math.PI);
          c.strokeStyle = g;
          c.lineWidth = 1.6;
          c.beginPath();
          c.moveTo(tx, ty);
          c.lineTo(hx, hy);
          c.stroke();
        }

        // Northern lights: faint, then growing, then a surge with a color shift
        const grow = 0.3 + 0.4 * ease.inOut(prog(t, T_LIGHTS, T_SURGE));
        const surge = ease.outCubic(prog(t, T_SURGE, T_SURGE + 1.2));
        const intensity = grow + surge * 0.3;
        const colorMix = ease.inOut(prog(t, T_SURGE - 0.4, T_SURGE + 2.5));
        drawRibbons(c, t, width, intensity, colorMix, 1);

        // Soft glow above the horizon that brightens with the lights
        c.globalAlpha = 1;
        glow(c, width / 2, horizon, width * 0.75, colorMix < 0.5 ? '40,200,140' : '200,90,220', 0.1 * intensity);

        // Mountains (drawn on top so the curtains disappear behind them)
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#03040a';
        drawRidge(c, width, height);

        // Lake: everything above, mirrored around the horizon and dimmed
        c.save();
        c.beginPath();
        c.rect(0, horizon, width, height - horizon);
        c.clip();
        c.translate(0, horizon * 2);
        c.scale(1, -1);
        c.globalCompositeOperation = 'lighter';
        drawRibbons(c, t, width, intensity, colorMix, 0.28, true);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#04050c';
        drawRidge(c, width, height);
        c.restore();

        // Gentle ripple lines on the water
        c.globalCompositeOperation = 'lighter';
        c.fillStyle = 'rgba(140,200,255,1)';
        for (let i = 0; i < 7; i++) {
          const y = horizon + 14 + i * i * 6 + Math.sin(t * 1.3 + i) * 2;
          c.globalAlpha = 0.05;
          c.fillRect(0, y, width, 1);
        }
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Nuclear (1 in 48,000)
  // Red alert with a spinning radiation sign and a 3-2-1 countdown ->
  // blinding flash -> a fireball rises from the ground into a glowing
  // mushroom cloud, a shockwave rolls out and the sky burns orange.
  // =====================================================================
  SCENES.nuclear = () => {
    const T_FLASH = 3.1;
    const COUNT = [{ at: 1.0, n: '3' }, { at: 1.7, n: '2' }, { at: 2.4, n: '1' }];
    let cap = [], stem = [], dust = [];
    let W, H, cx, ground, diag;

    function layout(width, height) {
      W = width;
      H = height;
      cx = width / 2;
      ground = height * 0.7;
      diag = Math.hypot(width, height);
    }

    // Color of hot smoke cooling down over time: bright yellow -> orange -> dull red-brown.
    // Rounded to 20 steps so each color's puff image is made only once.
    function heatColor(cool, hot) {
      const k = Math.round(clamp(cool - hot * 0.35, 0, 1) * 20) / 20;
      const r = 255 - k * 120, g = 220 - k * 160, b = 120 - k * 80;
      return `${Math.round(r)},${Math.round(g)},${Math.round(b)}`;
    }

    // Pre-rendered soft puff images per color: drawImage is much cheaper than a new gradient per puff
    const puffCache = {};
    function puff(c, x, y, radius, color, alpha) {
      let img = puffCache[color];
      if (!img) {
        img = document.createElement('canvas');
        img.width = img.height = 64;
        const g = img.getContext('2d');
        const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, `rgba(${color},1)`);
        gr.addColorStop(0.35, `rgba(${color},0.35)`);
        gr.addColorStop(1, `rgba(${color},0)`);
        g.fillStyle = gr;
        g.fillRect(0, 0, 64, 64);
        puffCache[color] = img;
      }
      c.globalAlpha = alpha;
      c.drawImage(img, x - radius, y - radius, radius * 2, radius * 2);
    }

    function radiationSign(c, x, y, r, rot, alpha) {
      c.globalAlpha = alpha;
      c.fillStyle = '#ffd400';
      for (let i = 0; i < 3; i++) {
        const a0 = rot + i * (Math.PI * 2 / 3) - Math.PI / 6;
        c.beginPath();
        c.arc(x, y, r, a0, a0 + Math.PI / 3);
        c.arc(x, y, r * 0.3, a0 + Math.PI / 3, a0, true);
        c.closePath();
        c.fill();
      }
      c.beginPath();
      c.arc(x, y, r * 0.18, 0, Math.PI * 2);
      c.fill();
    }

    return {
      flashAt: T_FLASH,
      flashColor: '#fff6d8',
      textAt: 7.4,
      autoCloseAt: 22,

      init(width, height) {
        layout(width, height);
        cap = [];
        for (let i = 0; i < 40; i++) {
          cap.push({ th: Math.random() * Math.PI * 2, ph: Math.random() * Math.PI * 2, u: Math.random(), s: Math.random(), sp: 0.15 + Math.random() * 0.25 });
        }
        stem = [];
        for (let i = 0; i < 28; i++) stem.push({ v: Math.random(), ph: Math.random() * 6.28, s: Math.random() });
        dust = [];
        for (let i = 0; i < 16; i++) dust.push({ side: i % 2 ? 1 : -1, f: Math.random(), s: Math.random() });
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.save();

        if (t < T_FLASH) {
          // ---- Red alert + countdown ----
          c.fillStyle = '#000';
          c.fillRect(0, 0, width, height);
          const beat = Math.max(0, Math.sin((t - 0.3) * Math.PI / 0.6));
          const vg = c.createRadialGradient(cx, height / 2, height * 0.25, cx, height / 2, height * 0.75);
          vg.addColorStop(0, 'rgba(255,0,0,0)');
          vg.addColorStop(1, `rgba(255,20,20,${0.15 + beat * 0.45})`);
          c.fillStyle = vg;
          c.fillRect(0, 0, width, height);

          c.globalCompositeOperation = 'lighter';
          const sx = cx, sy = height * 0.38, sr = Math.min(width, height) * 0.16;
          const vis = prog(t, 0.2, 0.8);
          glow(c, sx, sy, sr * 2, '255,200,0', 0.25 * vis * (0.6 + beat * 0.4));
          c.globalCompositeOperation = 'source-over';
          radiationSign(c, sx, sy, sr, t * 0.8, vis);

          // Countdown numbers pop in
          for (const cd of COUNT) {
            const k = prog(t, cd.at, cd.at + 0.6);
            if (k <= 0 || k >= 1) continue;
            const pop = 1 + (1 - ease.outCubic(prog(t, cd.at, cd.at + 0.15))) * 0.6;
            c.globalAlpha = 1 - ease.inQuad(k);
            c.fillStyle = '#ff4040';
            c.font = `900 ${Math.round(70 * pop)}px system-ui, sans-serif`;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(cd.n, cx, height * 0.64);
          }
          c.textAlign = 'start';
          c.textBaseline = 'alphabetic';
        } else {
          // ---- Explosion ----
          const tt = t - T_FLASH;
          const shake = 12 * (1 - prog(tt, 0, 1.6));
          if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

          // Burning sky, slowly darkening
          const heat = 1 - prog(tt, 0, 4.5) * 0.65;
          const sky = c.createLinearGradient(0, 0, 0, ground);
          sky.addColorStop(0, '#120604');
          sky.addColorStop(0.55, `rgb(${Math.round(120 * heat)},${Math.round(35 * heat)},${Math.round(12 * heat)})`);
          sky.addColorStop(1, `rgb(${Math.round(255 * heat)},${Math.round(130 * heat)},${Math.round(50 * heat)})`);
          c.fillStyle = sky;
          c.fillRect(-20, -20, width + 40, ground + 20);

          const rise = ease.outCubic(prog(tt, 0, 3.2));
          const capY = ground - (ground - height * 0.28) * rise;
          const capRx = width * (0.12 + 0.24 * rise);
          const capRy = capRx * 0.5;
          const cool = prog(tt, 0.6, 5);

          c.globalCompositeOperation = 'lighter';

          // Stem: puffs rising from the ground up into the cap
          for (const p of stem) {
            p.v = (p.v + dt * 0.3) % 1;
            const y = ground - (ground - capY) * p.v;
            const x = cx + Math.sin(p.v * 9 + p.ph + t) * width * 0.015;
            const size = width * (0.13 - 0.04 * p.v) * (0.7 + 0.3 * p.s) * Math.min(1, rise * 2);
            puff(c, x, y, size, heatColor(cool, 0.2), 0.55);
          }

          // Cap: puffs rolling around a ring (a glowing toroidal cloud)
          for (const p of cap) {
            p.ph += dt * (1.2 + p.sp);
            p.th += dt * p.sp * 0.3;
            const x = cx + Math.cos(p.th) * capRx * (0.45 + 0.55 * p.u);
            const y = capY + Math.sin(p.th) * capRy * 0.35 + Math.sin(p.ph) * capRy * 0.5;
            const size = capRx * (0.3 + 0.22 * p.s);
            puff(c, x, y, size, heatColor(cool, 1 - p.u), 0.6);
          }
          // Hot core of the cap
          glow(c, cx, capY, capRx * 0.8, '255,240,190', 0.5 * (1 - cool * 0.7));

          // Fireball at the ground right after the flash
          const fb = 1 - prog(tt, 0, 1.5);
          if (fb > 0) glow(c, cx, ground - 10, width * 0.5 * (0.5 + (1 - fb)), '255,250,220', fb);

          // Dust rolling out along the ground
          const spread = ease.outCubic(prog(tt, 0.1, 3.5));
          for (const d of dust) {
            const x = cx + d.side * width * 0.65 * spread * (0.3 + 0.7 * d.f);
            puff(c, x, ground - 6, width * (0.07 + 0.05 * d.s), heatColor(cool, 0.4), 0.45 * spread);
          }

          // Shockwave: flat ring on the ground + a ring through the sky
          const sw = prog(tt, 0, 1.8);
          if (sw < 1) {
            c.globalAlpha = (1 - sw) * 0.9;
            c.strokeStyle = '#fff1d0';
            c.lineWidth = 3 * (1 - sw) + 0.5;
            c.beginPath();
            c.ellipse(cx, ground, sw * width * 1.3, sw * width * 0.18, 0, 0, Math.PI * 2);
            c.stroke();
            c.globalAlpha = (1 - sw) * 0.4;
            c.beginPath();
            c.arc(cx, ground, sw * diag * 0.9, 0, Math.PI * 2);
            c.stroke();
            c.globalAlpha = 1;
          }

          // Ground with a glowing rim
          c.globalCompositeOperation = 'source-over';
          c.fillStyle = '#080404';
          c.fillRect(-20, ground, width + 40, height - ground + 20);
          c.globalCompositeOperation = 'lighter';
          c.fillStyle = `rgba(255,150,60,${0.5 * heat})`;
          c.fillRect(-20, ground, width + 40, 2);

          // Embers floating up
          c.fillStyle = '#ffb060';
          for (let i = 0; i < 40; i++) {
            const ph = i * 12.9898;
            const y = ground - ((tt * (20 + (i % 7) * 8) + (ph % 1) * height) % (ground * 0.9));
            const x = (Math.sin(ph) * 0.5 + 0.5) * width + Math.sin(t + i) * 8;
            c.globalAlpha = 0.6 * prog(tt, 0.5, 1.5);
            c.fillRect(x, y, 1.6, 1.6);
          }
        }

        c.restore();
        c.globalAlpha = 1;
      }
    };
  };

  // =====================================================================
  // Scene: Bounded (1 in 100,000)
  // A wild orb of energy throws sparks everywhere -> three seal rings slam
  // in around it and the sparks start bouncing off the boundary -> chains
  // shoot in from the corners -> the energy struggles -> the seal locks
  // with a flash and a hexagon barrier holds it calmly inside.
  // =====================================================================
  SCENES.bounded = () => {
    const T_ORB = 0.5;
    const T_RINGS = [2.0, 2.6, 3.2];   // each seal ring slams in
    const T_CHAINS = 3.7;               // chains shoot in (staggered)
    const T_STRUGGLE = 5.2;             // energy pushes against the seals
    const T_LOCK = 6.5;                 // flash, barrier locks
    const KICKS = [2.0, 2.6, 3.2, 3.9, 4.1, 4.3, 4.5, 6.5];
    let sparks = [];
    let W, H, cx, cy, R;

    function layout(width, height) {
      W = width;
      H = height;
      cx = width / 2;
      cy = height * 0.42;
      R = Math.min(width, height) * 0.12;
    }

    function spawn(p) {
      const a = Math.random() * Math.PI * 2;
      const v = 90 + Math.random() * 200;
      p.x = Math.cos(a) * 4;
      p.y = Math.sin(a) * 4;
      p.vx = Math.cos(a) * v;
      p.vy = Math.sin(a) * v;
      p.s = 1 + Math.random() * 1.6;
    }

    // Seal ring: circle, rotating tick marks and dashed rune blocks
    function sealRing(c, r, rot, ticks, alpha, lw) {
      c.globalAlpha = alpha;
      c.strokeStyle = '#bfeaff';
      c.lineWidth = lw;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      for (let i = 0; i < ticks; i++) {
        const a = i / ticks * Math.PI * 2 + rot;
        const inner = r - (i % 4 === 0 ? 10 : 5);
        c.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      c.stroke();
      c.setLineDash([6, 10]);
      c.lineWidth = lw * 2.5;
      c.lineDashOffset = -rot * r;
      c.beginPath();
      c.arc(cx, cy, r + 8, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
    }

    // Chain of links from (x1,y1) toward (x2,y2), drawn up to fraction k
    function chain(c, x1, y1, x2, y2, k, alpha) {
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const step = 13;
      const n = Math.floor(len * k / step);
      c.globalAlpha = alpha;
      c.strokeStyle = '#d6f2ff';
      c.lineWidth = 2;
      for (let i = 0; i < n; i++) {
        const d = i * step;
        const x = x1 + Math.cos(ang) * d, y = y1 + Math.sin(ang) * d;
        c.beginPath();
        // Links alternate between face-on and side-on
        c.ellipse(x, y, 8, i % 2 ? 2 : 4.5, ang, 0, Math.PI * 2);
        c.stroke();
      }
      return n > 0 ? [x1 + Math.cos(ang) * n * step, y1 + Math.sin(ang) * n * step] : null;
    }

    return {
      teaser: 'something is trying to break free…',
      teaserAt: 0.3,
      teaserEnd: 2.2,
      flashAt: T_LOCK,
      flashColor: '#ffe2c8',
      textAt: 7.7,
      autoCloseAt: 22,

      init(width, height) {
        layout(width, height);
        sparks = [];
        for (let i = 0; i < 150; i++) { const p = {}; spawn(p); sparks.push(p); }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        // Shake: short kicks on each impact, constant rumble while struggling
        let shake = 0;
        for (const k of KICKS) {
          const d = t - k;
          if (d >= 0 && d < 0.35) shake = Math.max(shake, (k === T_LOCK ? 14 : 7) * (1 - d / 0.35));
        }
        if (t > T_STRUGGLE && t < T_LOCK) shake = Math.max(shake, 3 + prog(t, T_STRUGGLE, T_LOCK) * 6);

        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.fillRect(0, 0, width, height);
        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        const locked = t >= T_LOCK;
        const struggle = prog(t, T_STRUGGLE, T_LOCK) * (locked ? 0 : 1);
        const push = struggle * (0.5 + 0.5 * Math.sin(t * 22));

        // Boundary radius for sparks: none before the first ring
        const bounded = t >= T_RINGS[0];
        const bR = locked ? R * 1.9 : R * 1.2 * (1 + push * 0.08);

        // ---- Sparks: fly away at first, then bounce off the boundary ----
        const orbVis = prog(t, T_ORB, T_ORB + 0.8);
        if (orbVis > 0) {
          c.fillStyle = '#ffc890';
          for (const p of sparks) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            const d = Math.hypot(p.x, p.y);
            if (bounded) {
              if (d > bR) {
                // Reflect off the circular wall
                const nx = p.x / d, ny = p.y / d;
                const dot = p.vx * nx + p.vy * ny;
                p.vx -= 2 * dot * nx;
                p.vy -= 2 * dot * ny;
                p.x = nx * bR * 0.99;
                p.y = ny * bR * 0.99;
              }
            } else if (d > Math.max(width, height)) {
              spawn(p);
            }
            c.globalAlpha = orbVis * 0.9;
            c.fillRect(cx + p.x, cy + p.y, p.s, p.s);
          }
        }

        // ---- Energy orb ----
        if (orbVis > 0) {
          const flicker = 1 + Math.sin(t * 13) * 0.08 + Math.random() * 0.06 * (locked ? 0 : 1);
          const size = R * (0.55 + push * 0.35) * flicker * (locked ? 0.85 : 1);
          glow(c, cx, cy, size * 4, locked ? '255,170,110' : '255,120,50', 0.55 * orbVis);
          glow(c, cx, cy, size * 1.4, '255,220,180', 0.9 * orbVis);
          glow(c, cx, cy, size * 0.5, '255,255,255', orbVis);
        }

        // ---- Seal rings slam in ----
        const radii = [R * 1.25, R * 1.6, R * 1.95];
        const dirs = [1, -1, 1];
        T_RINGS.forEach((tr, i) => {
          const k = prog(t, tr, tr + 0.35);
          if (k <= 0) return;
          const slam = 1 + (1 - ease.outCubic(k)) * 1.6;        // shrinks from big to its place
          const wobble = 1 + push * 0.07 * Math.sin(t * 25 + i);
          const r = radii[i] * slam * wobble;
          const rot = dirs[i] * t * (locked ? 0.25 : 0.6 + i * 0.2);
          sealRing(c, r, rot, 24 + i * 12, 0.85 * k, 1.6);
          if (k < 1) glow(c, cx, cy, r * 1.1, '150,220,255', 0.25 * (1 - k));
        });

        // ---- Chains from the corners to the outer ring ----
        const corners = [[0, 0], [width, 0], [0, height], [width, height]];
        corners.forEach(([x, y], i) => {
          const k = ease.outCubic(prog(t, T_CHAINS + i * 0.2, T_CHAINS + i * 0.2 + 0.45));
          if (k <= 0) return;
          const ang = Math.atan2(y - cy, x - cx);
          const ex = cx + Math.cos(ang) * (radii[2] + 10);
          const ey = cy + Math.sin(ang) * (radii[2] + 10);
          // Chains tremble while the energy struggles
          const tremble = push * 4;
          // Lower chains fade a bit when the title appears so the name stays readable
          const chainAlpha = 0.85 - (i >= 2 ? prog(t, 7.2, 8.0) * 0.5 : 0);
          const tip = chain(c, x, y, ex + (Math.random() - 0.5) * tremble, ey + (Math.random() - 0.5) * tremble, k, chainAlpha);
          if (tip && k >= 1) glow(c, ex, ey, 16, '200,240,255', 0.8);
        });

        // ---- Lock: hexagon barrier ----
        if (locked) {
          const k = ease.outCubic(prog(t, T_LOCK, T_LOCK + 0.8));
          const hr = R * 2.6 * (1.3 - k * 0.3);
          const rot = (t - T_LOCK) * 0.15;
          c.beginPath();
          for (let i = 0; i <= 6; i++) {
            const a = i / 6 * Math.PI * 2 + rot;
            const px = cx + Math.cos(a) * hr, py = cy + Math.sin(a) * hr;
            if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
          }
          c.globalAlpha = 0.08 * k;
          c.fillStyle = '#9fe0ff';
          c.fill();
          c.globalAlpha = 0.9 * k;
          c.strokeStyle = '#e0f6ff';
          c.lineWidth = 2.5;
          c.stroke();
          glow(c, cx, cy, hr * 1.3, '120,210,255', 0.18 * k);
        }

        c.restore();
        c.globalAlpha = 1;
      }
    };
  };

  // =====================================================================
  // Scene: Virtual (1 in 240,000)
  // Terminal text types out -> digital rain fills the screen -> the image
  // glitches harder and harder -> flash -> a neon wireframe world: a grid
  // floor rushing toward you and two spinning wireframe cubes.
  // =====================================================================
  SCENES.virtual = () => {
    const T_RAIN = 0.9;     // digital rain starts
    const T_GLITCH = 3.6;   // glitches start
    const T_WORLD = 5.6;    // flash, wireframe world appears
    const COL_W = 14;
    const GLYPHS = '0123456789ABCDEF<>/{}[]#$%&*+=';
    const LINES = [
      { at: 0.3, text: '> connecting…' },
      { at: 1.0, text: '> loading world.exe' },
      { at: 1.8, text: '> rendering aura…' },
      { at: 2.6, text: '> WARNING: luck overflow' }
    ];
    let cols = [];
    let W, H, cx, cy;

    const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

    function layout(width, height) {
      W = width;
      H = height;
      cx = width / 2;
      cy = height * 0.36;
      const n = Math.ceil(width / COL_W);
      cols = [];
      for (let i = 0; i < n; i++) {
        cols.push({ y: -Math.random() * height, v: 220 + Math.random() * 320, acc: 0, order: Math.random() });
      }
    }

    // Rotates and projects a 3D point onto the screen
    function project(x, y, z, ax, ay, size, ox, oy) {
      let x1 = x * Math.cos(ay) - z * Math.sin(ay);
      let z1 = x * Math.sin(ay) + z * Math.cos(ay);
      let y1 = y * Math.cos(ax) - z1 * Math.sin(ax);
      let z2 = y * Math.sin(ax) + z1 * Math.cos(ax);
      const f = 3 / (z2 + 4);
      return [ox + x1 * size * f, oy + y1 * size * f];
    }

    const CUBE_V = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CUBE_V.push([x, y, z]);
    const CUBE_E = [];
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) {
        const d = CUBE_V[i].reduce((s, v, k) => s + (v !== CUBE_V[j][k] ? 1 : 0), 0);
        if (d === 1) CUBE_E.push([i, j]);
      }
    }

    function cube(c, ax, ay, size, color, alpha, width) {
      const pts = CUBE_V.map(v => project(v[0], v[1], v[2], ax, ay, size, cx, cy));
      c.globalAlpha = alpha;
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      for (const [a, b] of CUBE_E) {
        c.moveTo(pts[a][0], pts[a][1]);
        c.lineTo(pts[b][0], pts[b][1]);
      }
      c.stroke();
      return pts;
    }

    function glitchBars(c, amount) {
      const colors = ['rgba(0,255,200,0.5)', 'rgba(255,0,200,0.45)', 'rgba(255,255,255,0.35)'];
      for (let i = 0; i < amount; i++) {
        c.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        const y = Math.random() * H;
        const x = Math.random() < 0.5 ? 0 : Math.random() * W * 0.6;
        c.fillRect(x, y, W * (0.2 + Math.random() * 0.8), 2 + Math.random() * 14);
      }
    }

    return {
      flashAt: T_WORLD,
      flashColor: '#b8fff0',
      textAt: 7.8,
      autoCloseAt: 22,

      init(width, height) { layout(width, height); },
      resize: layout,

      draw(c, t, dt, width, height) {
        const world = t >= T_WORLD;

        // Before the world: soft fade for rain trails. After: clean frame.
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = world ? '#000' : 'rgba(0,0,0,0.08)'; // low fade = long rain trails
        c.fillRect(0, 0, width, height);

        // Screen jitter while glitching
        c.save();
        const g = prog(t, T_GLITCH, T_WORLD);
        if (!world && g > 0 && Math.random() < 0.3 + g * 0.5) {
          c.translate((Math.random() - 0.5) * 10 * g, (Math.random() - 0.5) * 4 * g);
        }
        c.globalCompositeOperation = 'lighter';

        if (!world) {
          // ---- Digital rain ----
          const density = prog(t, T_RAIN, T_RAIN + 2.2);
          const freeze = prog(t, T_WORLD - 0.5, T_WORLD);
          c.font = `bold ${COL_W - 1}px monospace`;
          c.textBaseline = 'top';
          for (let i = 0; i < cols.length; i++) {
            const col = cols[i];
            if (col.order > density) continue;
            // Heads move in whole character steps, leaving a trail of glyphs behind
            col.acc += col.v * dt * (1 - freeze);
            while (col.acc >= COL_W) {
              col.acc -= COL_W;
              c.globalAlpha = 0.85;
              c.fillStyle = '#00ff9c';
              c.fillText(glyph(), i * COL_W, col.y); // old head turns green
              col.y += COL_W;
              if (col.y > height + 40) col.y = -Math.random() * height * 0.4;
            }
            c.globalAlpha = 1;
            c.fillStyle = '#e6fff8';
            c.fillText(glyph(), i * COL_W, col.y);
          }

          // ---- Terminal lines typing out (top left) ----
          const termVis = 1 - prog(t, 3.4, 4.2);
          if (termVis > 0) {
            c.font = 'bold 13px monospace';
            c.fillStyle = '#7dffd8';
            LINES.forEach((ln, i) => {
              const chars = Math.floor((t - ln.at) * 24);
              if (chars <= 0) return;
              c.globalAlpha = termVis * (i === 3 ? (0.6 + 0.4 * Math.sin(t * 14)) : 0.9);
              c.fillStyle = i === 3 ? '#ff7ad9' : '#7dffd8';
              c.fillText(ln.text.slice(0, chars), 18, height * 0.12 + i * 20);
            });
          }

          // ---- Glitch bars, getting stronger ----
          if (g > 0) {
            c.globalAlpha = 1;
            glitchBars(c, Math.round(1 + g * 8));
          }
        } else {
          // ---- Wireframe world ----
          const tt = t - T_WORLD;
          const k = ease.outCubic(prog(tt, 0, 1.6));
          const hy = height * 0.6;

          glow(c, cx, hy, width * 0.95, '0,255,200', 0.22 * k);
          glow(c, cx, hy, width * 0.4, '255,0,200', 0.12 * k);

          // Grid floor: lines toward the vanishing point + rows rushing toward you
          c.strokeStyle = '#00ffc8';
          c.lineWidth = 1;
          c.globalAlpha = 0.45 * k;
          c.beginPath();
          for (let i = -14; i <= 14; i++) {
            c.moveTo(cx + i * 5, hy);
            c.lineTo(cx + i * width * 0.16, height);
          }
          c.stroke();
          const rows = 14;
          for (let j = 0; j < rows; j++) {
            const d = ((j + tt * 1.6) % rows) / rows;
            const y = hy + (height - hy) * d * d;
            c.globalAlpha = 0.6 * d * k;
            c.beginPath();
            c.moveTo(0, y);
            c.lineTo(width, y);
            c.stroke();
          }
          // Horizon line
          c.globalAlpha = 0.9 * k;
          c.strokeStyle = '#aaffee';
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(0, hy);
          c.lineTo(width, hy);
          c.stroke();

          // Spinning cubes, growing in with a little overshoot
          const pop = k < 1 ? k * (1 + Math.sin(k * Math.PI) * 0.25) : 1;
          const size = Math.min(width, height) * 0.3 * pop;
          const pts = cube(c, tt * 0.7, tt * 1.1, size, '#aaffee', 0.95, 2);
          cube(c, -tt * 0.9, -tt * 1.4, size * 0.5, '#ff7ad9', 0.85, 1.5);
          for (const [px, py] of pts) glow(c, px, py, 12, '170,255,240', 0.8 * k);
          glow(c, cx, cy, size * 0.6, '0,255,200', 0.18 * k);

          // Occasional small glitches keep it feeling digital
          if (Math.random() < 0.06) glitchBars(c, 1 + Math.floor(Math.random() * 2));

          // Scanlines
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 0.16;
          c.fillStyle = '#000';
          for (let y = 0; y < height; y += 3) c.fillRect(0, y, width, 1);
        }

        c.restore();
        c.globalAlpha = 1;
      }
    };
  };

  // =====================================================================
  // Scene: Hollow Purple (1 in 1,000,000) - the biggest one
  // Black screen -> a blue orb that pulls energy in -> a red orb that
  // pushes energy out -> they circle each other with lightning and the
  // screen shakes -> they fuse into a purple sphere -> the sphere blasts
  // forward and wipes out everything -> an empty violet void with embers.
  // =====================================================================
  SCENES.hollowpurple = () => {
    const T_BLUE = 1.2;     // blue orb appears
    const T_RED = 2.8;      // red orb appears
    const T_PULL = 4.6;     // orbs start circling toward each other
    const T_FUSE = 7.0;     // collision (flash), purple sphere forms
    const T_LAUNCH = 8.6;   // sphere blasts forward and fills the screen
    const T_VOID = 9.6;     // aftermath
    let stars = [], blueParts = [], redParts = [], embers = [];
    let cx, cy, W, H, diag;

    function layout(width, height) {
      W = width;
      H = height;
      cx = width / 2;
      cy = height * 0.42;
      diag = Math.hypot(width, height);
    }

    function spawnBlue(p, bx, by) {
      p.a = Math.random() * Math.PI * 2;
      p.r = 70 + Math.random() * 150;
      p.s = 0.8 + Math.random() * 1.6;
      p.sp = 0.6 + Math.random() * 0.8;
      p.col = Math.random() < 0.5 ? '#5fb4ff' : '#bfe3ff';
    }

    function spawnRed(p) {
      p.a = Math.random() * Math.PI * 2;
      p.r = 4 + Math.random() * 10;
      p.v = 60 + Math.random() * 160;
      p.s = 0.8 + Math.random() * 1.8;
      p.col = Math.random() < 0.5 ? '#ff4a4a' : '#ffb0a0';
    }

    // Jagged lightning bolt between two points
    function bolt(c, x1, y1, x2, y2, spread) {
      const segs = 9;
      c.beginPath();
      c.moveTo(x1, y1);
      for (let i = 1; i < segs; i++) {
        const k = i / segs;
        c.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * spread,
                 y1 + (y2 - y1) * k + (Math.random() - 0.5) * spread);
      }
      c.lineTo(x2, y2);
      c.stroke();
    }

    // Wobbly ring with random crackle on its edge
    function crackleRing(c, x, y, r, amount) {
      const n = 48;
      c.beginPath();
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = r + (Math.random() - 0.5) * amount;
        const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.stroke();
    }

    // Orb positions: apart at first, then spiralling into the center
    function orbPositions(t) {
      const k = ease.inCubic(prog(t, T_PULL, T_FUSE));
      const d = W * 0.27 * (1 - k);
      const th = k * Math.PI * 2.2;
      return {
        bx: cx - Math.cos(th) * d, by: cy - Math.sin(th) * d * 0.45,
        rx: cx + Math.cos(th) * d, ry: cy + Math.sin(th) * d * 0.45,
        k, d
      };
    }

    return {
      teaser: 'everything goes quiet…',
      teaserAt: 0.5,
      teaserEnd: 2.6,
      flashAt: T_FUSE,
      flashColor: '#e3c4ff',
      textAt: 10.4,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        stars = [];
        for (let i = 0; i < 170; i++) {
          stars.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.1, p: Math.random() * 6.28 });
        }
        blueParts = [];
        for (let i = 0; i < 260; i++) { const p = {}; spawnBlue(p); p.r *= Math.random(); blueParts.push(p); }
        redParts = [];
        for (let i = 0; i < 220; i++) { const p = {}; spawnRed(p); p.r += Math.random() * 150; redParts.push(p); }
        embers = [];
        for (let i = 0; i < 160; i++) {
          embers.push({ x: Math.random(), y: Math.random(), vy: 10 + Math.random() * 35, s: 0.8 + Math.random() * 2, p: Math.random() * 6.28 });
        }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const o = orbPositions(t);

        // Screen shake: builds while the orbs close in, kicks at fusion and launch
        let shake = 0;
        if (t > T_PULL && t < T_FUSE) shake = o.k * 7;
        if (t >= T_FUSE && t < T_LAUNCH) shake = 9 * (1 - prog(t, T_FUSE, T_FUSE + 0.6)) + 2.5;
        if (t >= T_LAUNCH) shake = 14 * (1 - prog(t, T_LAUNCH, T_VOID + 0.6));

        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = t >= T_VOID ? 'rgba(10,0,18,0.35)' : 'rgba(0,0,0,0.33)';
        c.fillRect(0, 0, width, height);

        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        if (t < T_LAUNCH + 0.5) {
          // ---- Stars (they get wiped out by the blast) ----
          const starVis = prog(t, 0.2, 1.4) * (1 - prog(t, T_LAUNCH, T_LAUNCH + 0.5));
          c.fillStyle = '#e6e8ff';
          for (const s of stars) {
            c.globalAlpha = starVis * (0.3 + 0.25 * Math.sin(t * 2 + s.p));
            c.fillRect(s.x * width, s.y * height, s.s, s.s);
          }
        }

        if (t >= T_BLUE && t < T_FUSE) {
          // ---- Blue orb: particles spiral inward ----
          const vis = prog(t, T_BLUE, T_BLUE + 0.8);
          for (const p of blueParts) {
            p.r -= (40 + 160 / (p.r + 10) * 30) * p.sp * dt;
            p.a += (2.5 + 60 / (p.r + 8)) * dt;
            if (p.r < 4) spawnBlue(p);
            c.globalAlpha = vis * Math.min(1, (220 - p.r) / 80) * 0.9;
            c.fillStyle = p.col;
            c.fillRect(o.bx + Math.cos(p.a) * p.r, o.by + Math.sin(p.a) * p.r, p.s, p.s);
          }
          c.globalAlpha = 1;
          const pulse = 1 + Math.sin(t * 7) * 0.1;
          glow(c, o.bx, o.by, 90 * vis * pulse, '60,140,255', 0.7);
          glow(c, o.bx, o.by, 22 * vis * pulse, '220,240,255', 1);
        }

        if (t >= T_RED && t < T_FUSE) {
          // ---- Red orb: particles burst outward ----
          const vis = prog(t, T_RED, T_RED + 0.8);
          for (const p of redParts) {
            p.r += p.v * dt;
            if (p.r > 170) spawnRed(p);
            c.globalAlpha = vis * (1 - p.r / 170) * 0.95;
            c.fillStyle = p.col;
            c.fillRect(o.rx + Math.cos(p.a) * p.r, o.ry + Math.sin(p.a) * p.r, p.s, p.s);
          }
          c.globalAlpha = 1;
          const pulse = 1 + Math.sin(t * 9 + 1) * 0.12;
          glow(c, o.rx, o.ry, 90 * vis * pulse, '255,50,50', 0.7);
          glow(c, o.rx, o.ry, 22 * vis * pulse, '255,230,220', 1);
        }

        if (t >= T_PULL && t < T_FUSE) {
          // ---- Lightning between the orbs, more of it the closer they get ----
          const bolts = 1 + Math.round(o.k * 3);
          c.lineWidth = 1.4;
          for (let i = 0; i < bolts; i++) {
            if (Math.random() < 0.35 + o.k * 0.5) {
              c.globalAlpha = 0.5 + Math.random() * 0.5;
              c.strokeStyle = Math.random() < 0.5 ? '#d9b3ff' : '#ffffff';
              bolt(c, o.bx, o.by, o.rx, o.ry, 30 + o.d * 0.25);
            }
          }
          c.globalAlpha = 1;
          // Purple light grows between them
          glow(c, cx, cy, 40 + o.k * 160, '170,80,255', 0.15 + o.k * 0.45);
        }

        if (t >= T_FUSE && t < T_LAUNCH + 1.0) {
          // ---- Purple sphere: forms, crackles, then blasts forward ----
          const form = ease.outCubic(prog(t, T_FUSE, T_FUSE + 0.7));
          const blast = ease.inCubic(prog(t, T_LAUNCH, T_LAUNCH + 0.9));
          const r = (24 + form * 46) * (1 + Math.sin(t * 22) * 0.04) + blast * diag * 1.1;
          const fade = 1 - prog(t, T_LAUNCH + 0.6, T_LAUNCH + 1.0);

          glow(c, cx, cy, r * 2.6, '150,60,255', 0.55 * fade);

          // Solid sphere: bright center, deep purple body, glowing rim
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = fade;
          const sg = c.createRadialGradient(cx, cy, 0, cx, cy, r);
          sg.addColorStop(0, '#fbf2ff');
          sg.addColorStop(0.25, '#c48bff');
          sg.addColorStop(0.7, '#6a22c9');
          sg.addColorStop(0.92, '#9b55ff');
          sg.addColorStop(1, 'rgba(225,190,255,0.9)');
          c.fillStyle = sg;
          c.beginPath();
          c.arc(cx, cy, r, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';
          glow(c, cx, cy, r * 0.5, '255,245,255', 0.7 * fade);

          // Crackling edge rings
          c.lineWidth = 2;
          c.strokeStyle = '#e8ccff';
          c.globalAlpha = 0.8 * fade;
          crackleRing(c, cx, cy, r * 0.95, 6 + blast * 40);
          c.globalAlpha = 0.45 * fade;
          crackleRing(c, cx, cy, r * 1.25, 10 + blast * 60);

          // Small lightning bursting out of the sphere before the launch
          if (t < T_LAUNCH) {
            c.lineWidth = 1.2;
            for (let i = 0; i < 3; i++) {
              const a = Math.random() * Math.PI * 2;
              const len = r * (1.6 + Math.random() * 1.4);
              c.globalAlpha = 0.6;
              c.strokeStyle = '#f0e0ff';
              bolt(c, cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len, 18);
            }
          }

          // Solid purple wipe covering the whole screen at the peak of the blast
          if (blast > 0.6) {
            c.globalCompositeOperation = 'source-over';
            c.globalAlpha = ((blast - 0.6) / 0.4) * fade;
            c.fillStyle = '#b07cff';
            c.fillRect(-20, -20, width + 40, height + 40);
            c.globalCompositeOperation = 'lighter';
          }
          c.globalAlpha = 1;
        }

        if (t >= T_LAUNCH + 0.7) {
          // ---- Aftermath: violet void, embers rising, fading shock rings ----
          const vis = prog(t, T_LAUNCH + 0.7, T_VOID + 1.0);
          glow(c, cx, cy, diag * 0.55, '120,40,200', 0.22 * vis);
          for (const e of embers) {
            e.y -= e.vy * dt / height;
            if (e.y < -0.02) e.y = 1.02;
            c.globalAlpha = vis * (0.4 + 0.4 * Math.sin(t * 4 + e.p));
            c.fillStyle = e.p < 2 ? '#ffffff' : e.p < 4 ? '#c99cff' : '#8f5bff';
            c.fillRect(e.x * width + Math.sin(t + e.p) * 6, e.y * height, e.s, e.s);
          }
          c.lineWidth = 1.5;
          c.strokeStyle = '#c9a0ff';
          for (let i = 0; i < 3; i++) {
            const k = ((t - T_LAUNCH) * 0.35 + i / 3) % 1;
            c.globalAlpha = (1 - k) * 0.35 * vis;
            c.beginPath();
            c.arc(cx, cy, k * diag * 0.6, 0, Math.PI * 2);
            c.stroke();
          }
          c.globalAlpha = 1;
          // Faint purple core that remains
          const breathe = 1 + Math.sin(t * 2) * 0.1;
          glow(c, cx, cy, 60 * breathe, '200,140,255', 0.5 * vis);
        }

        c.restore();
        c.globalAlpha = 1;
      }
    };
  };

  // =====================================================================
  // Batch 3 cutscenes: Big Bang, Multiverse, Infinity (the biggest ones)
  // =====================================================================

  // ---------- Big Bang (1 in 5,000,000, ~11 s): nothing -> one dot -> explosion -> galaxies form ----------
  SCENES.bigbang = () => {
    const T_DOT = 2.0, T_BANG = 5.4, T_FORM = 7.6;
    const BEATS = [3.0, 3.8, 4.4, 4.85, 5.15];   // the dot pulses faster and faster
    let parts = [], gals = [], clouds = [];
    let W, H, cx, cy, M, diag;

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); diag = Math.hypot(width, height);
      gals = [];
      const spots = [[-0.28, -0.22], [0.26, -0.26], [0.0, 0.02], [-0.3, 0.24], [0.3, 0.2], [0.05, -0.42], [-0.05, 0.42]];
      spots.forEach(([x, y], i) => gals.push({ x: cx + x * width, y: cy + y * height * 0.7, r: M * (0.07 + (i === 2 ? 0.06 : 0.02 * (i % 2))), rot: Math.random() * 6.28, dir: i % 2 ? 1 : -1 }));
    }

    return {
      teaser: 'before time, there was nothing…',
      teaserAt: 0.5,
      teaserEnd: 3.2,
      flashAt: T_BANG,
      flashColor: '#ffffff',
      textAt: 10.8,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        parts = [];
        for (let i = 0; i < 950; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = Math.pow(Math.random(), 0.6) * diag * 0.9;
          const g = Math.floor(Math.random() * gals.length);
          parts.push({
            a, sp, g, d: Math.pow(Math.random(), 0.7), arm: i % 2, j: (Math.random() - 0.5) * 0.5,
            s: 0.8 + Math.random() * 1.5, delay: Math.random() * 0.6, hue: Math.random()
          });
        }
        const cols = ['120,80,255', '255,80,180', '60,160,255', '255,150,80'];
        clouds = [];
        for (let i = 0; i < 6; i++) clouds.push({ a: Math.random() * 6.28, d: 0.15 + Math.random() * 0.3, r: 0.25 + Math.random() * 0.2, col: cols[i % 4] });
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = t < T_BANG ? '#000' : 'rgba(0,0,0,0.4)';
        c.fillRect(0, 0, width, height);
        c.save();
        const bd = t - T_BANG;
        let shake = 0;
        BEATS.forEach(b => { const d = t - b; if (d >= 0 && d < 0.2) shake = Math.max(shake, 2 * (1 - d / 0.2)); });
        if (bd >= 0) shake = 16 * Math.max(0, 1 - bd / 1.8);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        if (bd < 0) {
          // ---- A single dot of light, beating faster ----
          const vis = prog(t, T_DOT, T_DOT + 0.8);
          let beat = 0;
          BEATS.forEach(b => { const d = t - b; if (d >= 0 && d < 0.4) beat = Math.max(beat, 1 - d / 0.4); });
          const build = prog(t, T_DOT, T_BANG);
          glow(c, cx, cy, (8 + beat * 30 + build * 20), '255,255,255', vis * (0.5 + beat * 0.5));
          c.globalAlpha = vis;
          c.fillStyle = '#fff';
          c.fillRect(cx - 1, cy - 1, 2, 2);
        } else {
          // ---- Explosion, then matter cools and gathers into galaxies ----
          const form = ease.inOut(prog(t, T_FORM, T_FORM + 2.4));
          const zoom = 1 - prog(bd, 2, 6) * 0.08;   // slow pull back of the camera

          // Glowing gas clouds appear as the universe cools
          const gas = prog(bd, 0.8, 3) * (1 - form * 0.4);
          for (const cl of clouds) {
            const x = cx + Math.cos(cl.a + t * 0.05) * cl.d * M * 1.4, y = cy + Math.sin(cl.a + t * 0.05) * cl.d * M;
            glow(c, x, y, cl.r * M * 1.6, cl.col, 0.22 * gas);
          }

          for (const p of parts) {
            const life = bd - p.delay * 0.15;
            if (life < 0) continue;
            // Free flight with strong drag
            const travel = p.sp * (1 - Math.exp(-life * 2.2)) * zoom;
            let x = cx + Math.cos(p.a) * travel, y = cy + Math.sin(p.a) * travel;
            if (form > 0) {
              // Target: a spot on a little spiral galaxy
              const g = gals[p.g];
              const ang = g.rot + g.dir * t * 0.6 * (1.4 - p.d) + p.arm * Math.PI + p.d * 4.5 + p.j;
              const tx = g.x + Math.cos(ang) * g.r * p.d * zoom;
              const ty = g.y + Math.sin(ang) * g.r * p.d * 0.55 * zoom;
              x += (tx - x) * form;
              y += (ty - y) * form;
            }
            // Color cools from white-hot to yellow/orange, then settles into star colors
            const cool = prog(life, 0, 2.5);
            let col;
            if (form > 0.3) col = p.hue < 0.5 ? '#cfe0ff' : p.hue < 0.8 ? '#ffe9c0' : '#ff9ad8';
            else col = cool < 0.25 ? '#ffffff' : cool < 0.55 ? '#fff0a0' : cool < 0.85 ? '#ffb060' : '#ff7a6a';
            c.globalAlpha = 0.85;
            c.fillStyle = col;
            c.fillRect(x, y, p.s, p.s);
          }

          // Galaxy cores
          if (form > 0) gals.forEach(g => glow(c, g.x, g.y, g.r * 0.6, '255,230,200', 0.5 * form));

          // Fireball and shock ring right after the bang
          const fb = 1 - prog(bd, 0, 1.4);
          if (fb > 0) glow(c, cx, cy, M * (0.2 + (1 - fb) * 0.9), '255,250,230', fb);
          const ring = prog(bd, 0, 2);
          if (ring < 1) {
            c.globalAlpha = (1 - ring) * 0.8;
            c.strokeStyle = '#fff6dc';
            c.lineWidth = 4 * (1 - ring) + 0.5;
            c.beginPath();
            c.arc(cx, cy, ring * diag * 0.8, 0, Math.PI * 2);
            c.stroke();
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // ---------- Multiverse (1 in 20,000,000, ~11 s): reality cracks like glass, shards show other worlds ----------
  SCENES.multiverse = () => {
    const T_CRACK = 1.8, T_SHATTER = 4.8, T_FLY = 8.6, T_BURST = 9.4;
    const KINDS = ['galaxy', 'aurora', 'fire', 'ocean', 'code', 'sakura', 'storm', 'void'];
    let stars, cracks = [], shards = [], bubbles = [];
    let W, H, cx, cy, M, diag;

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); diag = Math.hypot(width, height);
    }

    function buildGlass() {
      // Radial cracks from the center with a jagged ring crack, cut into shards
      const n = 8;
      const angs = [];
      for (let i = 0; i < n; i++) angs.push((i + 0.2 + Math.random() * 0.6) / n * Math.PI * 2);
      const ringR = angs.map(() => M * (0.28 + Math.random() * 0.14));
      const far = diag;
      const P = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      cracks = angs.map((a, i) => {
        const pts = [[cx, cy]];
        const steps = 10;
        for (let k = 1; k <= steps; k++) {
          const r = (k / steps) * far;
          pts.push(P(a + (Math.random() - 0.5) * 0.06, r));
        }
        return { pts, delay: i * 0.18 };
      });
      shards = [];
      for (let i = 0; i < n; i++) {
        const a0 = angs[i], a1 = angs[(i + 1) % n] + (i === n - 1 ? Math.PI * 2 : 0);
        const r0 = ringR[i], r1 = ringR[(i + 1) % n];
        const mid = (a0 + a1) / 2;
        shards.push({ poly: [[cx, cy], P(a0, r0), P(mid, (r0 + r1) / 2 * 1.05), P(a1, r1)], mid, inner: true, kind: KINDS[i % 8], spin: (Math.random() - 0.5) * 0.4 });
        shards.push({ poly: [P(a0, r0), P(a0, far), P(a1, far), P(a1, r1), P(mid, (r0 + r1) / 2 * 1.05)], mid, inner: false, kind: KINDS[(i + 4) % 8], spin: (Math.random() - 0.5) * 0.3 });
      }
      shards.forEach(s => {
        s.cx = s.poly.reduce((a, p) => a + p[0], 0) / s.poly.length;
        s.cy = s.poly.reduce((a, p) => a + p[1], 0) / s.poly.length;
        // Where its little world is drawn: inside the visible part of the shard
        const wr = s.inner ? M * 0.18 : M * 0.62;
        s.wx = clamp(cx + Math.cos(s.mid) * wr, W * 0.12, W * 0.88);
        s.wy = clamp(cy + Math.sin(s.mid) * wr, H * 0.08, H * 0.92);
      });
      // The ring crack between radial cracks
      for (let i = 0; i < n; i++) {
        const a0 = angs[i], a1 = angs[(i + 1) % n] + (i === n - 1 ? Math.PI * 2 : 0);
        const mid = (a0 + a1) / 2;
        cracks.push({ pts: [P(a0, ringR[i]), P(mid, (ringR[i] + ringR[(i + 1) % n]) / 2 * 1.05), P(a1, ringR[(i + 1) % n])], delay: 1.8 + i * 0.08, ring: true });
      }
    }

    // A tiny animated world drawn inside a shard (the shard is already clipped)
    function world(c, kind, s, t) {
      const x = s.wx, y = s.wy, r = M * 0.35;
      c.globalCompositeOperation = 'source-over';
      const bg = { galaxy: '#05031a', aurora: '#020c18', fire: '#1a0500', ocean: '#021a2e', code: '#000a04', sakura: '#2a1030', storm: '#0a0f1e', void: '#12001e' }[kind];
      c.fillStyle = bg;
      c.fillRect(x - diag, y - diag, diag * 2, diag * 2);
      c.globalCompositeOperation = 'lighter';
      if (kind === 'galaxy') {
        c.fillStyle = '#e8d8ff';
        for (let i = 0; i < 70; i++) {
          const d = (i / 70), a = i * 0.9 + t * 0.8 * (1.2 - d);
          c.fillRect(x + Math.cos(a) * d * r, y + Math.sin(a) * d * r * 0.5, 1.5, 1.5);
        }
        glow(c, x, y, r * 0.3, '255,200,255', 0.6);
      } else if (kind === 'aurora') {
        for (let i = 0; i < 24; i++) {
          const px = x - r + i * r / 12;
          const h = r * (0.4 + 0.3 * Math.sin(i * 0.5 + t * 2));
          c.globalAlpha = 0.35;
          c.fillStyle = i % 3 ? '#3cffa0' : '#b07cff';
          c.fillRect(px, y - h * 0.5 + Math.sin(i * 0.3 + t) * 8, r / 14, h);
        }
        c.globalAlpha = 1;
      } else if (kind === 'fire') {
        glow(c, x, y + r * 0.2, r * 0.8, '255,110,30', 0.7);
        c.fillStyle = '#ffc070';
        for (let i = 0; i < 30; i++) c.fillRect(x + Math.sin(i * 7.1) * r * 0.6, y + r * 0.5 - ((t * 60 + i * 23) % (r * 1.2)), 2, 2);
      } else if (kind === 'ocean') {
        c.strokeStyle = '#6fd0ff';
        c.lineWidth = 1.5;
        for (let i = 0; i < 8; i++) {
          c.globalAlpha = 0.5;
          c.beginPath();
          for (let k = -10; k <= 10; k++) {
            const px = x + k * r / 10, py = y - r * 0.4 + i * r * 0.12 + Math.sin(k * 0.6 + t * 2 + i) * 4;
            if (k === -10) c.moveTo(px, py); else c.lineTo(px, py);
          }
          c.stroke();
        }
        c.globalAlpha = 1;
      } else if (kind === 'code') {
        c.font = 'bold 12px monospace';
        c.fillStyle = '#2bff8a';
        for (let i = 0; i < 14; i++) {
          const px = x - r * 0.7 + i * r * 0.1;
          const py = y - r * 0.6 + ((t * 90 + i * 37) % (r * 1.2));
          c.fillText(String.fromCharCode(48 + ((i * 7 + Math.floor(t * 10)) % 10)), px, py);
        }
      } else if (kind === 'sakura') {
        c.fillStyle = '#ffb0d4';
        for (let i = 0; i < 26; i++) {
          const px = x - r * 0.7 + ((i * 31 + t * 25) % (r * 1.4));
          const py = y - r * 0.6 + ((i * 47 + t * 40) % (r * 1.2));
          c.beginPath();
          c.ellipse(px, py, 3, 1.8, i + t, 0, Math.PI * 2);
          c.fill();
        }
      } else if (kind === 'storm') {
        if (Math.sin(t * 5 + s.mid * 3) > 0.7) {
          c.strokeStyle = '#dfe8ff';
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(x, y - r * 0.6);
          for (let k = 1; k <= 6; k++) c.lineTo(x + (Math.random() - 0.5) * 30, y - r * 0.6 + k * r * 0.2);
          c.stroke();
        }
      } else {
        glow(c, x, y, r * 0.6, '180,60,255', 0.6);
        c.globalAlpha = 0.6;
        c.strokeStyle = '#e0b0ff';
        c.beginPath();
        c.arc(x, y, r * 0.2 * (1 + Math.sin(t * 3) * 0.1), 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
    }

    function crackPath(c, cr, k) {
      const n = Math.max(2, Math.ceil(cr.pts.length * k));
      c.beginPath();
      c.moveTo(cr.pts[0][0], cr.pts[0][1]);
      for (let i = 1; i < n; i++) c.lineTo(cr.pts[i][0], cr.pts[i][1]);
      c.stroke();
    }

    return {
      teaser: 'reality feels thin…',
      teaserAt: 0.4,
      teaserEnd: 2.4,
      flashAt: T_BURST,
      flashColor: '#ffffff',
      textAt: 10.6,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        stars = makeStars(160);
        buildGlass();
        const cols = ['255,90,200', '90,200,255', '120,255,160', '255,200,90', '180,110,255'];
        bubbles = [];
        for (let i = 0; i < 14; i++) bubbles.push({ a: Math.random() * 6.28, sp: 0.3 + Math.random() * 0.7, r: 12 + Math.random() * 34, col: cols[i % 5] });
      },

      resize(width, height) { layout(width, height); buildGlass(); },

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        c.save();
        let shake = 0;
        cracks.forEach(cr => { const d = t - (T_CRACK + cr.delay); if (d >= 0 && d < 0.25) shake = Math.max(shake, 4 * (1 - d / 0.25)); });
        if (t >= T_SHATTER && t < T_SHATTER + 0.6) shake = 10;
        if (t >= T_BURST) shake = 14 * Math.max(0, 1 - (t - T_BURST) / 1.2);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        if (t < T_SHATTER) {
          // ---- Our reality: stars, then glowing cracks spreading ----
          c.globalCompositeOperation = 'lighter';
          drawStars(c, stars, t, width, height, 1);
          c.lineJoin = 'round';
          for (const cr of cracks) {
            const k = prog(t, T_CRACK + cr.delay, T_CRACK + cr.delay + (cr.ring ? 0.3 : 0.9));
            if (k <= 0) continue;
            for (const [lw, col, al] of [[7, '#a0c8ff', 0.25], [2, '#ffffff', 0.95]]) {
              c.lineWidth = lw;
              c.strokeStyle = col;
              c.globalAlpha = al;
              crackPath(c, cr, k);
            }
          }
          c.globalAlpha = 1;
          glow(c, cx, cy, 30 + prog(t, T_CRACK, T_SHATTER) * 60, '220,230,255', 0.5 * prog(t, T_CRACK, T_SHATTER));
        } else {
          // ---- Behind the glass: a swirling rift of every color ----
          c.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 6; i++) {
            const a = t * 0.8 + i * Math.PI / 3;
            const col = ['255,60,160', '60,160,255', '80,255,160', '255,200,60', '170,80,255', '255,120,80'][i];
            glow(c, cx + Math.cos(a) * M * 0.12, cy + Math.sin(a) * M * 0.12, M * 0.5, col, 0.25);
          }
          glow(c, cx, cy, M * 0.18, '255,255,255', 0.6 + 0.3 * Math.sin(t * 6));

          // ---- Shards drift apart, each showing a different world ----
          const sep = ease.outCubic(prog(t, T_SHATTER, T_SHATTER + 2.5));
          const fly = ease.inCubic(prog(t, T_FLY, T_BURST + 0.2));
          for (const s of shards) {
            const dist = (s.inner ? 14 : 30) + sep * (s.inner ? 26 : 40) + fly * diag;
            const ox = Math.cos(s.mid) * dist, oy = Math.sin(s.mid) * dist;
            const rot = s.spin * (sep + fly * 3);
            c.save();
            c.translate(s.cx + ox, s.cy + oy);
            c.rotate(rot);
            c.translate(-s.cx, -s.cy);
            c.beginPath();
            s.poly.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
            c.closePath();
            c.save();
            c.clip();
            world(c, s.kind, s, t);
            c.restore();
            c.globalCompositeOperation = 'lighter';
            c.globalAlpha = 0.9;
            c.strokeStyle = '#ffffff';
            c.lineWidth = 2;
            c.stroke();
            c.restore();
          }

          // ---- After the burst: bubble universes floating outward ----
          if (t >= T_BURST) {
            const k = prog(t, T_BURST, T_BURST + 3);
            c.globalCompositeOperation = 'lighter';
            for (const b of bubbles) {
              const d = M * (0.1 + k * b.sp * 0.9);
              const x = cx + Math.cos(b.a + t * 0.1) * d, y = cy + Math.sin(b.a + t * 0.1) * d;
              const r = b.r * (0.5 + k * 0.8);
              glow(c, x, y, r * 1.6, b.col, 0.35);
              c.globalAlpha = 0.8;
              c.strokeStyle = `rgb(${b.col})`;
              c.lineWidth = 1.5;
              c.beginPath();
              c.arc(x, y, r, 0, Math.PI * 2);
              c.stroke();
            }
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.lineJoin = 'miter';
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // ---------- Infinity (1 in 100,000,000, ~12 s): a counter that never stops, an endless tunnel, ∞ drawn in light ----------
  SCENES.infinity = () => {
    const T_COUNT = 0.4, T_FREEZE = 4.2, T_TUNNEL = 4.6, T_DRAW = 6.6, T_PEAK = 8.8;
    let flow = [], stars;
    let W, H, cx, cy, M;

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); }

    // Point on the ∞ curve (lemniscate), u = 0..2π
    function lemni(u, a) {
      const s = Math.sin(u), co = Math.cos(u);
      const d = 1 + s * s;
      return [cx + a * co / d, cy + a * s * co / d];
    }

    function counterText(t) {
      const k = (t - T_COUNT) * 4.2;             // digits grow quickly
      if (k < 15) {
        const v = Math.floor(Math.pow(10, Math.max(0, k)));
        return v.toLocaleString('en-US');
      }
      // Beyond that: an ever-growing blur of digits
      let s = '';
      const len = Math.min(48, Math.floor(18 + (k - 15) * 6));
      for (let i = 0; i < len; i++) s += Math.floor(Math.random() * 10);
      return s;
    }

    return {
      flashAt: T_PEAK,
      flashColor: '#ffffff',
      textAt: 12.0,
      autoCloseAt: 28,

      init(width, height) {
        layout(width, height);
        stars = makeStars(120);
        flow = [];
        for (let i = 0; i < 360; i++) flow.push({ u: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 0.8, off: (Math.random() - 0.5) * 10, s: 1 + Math.random() * 1.8, h: Math.random() });
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = t < T_TUNNEL ? '#000' : 'rgba(0,0,0,0.35)';
        c.fillRect(0, 0, width, height);
        c.save();

        // Unstable: the image glitches now and then, more during the build-up
        let shake = 0;
        if (t > 1.5 && t < T_FREEZE) shake = prog(t, 1.5, T_FREEZE) * 6;
        if (t >= T_PEAK) shake = 14 * Math.max(0, 1 - (t - T_PEAK) / 1.4);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        if (t < T_TUNNEL) {
          // ---- The counter ----
          const vis = prog(t, 0, 0.4);
          const collapse = ease.inCubic(prog(t, T_FREEZE, T_TUNNEL));
          const txt = t < T_FREEZE ? counterText(t) : counterText(T_FREEZE - 0.01);
          // Shrink the font as the number gets longer so it always fits
          const size = Math.max(10, Math.min(64, (width * 0.9) / (txt.length * 0.62))) * (1 - collapse);
          if (size > 0.5) {
            c.font = `900 ${size}px system-ui, sans-serif`;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            const hueShift = prog(t, 2.5, T_FREEZE);
            // Red/blue copies drift apart: the number is becoming unstable
            const split = 1 + hueShift * 5;
            c.globalCompositeOperation = 'lighter';
            c.globalAlpha = vis * 0.7;
            c.fillStyle = '#ff3b6b';
            c.fillText(txt, cx - split, cy);
            c.fillStyle = '#3bc8ff';
            c.fillText(txt, cx + split, cy);
            c.globalAlpha = vis;
            c.fillStyle = '#ffffff';
            c.fillText(txt, cx, cy);
            c.textAlign = 'start';
            c.textBaseline = 'alphabetic';
          }
          if (collapse > 0) {
            c.globalCompositeOperation = 'lighter';
            glow(c, cx, cy, 10 + collapse * 40, '255,255,255', collapse);
          }
        } else {
          c.globalCompositeOperation = 'lighter';
          const tt = t - T_TUNNEL;

          // ---- Endless mirror tunnel of screen-shaped frames rushing toward you ----
          const N = 16;
          const speed = 0.35 + prog(tt, 0, 3) * 0.5 - (t >= T_PEAK ? prog(t, T_PEAK, T_PEAK + 1.5) * 0.6 : 0);
          const phase = (tt * speed) % 1;
          for (let i = 0; i < N; i++) {
            const z = (i + phase) / N;               // 0 = far, 1 = near
            const sc = Math.pow(z, 2.2) * 1.3;
            const w = width * sc, h = height * sc;
            const hue = (i * 22 + t * 60) % 360;
            const dimForTitle = 1 - prog(t, 11.6, 12.6) * 0.6;
            c.globalAlpha = Math.min(1, z * 1.4) * (1 - Math.max(0, z - 0.85) / 0.15) * 0.7 * dimForTitle;
            c.strokeStyle = `hsl(${hue},100%,65%)`;
            c.lineWidth = 1 + z * 3;
            c.save();
            c.translate(cx, cy);
            c.rotate(Math.sin(t * 0.4) * 0.15 + z * 0.3);
            c.strokeRect(-w / 2, -h / 2, w, h);
            c.restore();
          }
          c.globalAlpha = 1;

          // ---- ∞ drawn in light, then particles flowing along it ----
          const a = M * 0.42;
          const drawK = ease.inOut(prog(t, T_DRAW, T_DRAW + 1.8));
          if (drawK > 0) {
            const steps = 160;
            const upto = Math.floor(steps * drawK);
            c.lineCap = 'round';
            for (const [lw, al] of [[14, 0.15], [6, 0.4], [2.5, 1]]) {
              c.lineWidth = lw;
              for (let i = 0; i < upto; i++) {
                const u0 = (i / steps) * Math.PI * 2, u1 = ((i + 1) / steps) * Math.PI * 2;
                const [x0, y0] = lemni(u0, a), [x1, y1] = lemni(u1, a);
                c.globalAlpha = al;
                c.strokeStyle = `hsl(${(i / steps * 360 + t * 90) % 360},100%,${lw < 3 ? 85 : 60}%)`;
                c.beginPath();
                c.moveTo(x0, y0);
                c.lineTo(x1, y1);
                c.stroke();
              }
            }
            c.lineCap = 'butt';
            // Bright tracing head while drawing
            if (drawK < 1) {
              const [hx, hy] = lemni(drawK * Math.PI * 2, a);
              glow(c, hx, hy, 30, '255,255,255', 1);
            }
          }
          if (drawK >= 1) {
            const pulse = 1 + Math.sin(t * 3) * 0.05;
            for (const p of flow) {
              p.u += dt * p.sp * (t >= T_PEAK ? 1.8 : 1);
              const [x, y] = lemni(p.u, a * pulse);
              c.globalAlpha = 0.8;
              c.fillStyle = `hsl(${(p.h * 360 + t * 120) % 360},100%,75%)`;
              c.fillRect(x + p.off * Math.sin(p.u * 3), y + p.off * Math.cos(p.u * 2), p.s, p.s);
            }
            c.globalAlpha = 1;
            glow(c, cx, cy, M * 0.6, '255,140,220', 0.15 + 0.1 * Math.sin(t * 2));
          }

          // Glitch slices: the whole thing is unstable
          if (Math.random() < 0.08 + (t >= T_PEAK ? 0.05 : 0)) {
            c.globalAlpha = 0.5;
            for (let i = 0; i < 3; i++) {
              c.fillStyle = ['#ff3b6b', '#3bc8ff', '#ffffff'][i];
              c.fillRect(Math.random() * width * 0.4, Math.random() * height, width * (0.3 + Math.random() * 0.6), 1 + Math.random() * 6);
            }
            c.globalAlpha = 1;
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Glitch (event-only, shown as 1 in 404,404,404) - the best one.
  // Story: falling through the layers of a digital void.
  // PART 1 (0-10 s):
  //   0.2  a terminal types "signal lost / entering the void", then cracks
  //   1.8  the text shatters and we drop into a spinning tunnel of code
  //   4.6  LAYER BREACH: a scan line rips through, the code bursts into pixels
  //   4.7  free fall through a pixel storm, crashing through grid layers
  //   7.0  warp speed: light streaks, a dark core with a split-color rim appears
  //   9.0  everything freezes and the frozen picture corrupts itself
  //   9.45 black - only one green pixel remains: the core of the void
  // PART 2 (10-20 s):
  //   9.9  the pixel beats like a heart, sending waves through a grid of dead pixels
  //   11.6 the screen's pixels are ripped loose and pulled into a growing pixel core,
  //        "COMPILING GLITCH.EXE" gets stuck at 99%... ERR
  //   13.6 everything implodes into one point, a moment of black
  //   14.0 DETONATION: flash, triple split-color shockwaves, fragments flying at you
  //   14.4 the Glitch is born: spinning pixel sphere, orbiting code rings, circuit traces
  //   17.2 the sphere's pixels fly into place and spell GLITCH
  // =====================================================================
  SCENES.glitch = () => {
    const T_TYPE = 0.2, T_SHATTER = 1.8, T_BREAK = 4.6, T_WARP = 7.0, T_FREEZE = 9.0, T_DARK = 9.45;
    const GLYPHS = '0123456789ABCDEF<>/{}[]#$%&*+=?!';
    const LIME = '182,255,0';
    const PALETTE = ['#b6ff00', '#2be4ff', '#ff2bd6', '#ffffff', '#6dff7a'];
    const LINES = ['> signal lost', '> entering the void_'];
    let W, H, cx, cy, M, F;
    let atlas = null;           // pre-rendered glyphs: row 0 lime, row 1 white
    let tunnel = [], shards = [], cubes = [], streaks = [], hexRows = [];
    let shattered = false;
    let vignette = null;
    // Single-frame "subliminal" words flashing while falling [time, word]
    const FLASHES = [[2.55, 'ERROR'], [3.2, 'NULL'], [3.85, 'VOID'], [5.15, '404'], [5.85, 'FATAL'], [6.55, 'NULL'], [7.5, 'ERROR'], [8.15, 'VOID'], [8.75, 'GLITCH']];
    const flashPos = FLASHES.map(() => [(Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3]);

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.44; M = Math.min(width, height); F = M * 0.9;
      vignette = null; // rebuilt for the new size
    }

    // CRT scanlines + dark corners over the whole picture
    function screenTexture(c) {
      c.save();
      c.setTransform(c.canvas.width / W, 0, 0, c.canvas.width / W, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 0.13;
      c.fillStyle = '#000';
      for (let y = 0; y < H; y += 3) c.fillRect(0, y, W, 1);
      if (!vignette) {
        vignette = c.createRadialGradient(W / 2, H / 2, M * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
        vignette.addColorStop(0, 'rgba(0,0,0,0)');
        vignette.addColorStop(1, 'rgba(0,0,0,0.75)');
      }
      c.globalAlpha = 1;
      c.fillStyle = vignette;
      c.fillRect(0, 0, W, H);
      c.restore();
    }

    function buildAtlas() {
      atlas = document.createElement('canvas');
      atlas.width = GLYPHS.length * 32;
      atlas.height = 64;
      const g = atlas.getContext('2d');
      g.font = 'bold 26px monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let i = 0; i < GLYPHS.length; i++) {
        g.fillStyle = '#b6ff00';
        g.fillText(GLYPHS[i], i * 32 + 16, 16);
        g.fillStyle = '#f4ffe0';
        g.fillText(GLYPHS[i], i * 32 + 16, 48);
      }
    }

    // Draws glyph i (row 0 lime / 1 white) centered at x,y with size s
    function glyph(c, i, row, x, y, s) {
      c.drawImage(atlas, i * 32, row * 32, 32, 32, x - s / 2, y - s / 2, s, s);
    }

    // Screen tear: copies horizontal strips of the finished frame sideways
    function tear(c, n, shift) {
      const cv = c.canvas, k = cv.width / W;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      for (let i = 0; i < n; i++) {
        const sy = Math.floor(Math.random() * cv.height);
        const sh = Math.min(Math.floor((3 + Math.random() * 38) * k), cv.height - sy);
        if (sh <= 0) continue;
        const dx = Math.round((Math.random() - 0.5) * 2 * shift * k);
        c.drawImage(cv, 0, sy, cv.width, sh, dx, sy, cv.width, sh);
      }
      c.restore();
    }

    // Text with red / cyan copies split sideways
    function splitText(c, text, x, y, split, alpha) {
      c.globalAlpha = alpha * 0.8;
      c.fillStyle = '#ff2b6b';
      c.fillText(text, x - split, y);
      c.fillStyle = '#2be4ff';
      c.fillText(text, x + split, y);
      c.globalAlpha = alpha;
      c.fillStyle = '#b6ff00';
      c.fillText(text, x, y);
    }

    function spawnTunnel(p, far) {
      const col = Math.floor(Math.random() * 28);
      p.th = col / 28 * Math.PI * 2 + (Math.random() - 0.5) * 0.04;
      p.z = far ? 6 + Math.random() * 1.5 : 0.3 + Math.random() * 6;
      p.g = Math.floor(Math.random() * GLYPHS.length);
      p.head = Math.random() < 0.12;
    }

    function spawnCube(p, far) {
      p.x = (Math.random() - 0.5) * 4;
      p.y = (Math.random() - 0.5) * 4;
      p.z = far ? 5 + Math.random() * 2 : 0.4 + Math.random() * 6.5;
      p.s = 0.03 + Math.random() * 0.07;
      p.col = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    }

    function spawnStreak(p) {
      p.a = Math.random() * Math.PI * 2;
      p.r = 4 + Math.random() * 30;
      p.v = 1.5 + Math.random() * 2.5;
      p.col = Math.random() < 0.6 ? '#ffffff' : Math.random() < 0.5 ? '#b6ff00' : '#2be4ff';
    }

    // =====================================================================
    // PART 2 (9.45-20 s)
    // =====================================================================
    const T_GATHER = 11.6, T_IMPLODE = 13.6, T_BOOM = 14.0, T_BORN = 14.4, T_MORPH = 17.2, T_WORD = 18.4;
    const BEATS = [9.9, 10.55, 11.05, 11.4];
    const CELL = 16;

    // 5x7 pixel font for the final word
    const FONT = {
      G: ['.###.', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
      L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
      I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
      T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
      C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
      H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#']
    };

    let field = null, frags = [], sphere = [], wordCells = [], traces = [], p2Ready = false;

    function setupPart2() {
      p2Ready = true;
      // Grid of "dead pixels" covering the screen
      field = [];
      const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
      const dmax = Math.hypot(W, H) / 2;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const px = x * CELL + CELL / 2, py = y * CELL + CELL / 2;
          const d = Math.hypot(px - cx, py - cy) / dmax;
          field.push({ x: px, y: py, d, ph: Math.random() * 6.28, col: PALETTE[Math.floor(Math.random() * 3)] });
        }
      }
      // Explosion fragments
      frags = [];
      for (let i = 0; i < 650; i++) {
        const a = Math.random() * Math.PI * 2;
        frags.push({ a, v: 120 + Math.pow(Math.random(), 0.5) * 900, s: 2 + Math.random() * 5, col: PALETTE[Math.floor(Math.random() * PALETTE.length)], streak: Math.random() < 0.25 });
      }
      // The word GLITCH in cells (centered)
      const word = 'GLITCH';
      const cell = Math.min(10, Math.floor((W * 0.86) / (word.length * 6 - 1)));
      const totalW = (word.length * 6 - 1) * cell, totalH = 7 * cell;
      wordCells = [];
      [...word].forEach((ch, li) => {
        FONT[ch].forEach((row, ry) => {
          [...row].forEach((v, rx) => {
            if (v === '#') wordCells.push({ x: cx - totalW / 2 + (li * 6 + rx) * cell + cell / 2, y: cy - totalH / 2 + ry * cell + cell / 2, s: cell - 1 });
          });
        });
      });
      // Pixel sphere (evenly spread points); the first ones become the letters later
      sphere = [];
      const N = 340;
      for (let i = 0; i < N; i++) {
        const yy = 1 - (i / (N - 1)) * 2;
        const r = Math.sqrt(1 - yy * yy);
        const th = i * 2.39996;
        sphere.push({ x: Math.cos(th) * r, y: yy, z: Math.sin(th) * r, cell: wordCells[i % wordCells.length], main: i < wordCells.length, out: Math.random() * Math.PI * 2 });
      }
      // Circuit-board traces growing out from the core (right angles and diagonals only)
      traces = [];
      for (let i = 0; i < 16; i++) {
        const dir0 = i * (Math.PI / 8);
        const pts = [[cx + Math.cos(dir0) * M * 0.26, cy + Math.sin(dir0) * M * 0.26]];
        let dir = Math.round(dir0 / (Math.PI / 4)) * (Math.PI / 4);
        for (let k = 0; k < 8; k++) {
          if (k > 0 && Math.random() < 0.55) dir += (Math.random() < 0.5 ? 1 : -1) * Math.PI / 4;
          const len = 18 + Math.random() * 46;
          const [lx, ly] = pts[pts.length - 1];
          pts.push([lx + Math.cos(dir) * len, ly + Math.sin(dir) * len]);
        }
        let total = 0;
        const seg = [];
        for (let k = 1; k < pts.length; k++) {
          const l = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
          seg.push(l);
          total += l;
        }
        traces.push({ pts, seg, total, delay: Math.random() * 0.8, speed: 0.6 + Math.random() * 0.6 });
      }
    }

    // Point at distance d along a trace
    function traceAt(tr, d) {
      let rest = d;
      for (let k = 0; k < tr.seg.length; k++) {
        if (rest <= tr.seg[k]) {
          const f = rest / tr.seg[k], a = tr.pts[k], b = tr.pts[k + 1];
          return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, k];
        }
        rest -= tr.seg[k];
      }
      const last = tr.pts[tr.pts.length - 1];
      return [last[0], last[1], tr.seg.length];
    }

    function drawTraces(c, t, grow) {
      c.lineCap = 'square';
      for (const tr of traces) {
        const k = clamp((grow - tr.delay * 0.4) / 0.8, 0, 1);
        if (k <= 0) continue;
        const [ex, ey, segN] = traceAt(tr, tr.total * k);
        for (const [lw, al] of [[5, 0.18], [1.6, 0.9]]) {
          c.lineWidth = lw;
          c.globalAlpha = al;
          c.strokeStyle = '#b6ff00';
          c.beginPath();
          c.moveTo(tr.pts[0][0], tr.pts[0][1]);
          for (let i = 1; i <= segN && i < tr.pts.length; i++) c.lineTo(tr.pts[i][0], tr.pts[i][1]);
          c.lineTo(ex, ey);
          c.stroke();
        }
        // Little pads at the bends and the end
        c.globalAlpha = 0.9;
        c.fillStyle = '#e8ffb0';
        for (let i = 1; i <= segN && i < tr.pts.length; i++) c.fillRect(tr.pts[i][0] - 2, tr.pts[i][1] - 2, 4, 4);
        c.fillRect(ex - 3, ey - 3, 6, 6);
        // Data pulse racing outward along the finished trace
        if (k >= 1) {
          const pd = ((t * tr.speed * 180) % (tr.total + 60)) - 30;
          if (pd > 0 && pd < tr.total) {
            const [px, py] = traceAt(tr, pd);
            glow(c, px, py, 10, '230,255,180', 0.9);
          }
        }
      }
      c.lineCap = 'butt';
      c.globalAlpha = 1;
    }

    function part2(c, t, dt, width, height) {
      if (!p2Ready) setupPart2();
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      const boomD = t - T_BOOM;
      c.fillStyle = t >= T_BOOM && boomD < 1.2 ? 'rgba(0,0,0,0.35)' : '#000';
      c.fillRect(0, 0, width, height);

      // Shake
      let shake = 0;
      BEATS.forEach(b => { const d = t - b; if (d >= 0 && d < 0.18) shake = Math.max(shake, 3 * (1 - d / 0.18)); });
      if (t >= T_GATHER && t < T_IMPLODE) shake = Math.max(shake, 1 + prog(t, T_GATHER, T_IMPLODE) * 7);
      if (boomD >= 0) shake = Math.max(shake, 22 * Math.max(0, 1 - boomD / 1.6));
      c.save();
      if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
      c.globalCompositeOperation = 'lighter';

      // ---------- Awakening: heartbeat + waves through the dead pixels ----------
      if (t < T_GATHER) {
        let beat = 0, wave = -1;
        BEATS.forEach(b => {
          const d = t - b;
          if (d >= 0 && d < 0.35) beat = Math.max(beat, 1 - d / 0.35);
          if (d >= 0 && d < 1.0) wave = Math.max(wave, d / 1.0);
        });
        const vis = prog(t, T_DARK, T_DARK + 0.3);
        // Dead pixels light up as the wave passes them
        for (const f of field) {
          let a = 0.03 + 0.03 * Math.sin(t * 3 + f.ph);
          if (wave >= 0) a += Math.max(0, 0.6 - Math.abs(f.d - wave) * 8) * (1 - wave);
          if (a < 0.02) continue;
          c.globalAlpha = a * vis;
          c.fillStyle = f.col;
          c.fillRect(f.x - CELL / 2 + 1, f.y - CELL / 2 + 1, CELL - 2, CELL - 2);
        }
        glow(c, cx, cy, (20 + beat * 60) * vis, LIME, (0.5 + beat * 0.5) * vis);
        c.globalAlpha = vis;
        c.fillStyle = '#efffc0';
        const ps = 4 + beat * 4;
        c.fillRect(cx - ps / 2, cy - ps / 2, ps, ps);
        // Terminal line: "void detected" glitches into "it is awake"
        const msg = t < 10.7 ? '> void detected' : '> it is awake';
        const n = t < 10.7 ? Math.max(0, Math.floor((t - T_DARK - 0.15) * 26)) : Math.max(0, Math.floor((t - 10.7) * 26));
        if (n > 0) {
          let txt = msg.slice(0, n);
          if (t > 10.5 && t < 10.75) txt = txt.split('').map(ch => (Math.random() < 0.5 ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : ch)).join('');
          c.font = 'bold 16px monospace';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.globalCompositeOperation = 'source-over';
          splitText(c, txt, cx, cy + 52, 1.4 + (t > 10.5 && t < 10.75 ? 5 : 0), 0.95 * (1 - prog(t, 11.3, T_GATHER)));
          c.globalCompositeOperation = 'lighter';
          c.textAlign = 'start';
          c.textBaseline = 'alphabetic';
        }
      }

      // ---------- Gathering: the screen's pixels are pulled into the core ----------
      if (t >= T_GATHER && t < T_IMPLODE + 0.25) {
        const g = prog(t, T_GATHER, T_IMPLODE);
        for (const f of field) {
          // Edges first, then inward
          const start = T_GATHER + (1 - f.d) * 1.5;
          const k = ease.inCubic(clamp((t - start) / 0.55, 0, 1));
          if (k >= 1) continue;
          const x = f.x + (cx - f.x) * k, y = f.y + (cy - f.y) * k;
          const s = (CELL - 2) * (1 - k * 0.8);
          c.globalAlpha = (t >= start ? 0.85 : 0.08 + 0.05 * Math.sin(t * 6 + f.ph));
          c.fillStyle = f.col;
          c.fillRect(x - s / 2, y - s / 2, s, s);
        }
        // Pixel ball core: grows, then implodes
        const imp = ease.inCubic(prog(t, T_IMPLODE, T_BOOM - 0.1));
        const R = M * (0.04 + g * 0.16) * (1 - imp);
        if (R > 1) {
          glow(c, cx, cy, R * 2.6, LIME, 0.5);
          const step = 7;
          for (let y = -R; y <= R; y += step) {
            for (let x = -R; x <= R; x += step) {
              if (x * x + y * y > R * R) continue;
              const fl = Math.random();
              c.globalAlpha = 0.6 + fl * 0.4;
              c.fillStyle = fl < 0.08 ? '#ff2bd6' : fl < 0.16 ? '#2be4ff' : fl < 0.5 ? '#efffc0' : '#b6ff00';
              c.fillRect(cx + x - step / 2 + 0.5, cy + y - step / 2 + 0.5, step - 1, step - 1);
            }
          }
        }
        // Loading bar under the core: stuck at 99%... then ERR
        if (t < T_IMPLODE) {
          const pct = t < 13.0 ? Math.floor(ease.outCubic(prog(t, T_GATHER + 0.2, 13.0)) * 99) : 99;
          const err = t > 13.25;
          const filled = Math.round((pct / 100) * 14);
          const bar = '▓'.repeat(filled) + '░'.repeat(14 - filled);
          c.font = 'bold 14px monospace';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.globalCompositeOperation = 'source-over';
          splitText(c, 'COMPILING GLITCH.EXE', cx, cy + M * 0.32, 1.5 + g * 3, 0.9);
          if (err && Math.sin(t * 40) > -0.3) {
            c.globalAlpha = 1;
            c.fillStyle = '#ff2b6b';
            c.fillText(`${bar}  ERR`, cx + (Math.random() - 0.5) * 6, cy + M * 0.32 + 22);
          } else if (!err) {
            splitText(c, `${bar}  ${pct}%`, cx, cy + M * 0.32 + 22, 1, 0.9);
          }
          c.globalCompositeOperation = 'lighter';
          c.textAlign = 'start';
          c.textBaseline = 'alphabetic';
        }
        if (imp > 0) glow(c, cx, cy, 8 + (1 - imp) * 30, '255,255,255', 1);
      }

      // ---------- Detonation ----------
      if (boomD >= 0) {
        // Fragments exploding toward the camera
        if (boomD < 3.5) {
          for (const f of frags) {
            const life = boomD;
            const dist = f.v * (1 - Math.exp(-life * 1.6)) / 1.6;
            const x = cx + Math.cos(f.a) * dist, y = cy + Math.sin(f.a) * dist;
            const s = f.s * (1 + life * 2.2);
            c.globalAlpha = Math.max(0, 1 - life / 3.5);
            if (f.streak) {
              c.strokeStyle = f.col;
              c.lineWidth = 1.5;
              c.beginPath();
              c.moveTo(cx + Math.cos(f.a) * dist * 0.75, cy + Math.sin(f.a) * dist * 0.75);
              c.lineTo(x, y);
              c.stroke();
            } else {
              c.fillStyle = f.col;
              c.fillRect(x - s / 2, y - s / 2, s, s);
            }
          }
        }
        // Triple shockwaves in split colors
        for (let i = 0; i < 3; i++) {
          const k = prog(boomD - i * 0.14, 0, 1.4);
          if (k <= 0 || k >= 1) continue;
          const r = k * Math.hypot(width, height) * 0.75;
          c.lineWidth = 6 * (1 - k) + 1;
          for (const [col, ox] of [['#ff2b6b', -5], ['#2be4ff', 5], ['#efffc0', 0]]) {
            c.globalAlpha = (1 - k) * 0.85;
            c.strokeStyle = col;
            c.beginPath();
            c.arc(cx + ox * (1 - k), cy, r, 0, Math.PI * 2);
            c.stroke();
          }
        }
        // White-hot center fading
        const hot = 1 - prog(boomD, 0, 0.9);
        if (hot > 0) glow(c, cx, cy, M * (0.3 + (1 - hot) * 0.5), '240,255,210', hot);
        c.globalAlpha = 1;
      }

      // ---------- Glitch is born: pixel sphere, orbits, circuits ----------
      if (t >= T_BORN) {
        const born = ease.outCubic(prog(t, T_BORN, T_BORN + 1.2));
        const morph = ease.inOut(prog(t, T_MORPH, T_WORD));
        const R = M * 0.22 * born;

        // Faint twinkling dead-pixel background
        for (let i = 0; i < field.length; i += 3) {
          const f = field[i];
          const a = Math.max(0, Math.sin(t * 2 + f.ph * 3) - 0.85) * 2;
          if (a <= 0) continue;
          c.globalAlpha = a * 0.5;
          c.fillStyle = f.col;
          c.fillRect(f.x - CELL / 2 + 1, f.y - CELL / 2 + 1, CELL - 2, CELL - 2);
        }

        // Circuit traces spreading out
        drawTraces(c, t, prog(t, T_BORN + 0.3, T_BORN + 2.6) * 1.8);

        // Glow behind the sphere / word
        glow(c, cx, cy, M * 0.55 * born, LIME, 0.3 + 0.1 * Math.sin(t * 3));

        // Orbit rings of code (fade out during the morph)
        if (morph < 1) {
          for (let ring = 0; ring < 3; ring++) {
            const tilt = [0.35, -0.5, 1.2][ring];
            const rr = R * (1.35 + ring * 0.22);
            for (let i = 0; i < 22; i++) {
              const a = i / 22 * Math.PI * 2 + t * (1.2 + ring * 0.5) * (ring % 2 ? -1 : 1);
              const ex = Math.cos(a) * rr, ey = Math.sin(a) * rr * 0.32;
              const x = cx + ex * Math.cos(tilt) - ey * Math.sin(tilt);
              const y = cy + ex * Math.sin(tilt) + ey * Math.cos(tilt);
              c.globalAlpha = born * (1 - morph) * (Math.sin(a) > 0 ? 0.95 : 0.4);
              glyph(c, (i * 5 + ring * 3 + Math.floor(t * 12)) % GLYPHS.length, i % 5 === 0 ? 1 : 0, x, y, 12);
            }
          }
        }

        // The pixel sphere, sliced by glitches, then flying into the word
        const ay = t * 1.1, ax = Math.sin(t * 0.7) * 0.5;
        const sliceY = Math.random() < 0.35 ? cy + (Math.random() - 0.5) * R * 2 : null;
        const sliceH = 8 + Math.random() * 20, sliceDX = (Math.random() - 0.5) * 30;
        for (const p of sphere) {
          // Rotate
          let x1 = p.x * Math.cos(ay) - p.z * Math.sin(ay);
          let z1 = p.x * Math.sin(ay) + p.z * Math.cos(ay);
          let y1 = p.y * Math.cos(ax) - z1 * Math.sin(ax);
          let z2 = p.y * Math.sin(ax) + z1 * Math.cos(ax);
          const f = 2.6 / (z2 + 3);
          let sx = cx + x1 * R * f, sy = cy + y1 * R * f;
          if (sliceY !== null && Math.abs(sy - sliceY) < sliceH) sx += sliceDX;
          let size = 2 + (1 - z2) * 2.2;
          let alpha = 0.35 + (1 - (z2 + 1) / 2) * 0.65;
          let col = z2 < -0.3 ? '#efffc0' : z2 < 0.4 ? '#b6ff00' : '#4f7a00';
          if (morph > 0) {
            if (p.main) {
              // Fly to its letter cell
              sx += (p.cell.x - sx) * morph;
              sy += (p.cell.y - sy) * morph;
              size += (p.cell.s - size) * morph;
              alpha += (1 - alpha) * morph;
              if (morph > 0.6) col = '#b6ff00';
            } else {
              // Extra points burst away as sparks
              const d = morph * M * 0.9;
              sx += Math.cos(p.out) * d;
              sy += Math.sin(p.out) * d;
              alpha *= 1 - morph;
            }
          }
          if (alpha <= 0.01) continue;
          c.globalAlpha = alpha * born;
          c.fillStyle = col;
          c.fillRect(sx - size / 2, sy - size / 2, size, size);
        }

        // The finished word: red/cyan ghosts and glitch jumps
        if (t >= T_WORD) {
          const w = prog(t, T_WORD, T_WORD + 0.4);
          const jump = Math.random() < 0.12 ? (Math.random() - 0.5) * 14 : 0;
          for (const [col, ox, al] of [['#ff2b6b', -4, 0.55], ['#2be4ff', 4, 0.55]]) {
            c.globalAlpha = al * w;
            c.fillStyle = col;
            for (const cell of wordCells) c.fillRect(cell.x - cell.s / 2 + ox + jump, cell.y - cell.s / 2, cell.s, cell.s);
          }
          c.globalAlpha = w;
          c.fillStyle = '#efffc0';
          for (const cell of wordCells) c.fillRect(cell.x - cell.s / 2 + jump * 0.5 + 1.5, cell.y - cell.s / 2 + 1.5, cell.s - 3, cell.s - 3);
          const pulse = 1 + Math.sin((t - T_WORD) * 4) * 0.08;
          glow(c, cx, cy, M * 0.4 * pulse, LIME, 0.35 * w);
        }
        c.globalAlpha = 1;
      }

      c.restore();
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';

      // Screen tears: heavy at the blast, then now and then
      let tears = 0, shift = 0;
      if (boomD >= 0 && boomD < 0.8) { tears = 8; shift = 50 * (1 - boomD / 0.8) + 10; }
      else if (t >= T_GATHER && t < T_IMPLODE && Math.random() < 0.4) { tears = 2; shift = 14; }
      else if (t >= T_BORN && Math.random() < 0.07) { tears = 2 + Math.floor(Math.random() * 3); shift = 18; }
      else if (Math.abs(t - T_WORD) < 0.12) { tears = 6; shift = 30; }
      if (tears) tear(c, tears, shift);
      screenTexture(c);
    }

    return {
      flashAt: 14.0,
      flashColor: '#efffc0',
      textAt: 18.9,
      hideName: true,       // the pixel word drawn on the canvas is the title
      autoCloseAt: 32,

      init(width, height) {
        layout(width, height);
        buildAtlas();
        tunnel = [];
        for (let i = 0; i < 560; i++) { const p = {}; spawnTunnel(p, false); tunnel.push(p); }
        cubes = [];
        for (let i = 0; i < 420; i++) { const p = {}; spawnCube(p, false); cubes.push(p); }
        streaks = [];
        for (let i = 0; i < 240; i++) { const p = {}; spawnStreak(p); p.r = 4 + Math.random() * M; streaks.push(p); }
        hexRows = [];
        for (let i = 0; i < 9; i++) {
          let s = '';
          for (let k = 0; k < 40; k++) s += GLYPHS[Math.floor(Math.random() * 16)] + (k % 4 === 3 ? ' ' : '');
          hexRows.push({ text: s, y: (i + 0.5) / 9, v: (i % 2 ? 1 : -1) * (40 + Math.random() * 60) });
        }
        shards = [];
        shattered = false;
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        // ================= FREEZE: the last frame corrupts itself =================
        if (t >= T_FREEZE && t < T_DARK) {
          const k = prog(t, T_FREEZE, T_DARK);
          tear(c, 4 + Math.round(k * 10), 6 + k * 40);
          // Blocks of the picture drop out
          c.globalCompositeOperation = 'source-over';
          for (let i = 0; i < 2 + k * 8; i++) {
            c.globalAlpha = 0.9;
            c.fillStyle = Math.random() < 0.7 ? '#000' : PALETTE[Math.floor(Math.random() * 3)];
            c.fillRect(Math.random() * width, Math.random() * height, 10 + Math.random() * 80, 4 + Math.random() * 30);
          }
          c.globalAlpha = 1;
          return;
        }

        // ================= PART 2: from one pixel to the Glitch aura =================
        if (t >= T_DARK) {
          part2(c, t, dt, width, height);
          return;
        }

        // ================= Background: trails while moving =================
        const moving = t >= T_SHATTER;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = moving ? 'rgba(0,0,0,0.34)' : '#000';
        c.fillRect(0, 0, width, height);

        // Camera shake: on the breach and growing during warp
        let shake = 0;
        const bd = t - T_BREAK;
        if (bd >= 0 && bd < 0.6) shake = 14 * (1 - bd / 0.6);
        if (t >= T_WARP) shake = Math.max(shake, 2 + prog(t, T_WARP, T_FREEZE) * 7);
        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        // ================= 1. Terminal intro =================
        if (t < T_SHATTER) {
          c.font = 'bold 21px monospace';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          const crack = prog(t, 1.2, T_SHATTER);
          let charsLeft = Math.floor((t - T_TYPE) * 24);
          LINES.forEach((ln, i) => {
            const n = Math.max(0, Math.min(ln.length, charsLeft));
            charsLeft -= ln.length + 3;
            if (n <= 0) return;
            let txt = ln.slice(0, n);
            // Random characters flip into garbage as it cracks
            if (crack > 0) txt = txt.split('').map(ch => (Math.random() < crack * 0.35 ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : ch)).join('');
            const typing = n < ln.length || i === LINES.length - 1;
            const cursor = typing && Math.sin(t * 14) > 0 ? '█' : ' ';
            splitText(c, txt + cursor, cx + (Math.random() - 0.5) * crack * 6, cy - 18 + i * 34, 1 + crack * 6, 1);
          });
          c.textAlign = 'start';
          c.textBaseline = 'alphabetic';
          c.restore();
          if (crack > 0) tear(c, Math.round(crack * 6), 4 + crack * 22);
          screenTexture(c);
          return;
        }

        // Spinning camera while falling
        const roll = (t - T_SHATTER) * 0.22 + prog(t, T_WARP, T_FREEZE) * prog(t, T_WARP, T_FREEZE) * 1.6;
        const punch = 1 + (1 - ease.outCubic(prog(t, T_SHATTER, T_SHATTER + 0.45))) * 0.7; // the "drop"
        c.translate(cx, cy);
        c.rotate(roll);
        c.scale(punch, punch);
        c.translate(-cx, -cy);
        c.globalCompositeOperation = 'lighter';

        // ================= Shattered text flying past =================
        if (!shattered) {
          shattered = true;
          for (let i = 0; i < 160; i++) {
            const a = Math.random() * Math.PI * 2;
            shards.push({ x: (Math.random() - 0.5) * 1.4, y: (Math.random() - 0.5) * 0.25, z: 1.8, vx: Math.cos(a) * 0.4, vy: Math.sin(a) * 0.4, g: Math.floor(Math.random() * GLYPHS.length) });
          }
        }
        if (t < T_SHATTER + 1.2) {
          for (const s of shards) {
            s.z -= dt * 1.6;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            if (s.z <= 0.12) continue;
            const sc = F / s.z;
            c.globalAlpha = Math.min(1, s.z);
            glyph(c, s.g, 0, cx + s.x * sc * 0.5, cy + s.y * sc * 0.5, Math.min(70, 10 * (1.8 / s.z)));
          }
        }

        // ================= 2. Code tunnel =================
        if (t < T_BREAK + 0.15) {
          const into = prog(t, T_SHATTER, T_SHATTER + 1);
          const speed = 1.6 + prog(t, T_SHATTER, T_BREAK) * 3.4;
          const twist = (t - T_SHATTER) * 0.5;
          for (const p of tunnel) {
            p.z -= dt * speed;
            if (p.z < 0.18) spawnTunnel(p, true);
            const sc = F / p.z;
            const th = p.th + p.z * 0.22 + twist;   // walls spiral
            const x = cx + Math.cos(th) * 0.62 * sc;
            const y = cy + Math.sin(th) * 0.62 * sc;
            const size = Math.min(64, 0.085 * sc);
            if (size < 2) continue;
            c.globalAlpha = into * Math.min(1, (7 - p.z) / 2) * (p.z < 0.6 ? p.z / 0.6 : 1);
            if (Math.random() < 0.02) p.g = Math.floor(Math.random() * GLYPHS.length); // glyphs keep changing
            glyph(c, p.g, p.head ? 1 : 0, x, y, size);
          }
          c.globalAlpha = 1;
          // Light at the end of the tunnel
          glow(c, cx, cy, M * 0.18, LIME, 0.25 * into);
        }

        // ================= Layer breach =================
        if (bd >= 0 && bd < 0.5) {
          const k = bd / 0.5;
          // A blinding scan line sweeps down the screen
          const y = -height * 0.2 + k * height * 1.4;
          c.globalAlpha = 1 - k * 0.6;
          c.fillStyle = '#efffc0';
          c.fillRect(-width, y - 3, width * 3, 6);
          glow(c, cx, y, width * 0.8, LIME, 0.6 * (1 - k));
          c.globalAlpha = 0.5 * (1 - k);
          c.fillStyle = `rgb(${LIME})`;
          c.fillRect(-width, -height, width * 3, height * 3);
          c.globalAlpha = 1;
        }

        // ================= 3. Pixel storm + grid layers =================
        if (t >= T_BREAK) {
          const vis = prog(t, T_BREAK, T_BREAK + 0.3);
          const speed = 2.4 + prog(t, T_BREAK, T_FREEZE) * 5;
          for (const p of cubes) {
            p.z -= dt * speed;
            if (p.z < 0.15) spawnCube(p, true);
            const sc = F / p.z;
            const size = p.s * sc;
            if (size < 0.6) continue;
            c.globalAlpha = vis * Math.min(1, (7 - p.z) / 2);
            c.fillStyle = p.col;
            c.fillRect(cx + p.x * sc - size / 2, cy + p.y * sc - size / 2, size, size);
          }
          // Wireframe grid planes rushing through the camera: "layers" of the void
          const period = 0.55;
          const until = Math.min(t, T_WARP + 0.8);
          for (let k = 0; k < 6; k++) {
            const born = T_BREAK + 0.2 + k * period;
            if (born > until) break;
            const life = (t - born) / 1.1;              // 0 far .. 1 at camera
            if (life < 0 || life > 1) continue;
            const z = 5 * (1 - life) + 0.25;
            const half = 2.2 * F / z;
            const step = half * 2 / 10;
            c.globalAlpha = Math.min(1, life * 3) * (1 - Math.max(0, life - 0.8) / 0.2) * 0.55;
            c.strokeStyle = k % 2 ? '#2be4ff' : '#b6ff00';
            c.lineWidth = 1 + life * 2;
            c.beginPath();
            for (let i = 0; i <= 10; i++) {
              c.moveTo(cx - half + i * step, cy - half);
              c.lineTo(cx - half + i * step, cy + half);
              c.moveTo(cx - half, cy - half + i * step);
              c.lineTo(cx + half, cy - half + i * step);
            }
            c.stroke();
          }
          c.globalAlpha = 1;
        }

        // ================= 4. Warp: streaks + the void core =================
        if (t >= T_WARP) {
          const w = prog(t, T_WARP, T_FREEZE);
          // Huge hex numbers sliding in the background
          c.font = 'bold 22px monospace';
          c.textBaseline = 'middle';
          c.fillStyle = '#b6ff00';
          for (const r of hexRows) {
            c.globalAlpha = 0.07 + w * 0.08;
            c.fillText(r.text, ((t * r.v) % 400) - 200, r.y * height);
          }
          // Light streaks rushing outward
          c.lineWidth = 1.5;
          for (const s of streaks) {
            s.r += s.r * s.v * dt * (1 + w * 3);
            if (s.r > M * 1.2) spawnStreak(s);
            const len = s.r * (0.08 + w * 0.35);
            c.globalAlpha = Math.min(1, s.r / 60) * (0.5 + w * 0.5);
            c.strokeStyle = s.col;
            c.beginPath();
            c.moveTo(cx + Math.cos(s.a) * s.r, cy + Math.sin(s.a) * s.r);
            c.lineTo(cx + Math.cos(s.a) * (s.r + len), cy + Math.sin(s.a) * (s.r + len));
            c.stroke();
          }
          c.globalAlpha = 1;
          // The void: a black core growing in the middle with a split-color rim
          const vr = M * (0.02 + ease.inCubic(w) * 0.16) * (1 + Math.sin(t * 30) * 0.03 * w);
          glow(c, cx, cy, vr * 3, LIME, 0.35 + w * 0.3);
          c.globalCompositeOperation = 'source-over';
          c.fillStyle = '#000';
          c.beginPath();
          c.arc(cx, cy, vr, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';
          // Event horizon: a ring of code symbols spinning around the core
          for (let i = 0; i < 44; i++) {
            const a = i / 44 * Math.PI * 2 + t * (2.5 + w * 7) * (i % 2 ? 1 : -0.6);
            const rr = vr * (1.35 + (i % 3) * 0.18) + Math.sin(t * 9 + i) * 3;
            c.globalAlpha = 0.5 + 0.5 * w;
            glyph(c, (i * 7 + Math.floor(t * 20)) % GLYPHS.length, i % 4 === 0 ? 1 : 0, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 13 + w * 11);
          }
          const jitter = 2 + w * 5;
          for (const [col, ox] of [['#ff2b6b', -jitter], ['#2be4ff', jitter], ['#b6ff00', 0]]) {
            c.strokeStyle = col;
            c.lineWidth = 2;
            c.globalAlpha = 0.85;
            c.beginPath();
            c.arc(cx + ox + (Math.random() - 0.5) * jitter, cy, vr * 1.04, 0, Math.PI * 2);
            c.stroke();
          }
          c.globalAlpha = 1;
        }

        // ================= Subliminal words (one or two frames each) =================
        FLASHES.forEach(([ft, word], i) => {
          const d = t - ft;
          if (d < 0 || d > 0.085) return;
          const [ox, oy, rot] = flashPos[i];
          const big = word === 'GLITCH';
          c.save();
          c.translate(cx + ox * width, cy + oy * height);
          c.rotate(rot);
          c.font = `900 ${big ? 96 : 64 + (i % 3) * 14}px system-ui, sans-serif`;
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.globalCompositeOperation = 'lighter';
          splitText(c, word, 0, 0, big ? 10 : 6, big ? 1 : 0.85);
          c.restore();
        });

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';

        // ================= Screen tears over the finished frame =================
        let tears = 0, shift = 0;
        if (Math.random() < 0.06) { tears = 2; shift = 12; }
        if (bd >= 0 && bd < 0.5) { tears = 6; shift = 40; }
        if (t >= T_WARP) {
          const w = prog(t, T_WARP, T_FREEZE);
          if (Math.random() < 0.15 + w * 0.6) { tears = 1 + Math.round(w * 6); shift = 6 + w * 30; }
        }
        if (tears) tear(c, tears, shift);
        screenTexture(c);
      }
    };
  };

  // =====================================================================
  // Mutation: Virtual: Error (1 in 12,000,000, ~10 s)
  // Starts like Virtual... then it breaks:
  //   0.3  terminal boots normally, then "ERROR 0x56495254"
  //   2.5  ERROR floods the screen line after line
  //   3.5  red code rain, glitch bars, the image starts to shake
  //   5.4  red flash: the virtual world loads broken - torn floor, warped cubes
  //   6.2  "has stopped working" windows cascade across the screen
  //   8.8  the windows crash down, only one warped red cube keeps spinning
  // =====================================================================
  SCENES.virtual_error = () => {
    const T_FLOOD = 2.5, T_RAIN = 3.5, T_WORLD = 5.4, T_WINDOWS = 6.2, T_CRASH = 8.8;
    const COL_W = 14;
    const GL = '0123456789ABCDEF<>/{}[]#$%&*+=!?';
    const LINES = [
      { at: 0.3, text: '> connecting…', col: '#7dffd8' },
      { at: 0.9, text: '> loading world.exe', col: '#7dffd8' },
      { at: 1.5, text: '> rendering aura…', col: '#7dffd8' },
      { at: 2.0, text: '> ERROR 0x56495254', col: '#ff3b4f' }
    ];
    let W, H, cx, cy, cols = [], wins = [], lastWin = 0;

    const glyph = () => GL[Math.floor(Math.random() * GL.length)];

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.4;
      cols = [];
      for (let i = 0; i < Math.ceil(width / COL_W); i++) cols.push({ y: -Math.random() * height, v: 260 + Math.random() * 320, acc: 0, order: Math.random() });
    }

    function project(x, y, z, ax, ay, size) {
      const x1 = x * Math.cos(ay) - z * Math.sin(ay);
      const z1 = x * Math.sin(ay) + z * Math.cos(ay);
      const y1 = y * Math.cos(ax) - z1 * Math.sin(ax);
      const z2 = y * Math.sin(ax) + z1 * Math.cos(ax);
      const f = 3 / (z2 + 4);
      return [cx + x1 * size * f, cy + y1 * size * f];
    }

    const CV = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CV.push([x, y, z]);
    const CE = [];
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (CV[i].filter((v, k) => v !== CV[j][k]).length === 1) CE.push([i, j]);

    // Wireframe cube whose corners get pulled out of shape
    function brokenCube(c, ax, ay, size, warp, col, lw, t) {
      const pts = CV.map((v, i) => {
        const j = warp * (0.35 + 0.35 * Math.sin(t * 7 + i * 2.1));
        return project(v[0] * (1 + j * (i % 2 ? 1 : -0.6)), v[1] * (1 + j * 0.5), v[2], ax, ay, size);
      });
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      CE.forEach(([a, b], k) => {
        if (warp > 0.3 && k % 5 === Math.floor(t * 6) % 5) return; // an edge drops out
        c.moveTo(pts[a][0], pts[a][1]);
        c.lineTo(pts[b][0], pts[b][1]);
      });
      c.stroke();
      return pts;
    }

    function bars(c, n) {
      const colors = ['rgba(255,40,70,0.55)', 'rgba(255,0,200,0.4)', 'rgba(255,255,255,0.35)', 'rgba(0,255,200,0.3)'];
      for (let i = 0; i < n; i++) {
        c.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        c.fillRect(Math.random() < 0.5 ? 0 : Math.random() * W * 0.5, Math.random() * H, W * (0.2 + Math.random() * 0.8), 2 + Math.random() * 14);
      }
    }

    // Classic "stopped working" window
    function errorWindow(c, x, y, w, h, n) {
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.fillRect(x + 5, y + 6, w, h);           // shadow
      c.fillStyle = '#d9dce3';
      c.fillRect(x, y, w, h);
      c.fillStyle = '#b3263a';
      c.fillRect(x, y, w, 20);                  // title bar
      c.fillStyle = '#fff';
      c.font = 'bold 11px system-ui, sans-serif';
      c.textBaseline = 'middle';
      c.fillText('Virtual.exe', x + 8, y + 10);
      c.fillText('✕', x + w - 16, y + 10);
      // Red error icon
      c.fillStyle = '#d32f2f';
      c.beginPath();
      c.arc(x + 22, y + 44, 12, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#fff';
      c.font = 'bold 14px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText('✕', x + 22, y + 45);
      c.textAlign = 'start';
      c.fillStyle = '#1b1d24';
      c.font = '12px system-ui, sans-serif';
      c.fillText('Virtual.exe has stopped', x + 42, y + 38);
      c.fillText(`working. (0x${(0x5649 + n).toString(16).toUpperCase()})`, x + 42, y + 54);
      // OK button
      c.fillStyle = '#eef0f5';
      c.fillRect(x + w - 62, y + h - 28, 52, 20);
      c.strokeStyle = '#8a8f9c';
      c.lineWidth = 1;
      c.strokeRect(x + w - 62, y + h - 28, 52, 20);
      c.fillStyle = '#1b1d24';
      c.textAlign = 'center';
      c.fillText('OK', x + w - 36, y + h - 18);
      c.textAlign = 'start';
      c.textBaseline = 'alphabetic';
    }

    return {
      flashAt: T_WORLD,
      flashColor: '#ffb3bd',
      textAt: 9.9,
      autoCloseAt: 24,

      init(width, height) { layout(width, height); wins = []; lastWin = 0; },
      resize: layout,

      draw(c, t, dt, width, height) {
        const world = t >= T_WORLD;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = world ? '#050003' : t >= T_RAIN ? 'rgba(5,0,2,0.1)' : '#000';
        c.fillRect(0, 0, width, height);

        c.save();
        const g = prog(t, T_RAIN, T_WORLD);
        let shake = 0;
        if (!world && g > 0) shake = 2 + g * 8;
        const wd = t - T_WORLD;
        if (wd >= 0 && wd < 0.5) shake = 14 * (1 - wd / 0.5);
        if (t >= T_CRASH && t < T_CRASH + 0.6) shake = 10;
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake);

        if (!world) {
          c.globalCompositeOperation = 'lighter';
          // ---- Terminal: normal boot, then the error ----
          if (t < T_RAIN + 0.6) {
            c.font = 'bold 14px monospace';
            c.textBaseline = 'top';
            const fade = 1 - prog(t, T_RAIN, T_RAIN + 0.6);
            LINES.forEach((ln, i) => {
              const n = Math.floor((t - ln.at) * 24);
              if (n <= 0) return;
              c.globalAlpha = fade * (i === 3 ? 0.65 + 0.35 * Math.sin(t * 16) : 0.9);
              c.fillStyle = ln.col;
              c.fillText(ln.text.slice(0, n), 18, height * 0.12 + i * 20);
            });
            // ERROR floods the screen line after line
            if (t >= T_FLOOD) {
              const rows = Math.floor((t - T_FLOOD) * 34);
              c.font = 'bold 13px monospace';
              for (let r = 0; r < Math.min(rows, 60); r++) {
                c.globalAlpha = fade * (0.35 + (r % 3) * 0.2);
                c.fillStyle = r % 4 === 0 ? '#ffffff' : '#ff3b4f';
                c.fillText('ERROR ERROR ERROR ERROR ERROR ERROR ERROR'.slice(r % 6), (r * 37) % 30 - 10, height * 0.12 + 92 + r * 15);
              }
            }
          }
          // ---- Red code rain ----
          if (t >= T_RAIN) {
            const density = prog(t, T_RAIN, T_RAIN + 1.2);
            const freeze = prog(t, T_WORLD - 0.4, T_WORLD);
            c.font = `bold ${COL_W - 1}px monospace`;
            c.textBaseline = 'top';
            for (let i = 0; i < cols.length; i++) {
              const col = cols[i];
              if (col.order > density) continue;
              col.acc += col.v * dt * (1 - freeze);
              while (col.acc >= COL_W) {
                col.acc -= COL_W;
                c.globalAlpha = 0.8;
                c.fillStyle = '#ff2d45';
                c.fillText(glyph(), i * COL_W, col.y);
                col.y += COL_W;
                if (col.y > height + 40) col.y = -Math.random() * height * 0.4;
              }
              c.globalAlpha = 1;
              c.fillStyle = '#ffe6ea';
              c.fillText(glyph(), i * COL_W, col.y);
            }
            c.globalAlpha = 1;
            bars(c, Math.round(1 + g * 9));
          }
          c.textBaseline = 'alphabetic';
        } else {
          // ---- The broken virtual world ----
          c.globalCompositeOperation = 'lighter';
          const k = ease.outCubic(prog(wd, 0, 1.2));
          const hy = height * 0.6;
          glow(c, cx, hy, width, '255,30,60', 0.22 * k);
          // Torn grid floor: some rows slide sideways
          c.strokeStyle = '#ff3355';
          c.lineWidth = 1;
          c.globalAlpha = 0.5 * k;
          c.beginPath();
          for (let i = -14; i <= 14; i++) { c.moveTo(cx + i * 5, hy); c.lineTo(cx + i * width * 0.16, height); }
          c.stroke();
          for (let j = 0; j < 14; j++) {
            const d = ((j + wd * 1.4) % 14) / 14;
            const y = hy + (height - hy) * d * d;
            const off = Math.random() < 0.15 ? (Math.random() - 0.5) * 60 : 0;
            c.globalAlpha = 0.65 * d * k;
            c.beginPath();
            c.moveTo(off, y);
            c.lineTo(width + off, y);
            c.stroke();
          }
          // Warped cubes, getting more broken
          const warp = prog(wd, 0.3, 3);
          const crash = ease.inCubic(prog(t, T_CRASH, T_CRASH + 0.6));
          const size = Math.min(width, height) * 0.3 * k * (1 + crash * 0.15);
          c.globalAlpha = 0.95;
          const pts = brokenCube(c, wd * 0.8, wd * 1.3, size, warp, '#ff6b7f', 2, t);
          c.globalAlpha = 0.6 * (1 - crash);
          brokenCube(c, -wd * 1.1, -wd * 1.6, size * 0.5, warp, '#2be4ff', 1.5, t + 1);
          c.globalAlpha = 1;
          for (const [px, py] of pts) glow(c, px + (Math.random() - 0.5) * warp * 8, py, 12, '255,120,140', 0.8 * k);

          // ---- Error windows cascade (then crash down) ----
          if (t >= T_WINDOWS) {
            if (t < T_CRASH && t - lastWin > 0.065) {
              lastWin = t;
              const n = wins.length;
              const lane = Math.floor(n / 16);
              wins.push({ x: 14 + (n % 16) * 9 + lane * 40, y: height * 0.08 + (n % 16) * 22 + lane * 18, n, vy: 0, rot: 0, vr: (Math.random() - 0.5) * 3 });
            }
            const ww = Math.min(250, width - 60), wh = 96;
            for (const w of wins) {
              if (t >= T_CRASH) {
                w.vy += 1600 * dt;
                w.y += w.vy * dt;
                w.rot += w.vr * dt;
              }
              if (w.y > height + 40) continue;
              c.save();
              c.translate(w.x + ww / 2, w.y + wh / 2);
              c.rotate(w.rot);
              errorWindow(c, -ww / 2, -wh / 2, ww, wh, w.n);
              c.restore();
            }
            c.globalCompositeOperation = 'lighter';
          }
          if (Math.random() < 0.25 + warp * 0.3) bars(c, 1 + Math.floor(Math.random() * 3));

          // Scanlines
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 0.18;
          c.fillStyle = '#000';
          for (let y = 0; y < height; y += 3) c.fillRect(0, y, width, 1);
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Mutation: Bounded: Unbound (1 in 5,000,000, ~10 s)
  // The Bounded seal is already locked... and it fails:
  //   0.3  orb, three seal rings, four chains and the hexagon barrier appear
  //   2.2  the energy turns crimson, pushes harder, cracks spread over the barrier
  //   4.8  the chains snap one by one, links flying away
  //   5.4  the seal rings shatter into spinning pieces
  //   5.9  the barrier explodes (flash) - the energy is free
  //   6.0  raging energy whips tendrils across the screen, debris drifts around it
  // =====================================================================
  SCENES.bounded_unbound = () => {
    const T_STRAIN = 2.2, T_SNAP = 4.8, T_RINGS = 5.4, T_FREE = 5.9;
    let W, H, cx, cy, R, M;
    let sparks = [], links = [], ringBits = [], shards = [], cracks = [], tendrils = [];

    function layout(width, height) {
      W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); R = M * 0.12;
    }

    const corners = () => [[0, 0], [W, 0], [0, H], [W, H]];
    const hexPoint = (i, r, rot) => [cx + Math.cos(i / 6 * Math.PI * 2 + rot) * r, cy + Math.sin(i / 6 * Math.PI * 2 + rot) * r];

    function chainLinks(x1, y1, x2, y2) {
      const ang = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1);
      const out = [];
      for (let d = 0; d < len; d += 13) out.push({ x: x1 + Math.cos(ang) * d, y: y1 + Math.sin(ang) * d, ang, flat: out.length % 2 });
      return out;
    }

    function drawLink(c, l) {
      c.beginPath();
      c.ellipse(l.x, l.y, 8, l.flat ? 2 : 4.5, l.ang, 0, Math.PI * 2);
      c.stroke();
    }

    function sealRing(c, r, rot, ticks) {
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      for (let i = 0; i < ticks; i++) {
        const a = i / ticks * Math.PI * 2 + rot;
        const inner = r - (i % 4 === 0 ? 10 : 5);
        c.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      c.stroke();
    }

    return {
      teaser: 'the seal is weakening…',
      teaserAt: 0.4,
      teaserEnd: 2.6,
      flashAt: T_FREE,
      flashColor: '#ff9ab0',
      textAt: 9.4,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        sparks = [];
        for (let i = 0; i < 170; i++) {
          const a = Math.random() * Math.PI * 2, v = 90 + Math.random() * 220;
          sparks.push({ x: Math.cos(a) * 4, y: Math.sin(a) * 4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 1 + Math.random() * 1.8 });
        }
        // Cracks across the barrier, growing from random edge points
        cracks = [];
        for (let i = 0; i < 9; i++) {
          const a = Math.random() * Math.PI * 2;
          const pts = [[cx + Math.cos(a) * R * 2.55, cy + Math.sin(a) * R * 2.55]];
          let dir = a + Math.PI + (Math.random() - 0.5);
          for (let k = 0; k < 6; k++) {
            dir += (Math.random() - 0.5) * 1.2;
            const [lx, ly] = pts[pts.length - 1];
            pts.push([lx + Math.cos(dir) * (8 + Math.random() * 14), ly + Math.sin(dir) * (8 + Math.random() * 14)]);
          }
          cracks.push({ pts, at: T_STRAIN + 0.4 + i * 0.25 });
        }
        tendrils = [];
        for (let i = 0; i < 11; i++) tendrils.push({ a: i / 11 * Math.PI * 2, ph: Math.random() * 6.28, len: 0.6 + Math.random() * 0.5, w: 2 + Math.random() * 4 });
        links = []; ringBits = []; shards = [];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const free = t >= T_FREE;
        const strain = prog(t, T_STRAIN, T_FREE);
        const fd = t - T_FREE;

        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = free ? 'rgba(10,0,6,0.35)' : 'rgba(0,0,0,0.4)';
        c.fillRect(0, 0, width, height);
        c.save();
        let shake = strain * 6;
        [T_SNAP, T_SNAP + 0.15, T_SNAP + 0.3, T_SNAP + 0.45, T_RINGS].forEach(k => { const d = t - k; if (d >= 0 && d < 0.25) shake = Math.max(shake, 9 * (1 - d / 0.25)); });
        if (free) shake = Math.max(4 + Math.sin(t * 3) * 2, 20 * Math.max(0, 1 - fd / 1.2));
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        const appear = prog(t, 0.3, 1.6);
        // Energy color: warm orange -> crimson/violet as it breaks loose
        const hotCol = strain < 0.5 ? '255,140,60' : '255,40,90';
        const push = strain * (0.5 + 0.5 * Math.sin(t * (20 + strain * 20)));

        // ---- Sparks: bounce inside the seal, fly free after it breaks ----
        const bR = R * 1.9 * (1 + push * 0.08);
        c.fillStyle = strain > 0.5 ? '#ff7a9a' : '#ffc890';
        for (const p of sparks) {
          const sp = free ? 2.4 : 1 + strain;
          p.x += p.vx * dt * sp;
          p.y += p.vy * dt * sp;
          const d = Math.hypot(p.x, p.y);
          if (!free && d > bR) {
            const nx = p.x / d, ny = p.y / d, dot = p.vx * nx + p.vy * ny;
            p.vx -= 2 * dot * nx; p.vy -= 2 * dot * ny;
            p.x = nx * bR * 0.99; p.y = ny * bR * 0.99;
          } else if (free && d > Math.max(width, height)) {
            p.x = p.y = 0;
          }
          c.globalAlpha = appear * 0.9;
          c.fillRect(cx + p.x, cy + p.y, p.s, p.s);
        }

        // ---- The energy ----
        const flick = 1 + Math.sin(t * 13) * 0.08 + Math.random() * 0.08 * strain;
        const size = R * (0.6 + push * 0.4 + (free ? 1.2 * ease.outCubic(prog(fd, 0, 1.5)) : 0)) * flick;
        glow(c, cx, cy, size * 4.5, hotCol, 0.55 * appear);
        glow(c, cx, cy, size * 1.5, free ? '255,170,200' : '255,220,180', 0.9 * appear);
        glow(c, cx, cy, size * 0.55, '255,255,255', appear);

        if (!free) {
          // ---- Seal rings ----
          const radii = [R * 1.25, R * 1.6, R * 1.95];
          c.strokeStyle = '#bfeaff';
          c.lineWidth = 1.6;
          if (t < T_RINGS) {
            radii.forEach((r, i) => {
              const wob = 1 + push * 0.08 * Math.sin(t * 25 + i);
              c.globalAlpha = 0.85 * appear;
              sealRing(c, r * wob, (i % 2 ? -1 : 1) * t * (0.6 + i * 0.2 + strain), 24 + i * 12);
            });
          } else if (!ringBits.length) {
            // Shatter the rings into flying arcs
            radii.forEach((r, i) => {
              for (let k = 0; k < 7; k++) {
                const a0 = k / 7 * Math.PI * 2 + Math.random() * 0.2;
                ringBits.push({ r, a0, a1: a0 + 0.6 + Math.random() * 0.25, v: 120 + Math.random() * 220, spin: (Math.random() - 0.5) * 6, d: 0, rot: 0 });
              }
            });
          }
          // ---- Barrier with growing cracks ----
          const hr = R * 2.6;
          c.beginPath();
          for (let i = 0; i <= 6; i++) { const [x, y] = hexPoint(i, hr, t * 0.15); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
          c.globalAlpha = 0.07 * appear;
          c.fillStyle = '#9fe0ff';
          c.fill();
          c.globalAlpha = 0.9 * appear;
          c.strokeStyle = strain > 0.6 && Math.random() < 0.3 ? '#ff6b8a' : '#e0f6ff';
          c.lineWidth = 2.5;
          c.stroke();
          c.lineWidth = 1.5;
          for (const cr of cracks) {
            const k = prog(t, cr.at, cr.at + 0.5);
            if (k <= 0) continue;
            c.globalAlpha = 0.9;
            c.strokeStyle = '#ffffff';
            c.beginPath();
            const n = Math.max(2, Math.ceil(cr.pts.length * k));
            c.moveTo(cr.pts[0][0], cr.pts[0][1]);
            for (let i = 1; i < n; i++) c.lineTo(cr.pts[i][0], cr.pts[i][1]);
            c.stroke();
          }
          // ---- Chains: hold, tremble, then snap one by one ----
          c.strokeStyle = '#d6f2ff';
          c.lineWidth = 2;
          corners().forEach(([x, y], i) => {
            const ang = Math.atan2(y - cy, x - cx);
            const ex = cx + Math.cos(ang) * (R * 1.95 + 10), ey = cy + Math.sin(ang) * (R * 1.95 + 10);
            const k = ease.outCubic(prog(t, 0.6 + i * 0.15, 1.1 + i * 0.15));
            const snapAt = T_SNAP + i * 0.15;
            if (t < snapAt) {
              const tr = push * 4;
              const ls = chainLinks(x, y, ex + (Math.random() - 0.5) * tr, ey + (Math.random() - 0.5) * tr);
              const n = Math.floor(ls.length * k);
              c.globalAlpha = 0.85;
              for (let j = 0; j < n; j++) drawLink(c, ls[j]);
            } else if (!links.some(l => l.chain === i)) {
              // Snap: the links fly apart
              chainLinks(x, y, ex, ey).forEach((l, j, arr) => {
                const away = j > arr.length / 2 ? 1 : -1;
                links.push(Object.assign(l, { chain: i, vx: Math.cos(ang) * 160 * away + (Math.random() - 0.5) * 200, vy: Math.sin(ang) * 160 * away + (Math.random() - 0.5) * 200, va: (Math.random() - 0.5) * 8 }));
              });
            }
          });
        } else if (!shards.length) {
          // Barrier explodes into shards
          for (let i = 0; i < 6; i++) {
            const [x1, y1] = hexPoint(i, R * 2.6, t * 0.15), [x2, y2] = hexPoint(i + 1, R * 2.6, t * 0.15);
            for (let k = 0; k < 4; k++) {
              const f0 = k / 4, f1 = (k + 1) / 4;
              const a = Math.atan2((y1 + y2) / 2 - cy, (x1 + x2) / 2 - cx) + (Math.random() - 0.5) * 0.6;
              shards.push({ x1: x1 + (x2 - x1) * f0, y1: y1 + (y2 - y1) * f0, x2: x1 + (x2 - x1) * f1, y2: y1 + (y2 - y1) * f1, vx: Math.cos(a) * (200 + Math.random() * 400), vy: Math.sin(a) * (200 + Math.random() * 400), dx: 0, dy: 0, rot: 0, va: (Math.random() - 0.5) * 10 });
            }
          }
        }

        // ---- Flying debris: chain links, ring pieces, barrier shards ----
        const drag = Math.pow(0.97, dt * 60);
        const debrisFade = 1 - prog(t, 7.6, 9.2) * 0.85; // clears the way for the title
        c.strokeStyle = '#d6f2ff';
        c.lineWidth = 2;
        for (const l of links) {
          l.vx *= drag; l.vy *= drag;
          l.x += l.vx * dt; l.y += l.vy * dt; l.ang += l.va * dt;
          c.globalAlpha = 0.75 * debrisFade;
          drawLink(c, l);
        }
        c.strokeStyle = '#bfeaff';
        c.lineWidth = 2;
        for (const b of ringBits) {
          b.v *= drag; b.d += b.v * dt; b.rot += b.spin * dt;
          const mid = (b.a0 + b.a1) / 2;
          const ox = Math.cos(mid) * b.d, oy = Math.sin(mid) * b.d;
          c.globalAlpha = 0.8 * debrisFade;
          c.beginPath();
          c.arc(cx + ox, cy + oy, b.r, b.a0 + b.rot, b.a1 + b.rot);
          c.stroke();
        }
        c.lineWidth = 2.5;
        c.strokeStyle = '#e0f6ff';
        for (const s of shards) {
          s.vx *= drag; s.vy *= drag;
          s.dx += s.vx * dt; s.dy += s.vy * dt; s.rot += s.va * dt;
          const mx = (s.x1 + s.x2) / 2 + s.dx, my = (s.y1 + s.y2) / 2 + s.dy;
          const hl = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) / 2, a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1) + s.rot;
          c.globalAlpha = 0.9 * Math.max(0, 1 - fd / 3);
          c.beginPath();
          c.moveTo(mx - Math.cos(a) * hl, my - Math.sin(a) * hl);
          c.lineTo(mx + Math.cos(a) * hl, my + Math.sin(a) * hl);
          c.stroke();
        }

        // ---- Unbound: tendrils of energy whipping outward ----
        if (free) {
          const k = ease.outCubic(prog(fd, 0, 1.2));
          for (const td of tendrils) {
            const len = M * td.len * k * (0.85 + 0.15 * Math.sin(t * 2 + td.ph));
            const base = td.a + t * 0.35;
            for (const [lw, col, al] of [[td.w * 3, '255,40,90', 0.25], [td.w, '255,120,170', 0.7], [1.2, '255,235,245', 0.95]]) {
              c.globalAlpha = al;
              c.strokeStyle = `rgb(${col})`;
              c.lineWidth = lw;
              c.beginPath();
              for (let i = 0; i <= 18; i++) {
                const f = i / 18;
                const wave = Math.sin(f * 9 - t * 7 + td.ph) * 0.35 * f;
                const a = base + wave;
                const x = cx + Math.cos(a) * len * f, y = cy + Math.sin(a) * len * f;
                if (i) c.lineTo(x, y); else c.moveTo(x, y);
              }
              c.stroke();
            }
          }
          // Shockwave out of the broken seal
          const sw = prog(fd, 0, 1.4);
          if (sw < 1) {
            c.globalAlpha = (1 - sw) * 0.85;
            c.strokeStyle = '#ffd0dc';
            c.lineWidth = 5 * (1 - sw) + 1;
            c.beginPath();
            c.arc(cx, cy, sw * Math.hypot(width, height) * 0.7, 0, Math.PI * 2);
            c.stroke();
          }
          glow(c, cx, cy, M * 0.9, '200,20,80', 0.18 * k);
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Mutation: Hollow Purple: Overload (1 in 50,000,000, ~12 s)
  //   1.0  TWO blue orbs (pulling) and TWO red orbs (pushing) appear in the four corners
  //   3.0  all four spiral into a vortex, lightning arcing between every pair
  //   5.6  they fuse (flash) into a purple sphere far bigger than normal...
  //   5.6  ...that won't settle: it swells, cracks white, throws lightning at the edges
  //   8.2  it suddenly crushes into a single point - silence
  //   8.6  OVERLOAD: a purple-white blast swallows the screen, three shock rings
  //   9.5  a violet void remains around a burning purple ring with lightning crawling over it
  // =====================================================================
  SCENES.hollowpurple_overload = () => {
    const T_ORBS = 1.0, T_SPIRAL = 3.0, T_FUSE = 5.6, T_CRUSH = 8.2, T_BLAST = 8.6;
    let W, H, cx, cy, M, diag;
    let orbs = [], cracks = [], embers = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); diag = Math.hypot(width, height); }

    function bolt(c, x1, y1, x2, y2, spread, segs = 9) {
      c.beginPath();
      c.moveTo(x1, y1);
      for (let i = 1; i < segs; i++) {
        const k = i / segs;
        c.lineTo(x1 + (x2 - x1) * k + (Math.random() - 0.5) * spread, y1 + (y2 - y1) * k + (Math.random() - 0.5) * spread);
      }
      c.lineTo(x2, y2);
      c.stroke();
    }

    function crackle(c, r, amount) {
      c.beginPath();
      for (let i = 0; i <= 56; i++) {
        const a = i / 56 * Math.PI * 2, rr = r + (Math.random() - 0.5) * amount;
        if (i) c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); else c.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      c.stroke();
    }

    // Orb positions: start in four corners, spiral into the center
    function orbPos(o, t) {
      const k = ease.inCubic(prog(t, T_SPIRAL, T_FUSE));
      const a = o.a0 + k * Math.PI * 3;
      const d = o.d0 * (1 - k);
      return [cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8];
    }

    return {
      teaser: 'too much power…',
      teaserAt: 0.3,
      teaserEnd: 2.6,
      flashAt: T_FUSE,
      flashColor: '#e3c4ff',
      textAt: 11.2,
      autoCloseAt: 28,

      init(width, height) {
        layout(width, height);
        orbs = [];
        const d0 = M * 0.42;
        [['blue', -Math.PI * 0.75], ['red', -Math.PI * 0.25], ['blue', Math.PI * 0.25], ['red', Math.PI * 0.75]].forEach(([kind, a0], i) => {
          const parts = [];
          for (let k = 0; k < 120; k++) {
            const a = Math.random() * Math.PI * 2;
            parts.push(kind === 'blue'
              ? { a, r: 20 + Math.random() * 100, sp: 0.6 + Math.random() * 0.8, s: 1 + Math.random() * 1.5 }
              : { a, r: Math.random() * 90, v: 70 + Math.random() * 140, s: 1 + Math.random() * 1.6 });
          }
          orbs.push({ kind, a0, d0, parts, appear: T_ORBS + i * 0.35 });
        });
        cracks = [];
        for (let i = 0; i < 12; i++) {
          const a = Math.random() * Math.PI * 2;
          const pts = [[0, 0]];
          let dir = a;
          for (let k = 0; k < 5; k++) {
            dir += (Math.random() - 0.5) * 0.9;
            const [lx, ly] = pts[pts.length - 1];
            pts.push([lx + Math.cos(dir) * 0.2, ly + Math.sin(dir) * 0.2]);
          }
          cracks.push({ pts, at: 6.4 + i * 0.13 });
        }
        embers = [];
        for (let i = 0; i < 160; i++) embers.push({ x: Math.random(), y: Math.random(), v: 10 + Math.random() * 40, s: 0.8 + Math.random() * 2, p: Math.random() * 6.28 });
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const bd = t - T_BLAST;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = bd >= 0.9 ? 'rgba(12,0,22,0.4)' : 'rgba(0,0,0,0.33)';
        c.fillRect(0, 0, width, height);

        // Shake: grows with the overload, stops dead on the crush, huge on the blast
        let shake = 0;
        if (t > T_SPIRAL && t < T_FUSE) shake = prog(t, T_SPIRAL, T_FUSE) * 8;
        if (t >= T_FUSE && t < T_CRUSH) shake = 6 + prog(t, T_FUSE, T_CRUSH) * 12;
        if (bd >= 0) shake = 26 * Math.max(0, 1 - bd / 2) + (bd > 0.9 ? 2 : 0);
        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        // ---- Four orbs ----
        if (t < T_FUSE) {
          const pos = orbs.map(o => orbPos(o, t));
          orbs.forEach((o, i) => {
            const vis = prog(t, o.appear, o.appear + 0.7);
            if (vis <= 0) return;
            const [x, y] = pos[i];
            if (o.kind === 'blue') {
              c.fillStyle = '#9fd0ff';
              for (const p of o.parts) {
                p.r -= (40 + 1200 / (p.r + 10)) * p.sp * dt;
                p.a += (2.5 + 50 / (p.r + 8)) * dt;
                if (p.r < 4) { p.r = 60 + Math.random() * 70; p.a = Math.random() * Math.PI * 2; }
                c.globalAlpha = vis * 0.85;
                c.fillRect(x + Math.cos(p.a) * p.r, y + Math.sin(p.a) * p.r, p.s, p.s);
              }
              glow(c, x, y, 70 * vis, '60,140,255', 0.7);
              glow(c, x, y, 18 * vis, '220,240,255', 1);
            } else {
              c.fillStyle = '#ffa090';
              for (const p of o.parts) {
                p.r += p.v * dt;
                if (p.r > 120) p.r = 3;
                c.globalAlpha = vis * (1 - p.r / 120);
                c.fillRect(x + Math.cos(p.a) * p.r, y + Math.sin(p.a) * p.r, p.s, p.s);
              }
              glow(c, x, y, 70 * vis, '255,50,50', 0.7);
              glow(c, x, y, 18 * vis, '255,230,220', 1);
            }
          });
          // Lightning between every pair once they start spiraling
          if (t >= T_SPIRAL) {
            const k = prog(t, T_SPIRAL, T_FUSE);
            c.lineWidth = 1.4;
            for (let i = 0; i < 4; i++) {
              for (let j = i + 1; j < 4; j++) {
                if (Math.random() > 0.3 + k * 0.6) continue;
                c.globalAlpha = 0.5 + Math.random() * 0.5;
                c.strokeStyle = Math.random() < 0.5 ? '#d9b3ff' : '#ffffff';
                bolt(c, pos[i][0], pos[i][1], pos[j][0], pos[j][1], 26);
              }
            }
            glow(c, cx, cy, 60 + k * 200, '170,80,255', 0.15 + k * 0.5);
          }
        }

        // ---- The overloaded sphere ----
        if (t >= T_FUSE && bd < 0) {
          const form = ease.outCubic(prog(t, T_FUSE, T_FUSE + 0.8));
          const over = prog(t, T_FUSE + 0.6, T_CRUSH);
          const crush = ease.inCubic(prog(t, T_CRUSH, T_BLAST - 0.05));
          // Heartbeat-like pulses that get faster and harder
          const pulse = Math.pow(Math.max(0, Math.sin(t * (6 + over * 14))), 6) * over;
          const r = M * (0.12 + form * 0.1 + over * 0.12 + pulse * 0.05) * (1 - crush * 0.98);

          glow(c, cx, cy, r * 3.2, '150,60,255', 0.6);
          // Solid sphere, turning white-hot as it overloads
          c.globalCompositeOperation = 'source-over';
          const sg = c.createRadialGradient(cx, cy, 0, cx, cy, r);
          sg.addColorStop(0, '#ffffff');
          sg.addColorStop(0.25 + over * 0.3, over > 0.6 ? '#f0d8ff' : '#c48bff');
          sg.addColorStop(0.75, '#6a22c9');
          sg.addColorStop(0.93, '#a35cff');
          sg.addColorStop(1, 'rgba(235,200,255,0.95)');
          c.fillStyle = sg;
          c.beginPath();
          c.arc(cx, cy, r, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';

          // White cracks spreading over the sphere
          c.strokeStyle = '#ffffff';
          c.lineWidth = 2;
          for (const cr of cracks) {
            const k = prog(t, cr.at, cr.at + 0.35);
            if (k <= 0 || crush > 0.5) continue;
            c.globalAlpha = 0.9;
            c.beginPath();
            const n = Math.max(2, Math.ceil(cr.pts.length * k));
            for (let i = 0; i < n; i++) {
              const x = cx + cr.pts[i][0] * r * 4, y = cy + cr.pts[i][1] * r * 4;
              if (i) c.lineTo(x, y); else c.moveTo(x, y);
            }
            c.stroke();
          }

          // Crackling rim and lightning thrown at the screen edges
          c.strokeStyle = '#ecd6ff';
          c.lineWidth = 2;
          c.globalAlpha = 0.85;
          crackle(c, r * 1.02, 6 + over * 18);
          c.globalAlpha = 0.5;
          crackle(c, r * (1.3 + pulse * 0.3), 12 + over * 30);
          const bolts = Math.round(2 + over * 6);
          c.lineWidth = 1.5;
          for (let i = 0; i < bolts && crush === 0; i++) {
            const a = Math.random() * Math.PI * 2;
            const len = r * (1.5 + Math.random() * (1.5 + over * 4));
            c.globalAlpha = 0.6 + Math.random() * 0.4;
            c.strokeStyle = Math.random() < 0.5 ? '#f3e6ff' : '#b47cff';
            bolt(c, cx + Math.cos(a) * r, cy + Math.sin(a) * r, cx + Math.cos(a) * len, cy + Math.sin(a) * len, 22, 7);
          }
          // Pulse rings
          if (pulse > 0.5) {
            c.globalAlpha = (pulse - 0.5) * 1.4;
            c.strokeStyle = '#d9b3ff';
            c.lineWidth = 3;
            c.beginPath();
            c.arc(cx, cy, r * (1.6 + pulse), 0, Math.PI * 2);
            c.stroke();
          }
          if (crush > 0) glow(c, cx, cy, 10 + (1 - crush) * 40, '255,255,255', crush);
          c.globalAlpha = 1;
        }

        // ---- OVERLOAD blast ----
        if (bd >= 0) {
          const k = ease.outCubic(prog(bd, 0, 1.2));
          const fade = 1 - prog(bd, 0.6, 1.6);
          if (fade > 0) {
            glow(c, cx, cy, diag * (0.2 + k * 0.9), '200,120,255', fade);
            glow(c, cx, cy, diag * (0.1 + k * 0.5), '255,255,255', fade);
            c.globalCompositeOperation = 'source-over';
            c.globalAlpha = Math.max(0, fade - 0.2) * 0.9;
            c.fillStyle = '#c49aff';
            c.fillRect(-30, -30, width + 60, height + 60);
            c.globalCompositeOperation = 'lighter';
          }
          // Three shock rings
          for (let i = 0; i < 3; i++) {
            const s = prog(bd - i * 0.22, 0, 1.6);
            if (s <= 0 || s >= 1) continue;
            c.globalAlpha = (1 - s) * 0.9;
            c.strokeStyle = i === 1 ? '#ffffff' : '#c08bff';
            c.lineWidth = 7 * (1 - s) + 1;
            c.beginPath();
            c.arc(cx, cy, s * diag * 0.85, 0, Math.PI * 2);
            c.stroke();
          }

          // The void that is left: a burning purple ring with lightning crawling over it
          const v = prog(bd, 0.9, 2.2);
          if (v > 0) {
            for (const e of embers) {
              e.y -= e.v * dt / height;
              if (e.y < -0.02) e.y = 1.02;
              c.globalAlpha = v * (0.35 + 0.35 * Math.sin(t * 4 + e.p));
              c.fillStyle = e.p < 3 ? '#d6b0ff' : '#8f5bff';
              c.fillRect(e.x * width, e.y * height, e.s, e.s);
            }
            const rr = M * 0.3;
            glow(c, cx, cy, rr * 2.2, '140,50,255', 0.35 * v);
            c.globalCompositeOperation = 'source-over';
            c.globalAlpha = v;
            c.fillStyle = '#05000a';
            c.beginPath();
            c.arc(cx, cy, rr * 0.92, 0, Math.PI * 2);
            c.fill();
            c.globalCompositeOperation = 'lighter';
            for (const [lw, col, al] of [[12, '#7a2cff', 0.3], [5, '#b47cff', 0.7], [2, '#f3e6ff', 1]]) {
              c.globalAlpha = al * v;
              c.strokeStyle = col;
              c.lineWidth = lw;
              crackle(c, rr, 4);
            }
            c.lineWidth = 1.4;
            for (let i = 0; i < 3; i++) {
              const a = t * 1.5 + i * 2.1, a2 = a + 0.8 + Math.random() * 0.5;
              c.globalAlpha = v * 0.8;
              c.strokeStyle = '#ffffff';
              bolt(c, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, cx + Math.cos(a2) * rr, cy + Math.sin(a2) * rr, 30, 8);
            }
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Mutation: Nuclear: Meltdown (1 in 2,400,000, ~9 s)
  //   0.2  red alarm, a green radiation sign, CORE TEMP climbing, static noise
  //   2.4  the reactor core: a ring of fuel rods heating from green to white
  //   4.2  the rods crack and bend, TEMP shows ERR, the room shakes apart
  //   5.2  MELTDOWN: a toxic green-white flash
  //   5.2  a glowing green mushroom cloud rises, blue glow at the base,
  //        green lightning inside, radioactive fallout drifting down
  // =====================================================================
  SCENES.nuclear_meltdown = () => {
    const T_CORE = 2.4, T_CRACK = 4.2, T_BLAST = 5.2;
    let W, H, cx, ground, M, diag;
    let rods = [], cap = [], stem = [], fallout = [], noise = [];
    const puffCache = {};

    function layout(width, height) { W = width; H = height; cx = width / 2; ground = height * 0.72; M = Math.min(width, height); diag = Math.hypot(width, height); }

    // Pre-rendered soft puff per color (cheap to draw many)
    function puff(c, x, y, r, col, a) {
      let img = puffCache[col];
      if (!img) {
        img = document.createElement('canvas');
        img.width = img.height = 64;
        const g = img.getContext('2d');
        const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, `rgba(${col},1)`);
        gr.addColorStop(0.35, `rgba(${col},0.35)`);
        gr.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gr;
        g.fillRect(0, 0, 64, 64);
        puffCache[col] = img;
      }
      c.globalAlpha = a;
      c.drawImage(img, x - r, y - r, r * 2, r * 2);
    }

    // Toxic color cooling over time: white-green -> acid green -> dark olive
    function toxic(cool, hot) {
      const k = Math.round(clamp(cool - hot * 0.35, 0, 1) * 16) / 16;
      return `${Math.round(200 - k * 150)},${Math.round(255 - k * 120)},${Math.round(170 - k * 140)}`;
    }

    function radSign(c, x, y, r, rot, col, a) {
      c.globalAlpha = a;
      c.fillStyle = col;
      for (let i = 0; i < 3; i++) {
        const a0 = rot + i * (Math.PI * 2 / 3) - Math.PI / 6;
        c.beginPath();
        c.arc(x, y, r, a0, a0 + Math.PI / 3);
        c.arc(x, y, r * 0.3, a0 + Math.PI / 3, a0, true);
        c.closePath();
        c.fill();
      }
      c.beginPath();
      c.arc(x, y, r * 0.18, 0, Math.PI * 2);
      c.fill();
    }

    return {
      flashAt: T_BLAST,
      flashColor: '#d8ffb8',
      textAt: 8.6,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        rods = [];
        for (let i = 0; i < 12; i++) rods.push({ a: i / 12 * Math.PI * 2, bend: (Math.random() - 0.5) * 0.5, crackAt: T_CRACK + Math.random() * 0.8 });
        cap = [];
        for (let i = 0; i < 40; i++) cap.push({ th: Math.random() * 6.28, ph: Math.random() * 6.28, u: Math.random(), s: Math.random(), sp: 0.15 + Math.random() * 0.25 });
        stem = [];
        for (let i = 0; i < 36; i++) stem.push({ v: Math.random(), ph: Math.random() * 6.28, s: Math.random() });
        fallout = [];
        for (let i = 0; i < 160; i++) fallout.push({ x: Math.random(), y: Math.random() * -1, v: 25 + Math.random() * 45, s: 1 + Math.random() * 2, p: Math.random() * 6.28 });
        noise = [];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const bd = t - T_BLAST;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.save();

        if (bd < 0) {
          // ================= Before the blast: control room alarm =================
          c.fillStyle = '#020604';
          c.fillRect(0, 0, width, height);
          const heat = prog(t, 0.3, T_CRACK + 0.8);
          const crack = prog(t, T_CRACK, T_BLAST);
          const shake = heat * 3 + crack * 10;
          c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

          // Red alarm pulses at the edges
          const beat = Math.max(0, Math.sin(t * (5 + heat * 8)));
          const vg = c.createRadialGradient(cx, height / 2, height * 0.22, cx, height / 2, height * 0.75);
          vg.addColorStop(0, 'rgba(255,0,0,0)');
          vg.addColorStop(1, `rgba(255,20,20,${0.12 + beat * (0.35 + heat * 0.3)})`);
          c.fillStyle = vg;
          c.fillRect(0, 0, width, height);

          c.globalCompositeOperation = 'lighter';
          // Geiger-counter static, more of it as the core heats
          c.fillStyle = '#d6ffd0';
          for (let i = 0; i < 40 + heat * 300; i++) {
            c.globalAlpha = Math.random() * 0.6;
            c.fillRect(Math.random() * width, Math.random() * height, 1.5, 1.5);
          }

          const sy = height * 0.33;
          if (t < T_CORE + 0.6) {
            // Green radiation sign
            const v = prog(t, 0.2, 0.8) * (1 - prog(t, T_CORE, T_CORE + 0.6));
            glow(c, cx, sy, M * 0.35, '80,255,90', 0.3 * v * (0.6 + beat * 0.4));
            c.globalCompositeOperation = 'source-over';
            radSign(c, cx, sy, M * 0.16, t * 0.9, '#7dff5a', v);
            c.globalCompositeOperation = 'lighter';
          } else {
            // ---- Reactor core: a ring of fuel rods seen from above ----
            const v = prog(t, T_CORE, T_CORE + 0.6);
            const hot = prog(t, T_CORE, T_BLAST);
            const rr = M * 0.22;
            glow(c, cx, sy, rr * 1.9, hot < 0.6 ? '60,255,110' : '220,255,200', (0.35 + hot * 0.5) * v);
            // Blue Cherenkov glow in the middle
            glow(c, cx, sy, rr * 0.9, '80,160,255', 0.5 * v);
            for (const rod of rods) {
              const broken = t >= rod.crackAt;
              const a = rod.a + (broken ? rod.bend * prog(t, rod.crackAt, rod.crackAt + 0.4) : 0);
              const x = cx + Math.cos(a) * rr, y = sy + Math.sin(a) * rr;
              const col = hot < 0.4 ? '120,255,140' : hot < 0.75 ? '200,255,170' : '255,255,235';
              glow(c, x, y, 26 + hot * 26, col, 0.8 * v);
              c.globalAlpha = v;
              c.fillStyle = `rgb(${col})`;
              c.fillRect(x - 6, y - 6, 12, 12);
              if (broken) {
                // Crack: a jagged white line from the rod toward the center
                c.strokeStyle = '#ffffff';
                c.lineWidth = 1.5;
                c.beginPath();
                c.moveTo(x, y);
                for (let k = 1; k <= 4; k++) c.lineTo(x + (cx - x) * k / 5 + (Math.random() - 0.5) * 12, y + (sy - y) * k / 5 + (Math.random() - 0.5) * 12);
                c.stroke();
              }
            }
          }

          // Readout: CORE TEMP climbing, then ERR
          const temp = Math.floor(300 + Math.pow(heat, 2.2) * 9700);
          const err = t > T_CRACK + 0.3;
          c.globalCompositeOperation = 'source-over';
          c.font = 'bold 15px monospace';
          c.textAlign = 'center';
          c.globalAlpha = 0.95;
          c.fillStyle = heat > 0.6 ? '#ff4040' : '#9dff8a';
          c.fillText('CORE TEMP', cx, height * 0.6);
          c.font = 'bold 34px monospace';
          if (err) {
            if (Math.sin(t * 30) > -0.2) { c.fillStyle = '#ff3030'; c.fillText('ERR', cx + (Math.random() - 0.5) * 8, height * 0.6 + 40); }
          } else {
            c.fillText(`${temp.toLocaleString('en-US')}°C`, cx, height * 0.6 + 40);
          }
          if (heat > 0.5) {
            c.font = 'bold 13px monospace';
            c.fillStyle = '#ff6060';
            c.globalAlpha = 0.5 + 0.5 * Math.sin(t * 12);
            c.fillText('!! CRITICAL !!', cx, height * 0.6 + 72);
          }
          c.textAlign = 'start';
        } else {
          // ================= Meltdown =================
          const shake = 16 * Math.max(0, 1 - bd / 1.8) + 1.5;
          c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

          // Poisoned sky
          const glowSky = 1 - prog(bd, 0, 4) * 0.6;
          const sky = c.createLinearGradient(0, 0, 0, ground);
          sky.addColorStop(0, '#020a04');
          sky.addColorStop(0.55, `rgb(${Math.round(20 * glowSky)},${Math.round(70 * glowSky)},${Math.round(25 * glowSky)})`);
          sky.addColorStop(1, `rgb(${Math.round(110 * glowSky)},${Math.round(220 * glowSky)},${Math.round(90 * glowSky)})`);
          c.fillStyle = sky;
          c.fillRect(-20, -20, width + 40, ground + 20);

          c.globalCompositeOperation = 'lighter';
          const rise = ease.outCubic(prog(bd, 0, 3));
          const capY = ground - (ground - height * 0.27) * rise;
          const capRx = width * (0.12 + 0.24 * rise);
          const capRy = capRx * 0.5;
          const cool = prog(bd, 0.6, 4.5);

          // Stem
          for (const p of stem) {
            p.v = (p.v + dt * 0.3) % 1;
            const y = ground - (ground - capY) * p.v;
            const x = cx + Math.sin(p.v * 9 + p.ph + t) * width * 0.015;
            puff(c, x, y, width * (0.17 - 0.05 * p.v) * (0.75 + 0.25 * p.s) * Math.min(1, rise * 2), toxic(cool, 0.2), 0.5);
          }
          // Cap: rolling toxic cloud
          for (const p of cap) {
            p.ph += dt * (1.2 + p.sp);
            p.th += dt * p.sp * 0.3;
            const x = cx + Math.cos(p.th) * capRx * (0.45 + 0.55 * p.u);
            const y = capY + Math.sin(p.th) * capRy * 0.35 + Math.sin(p.ph) * capRy * 0.5;
            puff(c, x, y, capRx * (0.3 + 0.22 * p.s), toxic(cool, 1 - p.u), 0.6);
          }
          glow(c, cx, capY, capRx * 0.8, '230,255,200', 0.5 * (1 - cool * 0.6));
          // Green lightning inside the cloud
          if (Math.random() < 0.35) {
            c.strokeStyle = '#e8ffd0';
            c.lineWidth = 1.5;
            c.globalAlpha = 0.8;
            const a = Math.random() * Math.PI * 2;
            c.beginPath();
            c.moveTo(cx + Math.cos(a) * capRx * 0.2, capY);
            for (let k = 1; k <= 5; k++) c.lineTo(cx + Math.cos(a) * capRx * 0.2 * (1 + k * 0.6) + (Math.random() - 0.5) * 20, capY + Math.sin(a) * capRy * 0.2 * k + (Math.random() - 0.5) * 14);
            c.stroke();
          }
          // Blinding fireball + blue Cherenkov ring at the base
          const fb = 1 - prog(bd, 0, 1.5);
          if (fb > 0) glow(c, cx, ground - 10, width * 0.5 * (0.5 + (1 - fb)), '230,255,210', fb);
          glow(c, cx, ground, width * 0.35, '80,160,255', 0.35 * rise);
          // Shockwave
          const sw = prog(bd, 0, 1.8);
          if (sw < 1) {
            c.globalAlpha = (1 - sw) * 0.9;
            c.strokeStyle = '#e8ffd0';
            c.lineWidth = 3 * (1 - sw) + 0.5;
            c.beginPath();
            c.ellipse(cx, ground, sw * width * 1.3, sw * width * 0.18, 0, 0, Math.PI * 2);
            c.stroke();
            c.globalAlpha = (1 - sw) * 0.4;
            c.beginPath();
            c.arc(cx, ground, sw * diag * 0.9, 0, Math.PI * 2);
            c.stroke();
          }

          // Ground
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 1;
          c.fillStyle = '#030603';
          c.fillRect(-20, ground, width + 40, height - ground + 20);
          c.globalCompositeOperation = 'lighter';
          c.fillStyle = `rgba(140,255,110,${0.5 * glowSky})`;
          c.fillRect(-20, ground, width + 40, 2);

          // Radioactive fallout drifting down
          const fv = prog(bd, 1, 2.5);
          for (const f of fallout) {
            f.y += f.v * dt / height;
            if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
            c.globalAlpha = fv * (0.5 + 0.4 * Math.sin(t * 5 + f.p));
            c.fillStyle = f.p < 2 ? '#e8ffc8' : '#7dff5a';
            c.fillRect(f.x * width + Math.sin(t + f.p) * 10, f.y * height, f.s, f.s);
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Mutation: Galaxy: Collapse (1 in 819,200, ~9 s)
  //   0.3  stars fade in and a spiral galaxy forms, like Galaxy
  //   3.2  its spin speeds up, the arms wind tighter, the core turns red and unstable
  //   5.6  everything is dragged into the center as streaks
  //   6.4  it collapses into one point - darkness
  //   6.7  ignition: a blinding core with two jets firing out of it, rings of gravity waves
  // =====================================================================
  SCENES.singularity_collapse = () => {
    const T_FORM = 0.8, T_WIND = 3.2, T_PULL = 5.6, T_POINT = 6.4, T_IGNITE = 6.7;
    let W, H, cx, cy, M, R;
    let parts = [], bg = [], jets = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); R = Math.min(width, height * 0.9) * 0.48; }

    function spawnJet(p) {
      p.d = 0;
      p.v = 300 + Math.random() * 500;
      p.side = Math.random() < 0.5 ? -1 : 1;
      p.off = (Math.random() - 0.5) * 10;
      p.s = 1 + Math.random() * 2;
    }

    return {
      teaser: 'the galaxy is spinning too fast…',
      teaserAt: 0.4,
      teaserEnd: 2.8,
      flashAt: T_IGNITE,
      flashColor: '#ffd6f4',
      textAt: 8.6,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        parts = [];
        for (let i = 0; i < 1000; i++) {
          const d = Math.pow(Math.random(), 0.75);
          parts.push({ arm: i % 3, d, jit: ((Math.random() - 0.5) + (Math.random() - 0.5)) * (i % 5 === 0 ? 3 : 1), s: 0.7 + Math.random() * 1.5, hue: 320 - d * 135, light: 92 - d * 28 });
        }
        bg = makeStars(140);
        jets = [];
        for (let i = 0; i < 220; i++) { const p = {}; spawnJet(p); p.d = Math.random() * M; jets.push(p); }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = t >= T_PULL && t < T_IGNITE ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.45)';
        c.fillRect(0, 0, width, height);

        const wind = ease.inCubic(prog(t, T_WIND, T_POINT));
        const pull = ease.inCubic(prog(t, T_PULL, T_POINT));
        const id = t - T_IGNITE;
        let shake = wind * 7;
        if (id >= 0) shake = 16 * Math.max(0, 1 - id / 1.3);
        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        drawStars(c, bg, t, width, height, t < T_POINT ? 1 - pull * 0.8 : 0.25);

        if (t < T_POINT) {
          // ---- The galaxy: forms, then winds itself tighter and gets pulled in ----
          const grow = ease.outCubic(prog(t, T_FORM, T_FORM + 2));
          const spin = t * (0.35 + wind * 4) + wind * wind * 6;
          const tight = 5.4 + wind * 9;           // arms wind tighter and tighter
          const tilt = 0.58;
          for (const p of parts) {
            const shrink = 1 - pull * (0.4 + 0.6 * (1 - p.d)) - pull * 0.6;
            const r = p.d * grow * R * Math.max(0, shrink);
            const ang = p.arm * (Math.PI * 2 / 3) + p.d * tight - spin * (1.25 - p.d * 0.55) + p.jit * (0.24 + p.d * 0.42) * (1 - wind * 0.6);
            const red = wind > 0.4 ? (wind - 0.4) / 0.6 : 0;
            c.globalAlpha = (0.55 + (1 - p.d) * 0.45) * prog(t, T_FORM - 0.3, T_FORM + 0.6);
            c.fillStyle = `hsl(${p.hue * (1 - red) + 355 * red},100%,${p.light}%)`;
            const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r * tilt;
            if (pull > 0.1) {
              // Streaks toward the center
              c.strokeStyle = c.fillStyle;
              c.lineWidth = p.s * 0.8;
              c.beginPath();
              c.moveTo(x, y);
              c.lineTo(x + (cx - x) * 0.25 * pull, y + (cy - y) * 0.25 * pull);
              c.stroke();
            } else {
              c.fillRect(x, y, p.s, p.s);
            }
          }
          c.globalAlpha = 1;
          // Core: pink, turning red and flickering as it destabilizes
          const flick = 1 + Math.sin(t * (6 + wind * 40)) * 0.08 * wind + Math.random() * 0.1 * wind;
          glow(c, cx, cy, R * 0.42 * grow * flick * (1 - pull * 0.7), wind > 0.5 ? '255,70,90' : '255,170,240', 0.55);
          glow(c, cx, cy, R * 0.12 * flick, '255,255,255', 0.9);
        } else if (t < T_IGNITE) {
          // ---- Collapsed: a single dim point ----
          glow(c, cx, cy, 14, '255,120,160', 0.6);
        } else {
          // ---- Ignition: a blazing core with two jets ----
          const k = ease.outCubic(prog(id, 0, 1));
          // Gravity-wave rings
          for (let i = 0; i < 4; i++) {
            const s = ((id * 0.45 + i / 4) % 1);
            c.globalAlpha = (1 - s) * 0.4 * k;
            c.strokeStyle = '#ffb8e8';
            c.lineWidth = 2;
            c.beginPath();
            c.ellipse(cx, cy, s * M * 0.9, s * M * 0.9 * 0.45, 0, 0, Math.PI * 2);
            c.stroke();
          }
          // Thin bright accretion ring
          c.globalAlpha = 0.9 * k;
          c.strokeStyle = '#ffe0f4';
          c.lineWidth = 2.5;
          c.beginPath();
          c.ellipse(cx, cy, M * 0.17 * k, M * 0.05 * k, -0.25, 0, Math.PI * 2);
          c.stroke();
          // Jets: beams shooting straight up and down with particles racing along them
          const jl = height * 0.6 * k;
          const jetDim = 1 - prog(t, 8.2, 9.0) * 0.55; // keeps the title readable
          for (const side of [-1, 1]) {
            const g = c.createLinearGradient(cx, cy, cx + side * 0.27 * jl, cy + side * jl);
            g.addColorStop(0, 'rgba(255,230,250,0.9)');
            g.addColorStop(1, 'rgba(180,120,255,0)');
            c.globalAlpha = k * jetDim;
            c.fillStyle = g;
            c.beginPath();
            c.moveTo(cx - 4, cy);
            c.lineTo(cx + 4, cy);
            c.lineTo(cx + side * 0.27 * jl + 26, cy + side * jl);
            c.lineTo(cx + side * 0.27 * jl - 26, cy + side * jl);
            c.closePath();
            c.fill();
          }
          c.fillStyle = '#ffffff';
          for (const p of jets) {
            p.d += p.v * dt;
            if (p.d > jl) spawnJet(p);
            const f = p.d / height;
            c.globalAlpha = k * (1 - p.d / Math.max(1, jl));
            c.fillRect(cx + p.side * p.d * 0.27 + p.off * f * 3, cy + p.side * p.d, p.s, p.s * 3);
          }
          // The core itself
          const breathe = 1 + Math.sin(t * 5) * 0.08;
          glow(c, cx, cy, M * 0.3 * k * breathe, '255,90,190', 0.5);
          glow(c, cx, cy, M * 0.08 * breathe, '255,255,255', 1);
          // Blinding first moment
          const fb = 1 - prog(id, 0, 0.8);
          if (fb > 0) glow(c, cx, cy, M * (0.4 + (1 - fb) * 0.8), '255,240,250', fb);
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Mutation: Black Hole: White Hole (1 in 1,500,000, ~9 s)
  //   0.4  stars bend around a dark hole, an orange disk forms, like Black Hole
  //   2.8  the disk slows... stops... and starts spinning BACKWARDS
  //   3.6  a white crack of light splits the dark hole
  //   4.6  the hole turns blinding white (flash): a white hole
  //   4.6  light, stars and matter pour OUT of it in spirals, rings of light expand,
  //        new stars settle across a glowing sky
  // =====================================================================
  SCENES.blackhole_whitehole = () => {
    const T_HOLE = 0.6, T_STOP = 2.8, T_CRACK = 3.6, T_FLIP = 4.6;
    let W, H, cx, cy, M, rh;
    let stars = [], disk = [], outflow = [], born = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); rh = M * 0.15; }

    function spawnOut(p) {
      p.a = Math.random() * Math.PI * 2;
      p.r = rh * (0.9 + Math.random() * 0.3);
      p.v = 80 + Math.random() * 260;
      p.spin = 0.6 + Math.random() * 1.2;
      p.s = 1 + Math.random() * 2;
      p.col = Math.random() < 0.5 ? '#ffffff' : Math.random() < 0.5 ? '#bfe0ff' : '#ffe9c0';
    }

    return {
      teaser: 'something is coming out…',
      teaserAt: 0.4,
      teaserEnd: 2.8,
      flashAt: T_FLIP,
      flashColor: '#ffffff',
      textAt: 8.4,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        stars = [];
        for (let i = 0; i < 380; i++) stars.push({ a: Math.random() * Math.PI * 2, d: 30 + Math.random() * Math.hypot(width, height) * 0.6, s: 0.8 + Math.random() * 1.5, p: Math.random() * 6.28 });
        disk = [];
        for (let i = 0; i < 480; i++) disk.push({ a: Math.random() * Math.PI * 2, r: 1.4 + Math.pow(Math.random(), 0.7) * 2.4, s: 1.2 + Math.random() * 2, hot: Math.random() });
        outflow = [];
        for (let i = 0; i < 420; i++) { const p = {}; spawnOut(p); p.r += Math.random() * M; outflow.push(p); }
        born = [];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        const flipped = t >= T_FLIP;
        const fd = t - T_FLIP;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        if (flipped) {
          // Glowing sky that lights up from the white hole
          const g = c.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(width, height) * 0.7);
          const k = prog(fd, 0, 2);
          g.addColorStop(0, `rgba(255,255,255,${0.5 * k})`);
          g.addColorStop(0.35, `rgba(120,170,255,${0.25 * k})`);
          g.addColorStop(1, 'rgba(4,8,24,0.9)');
          c.fillStyle = '#04081a';
          c.fillRect(0, 0, width, height);
          c.fillStyle = g;
          c.fillRect(0, 0, width, height);
        } else {
          c.fillStyle = 'rgba(0,0,0,0.5)';
          c.fillRect(0, 0, width, height);
        }

        let shake = prog(t, T_CRACK, T_FLIP) * 8;
        if (flipped) shake = 14 * Math.max(0, 1 - fd / 1.2);
        c.save();
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        const hole = ease.outCubic(prog(t, T_HOLE, T_HOLE + 1.4));
        const r0 = rh * hole;

        if (!flipped) {
          // Stars bend around the hole
          c.fillStyle = '#e8ecff';
          for (const s of stars) {
            s.a += dt * 0.2 * (60 / (s.d + 40));
            const lens = r0 > 0 ? (r0 * r0 * 1.2) / Math.max(s.d, 1) : 0;
            c.globalAlpha = 0.6 + 0.3 * Math.sin(t * 2 + s.p);
            c.fillRect(cx + Math.cos(s.a) * (s.d + lens), cy + Math.sin(s.a) * (s.d + lens), s.s, s.s);
          }
          // Disk: normal spin, slows down, stops, spins backwards
          const dir = t < T_STOP ? 1 - prog(t, T_STOP - 1, T_STOP) : -ease.inCubic(prog(t, T_STOP, T_FLIP)) * 2.5;
          const vis = prog(t, 1.2, 2.4);
          const drawDisk = front => {
            for (const p of disk) {
              if (front === null) { p.a += dt * (2.2 / Math.sqrt(p.r)) * dir; continue; }
              if ((Math.sin(p.a) > 0) !== front) continue;
              c.globalAlpha = vis * 0.85;
              c.fillStyle = p.hot > 0.7 ? '#fff4d6' : p.hot > 0.3 ? '#ffb45a' : '#ff6a2a';
              c.fillRect(cx + Math.cos(p.a) * p.r * rh, cy + Math.sin(p.a) * p.r * rh * 0.28, p.s, p.s);
            }
          };
          drawDisk(null);
          drawDisk(false);
          glow(c, cx, cy, rh * 4, '255,150,70', 0.3 * vis);
          // The dark hole
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 1;
          c.fillStyle = '#000';
          c.beginPath();
          c.arc(cx, cy, r0, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';
          c.globalAlpha = 0.9 * hole;
          c.strokeStyle = '#ffe2b0';
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(cx, cy, r0 * 1.04, 0, Math.PI * 2);
          c.stroke();
          drawDisk(true);
          // A crack of white light splits the darkness, wider and wider
          const ck = prog(t, T_CRACK, T_FLIP);
          if (ck > 0) {
            c.globalAlpha = 1;
            c.strokeStyle = '#ffffff';
            c.lineWidth = 1 + ck * 6;
            c.beginPath();
            c.moveTo(cx - r0 * 0.9 * ck, cy - r0 * 0.15);
            c.lineTo(cx - r0 * 0.2, cy + r0 * 0.1);
            c.lineTo(cx + r0 * 0.25, cy - r0 * 0.12);
            c.lineTo(cx + r0 * 0.9 * ck, cy + r0 * 0.1);
            c.stroke();
            glow(c, cx, cy, r0 * (0.5 + ck * 1.5), '255,255,255', ck);
          }
        } else {
          // ---- White hole: everything pours out ----
          const k = ease.outCubic(prog(fd, 0, 1.2));
          // Matter spiraling outward
          for (const p of outflow) {
            p.r += p.v * dt * (0.6 + p.r / M);
            p.a -= dt * p.spin * (rh * 2 / Math.max(p.r, rh));
            if (p.r > Math.hypot(width, height) * 0.7) {
              // Some of it settles as new stars
              if (born.length < 260 && Math.random() < 0.3) born.push({ x: cx + Math.cos(p.a) * p.r * 0.6, y: cy + Math.sin(p.a) * p.r * 0.6 * 0.8, s: p.s, ph: Math.random() * 6.28 });
              spawnOut(p);
            }
            // Drawn as a short streak pointing away from the hole
            const len = 4 + p.v * 0.06 * (0.6 + p.r / M);
            c.globalAlpha = k * 0.85;
            c.strokeStyle = p.col;
            c.lineWidth = p.s;
            c.beginPath();
            c.moveTo(cx + Math.cos(p.a) * (p.r - len), cy + Math.sin(p.a) * (p.r - len) * 0.8);
            c.lineTo(cx + Math.cos(p.a) * p.r, cy + Math.sin(p.a) * p.r * 0.8);
            c.stroke();
          }
          // Eruption: big bright fragments blasted out right after the flip
          if (fd < 2.5) {
            for (let i = 0; i < 140; i++) {
              const a = i * 2.399, sp = 250 + (i * 37 % 100) * 6;
              const d = rh + sp * (1 - Math.exp(-fd * 1.4)) / 1.4;
              const sz = 2 + (i % 4);
              c.globalAlpha = Math.max(0, 1 - fd / 2.5);
              c.fillStyle = i % 3 ? '#ffffff' : '#bfe0ff';
              c.fillRect(cx + Math.cos(a) * d - sz / 2, cy + Math.sin(a) * d * 0.8 - sz / 2, sz, sz);
            }
          }
          // Newborn stars twinkling across the sky
          c.fillStyle = '#ffffff';
          for (const b of born) {
            c.globalAlpha = 0.5 + 0.4 * Math.sin(t * 3 + b.ph);
            c.fillRect(b.x, b.y, b.s, b.s);
          }
          // Reverse disk: white-blue, spinning the other way
          for (const p of disk) {
            p.a -= dt * (2.2 / Math.sqrt(p.r)) * 1.6;
            c.globalAlpha = 0.85 * k;
            c.fillStyle = p.hot > 0.6 ? '#ffffff' : '#9fd0ff';
            c.fillRect(cx + Math.cos(p.a) * p.r * rh, cy + Math.sin(p.a) * p.r * rh * 0.28, p.s, p.s);
          }
          // Rings of light expanding out
          for (let i = 0; i < 4; i++) {
            const s = ((fd * 0.5 + i / 4) % 1);
            c.globalAlpha = (1 - s) * 0.5 * k;
            c.strokeStyle = '#ffffff';
            c.lineWidth = 2 + (1 - s) * 3;
            c.beginPath();
            c.arc(cx, cy, rh + s * M * 0.9, 0, Math.PI * 2);
            c.stroke();
          }
          // Light rays
          for (let i = 0; i < 12; i++) {
            const a = i / 12 * Math.PI * 2 + t * 0.15;
            c.globalAlpha = 0.12 * k;
            c.fillStyle = '#ffffff';
            c.beginPath();
            c.moveTo(cx, cy);
            c.lineTo(cx + Math.cos(a - 0.04) * M * 1.4, cy + Math.sin(a - 0.04) * M * 1.4);
            c.lineTo(cx + Math.cos(a + 0.04) * M * 1.4, cy + Math.sin(a + 0.04) * M * 1.4);
            c.closePath();
            c.fill();
          }
          // The white hole itself
          const breathe = 1 + Math.sin(t * 3) * 0.05;
          glow(c, cx, cy, rh * 3.5 * breathe, '170,210,255', 0.6);
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 1;
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.arc(cx, cy, rh * breathe, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';
          glow(c, cx, cy, rh * 1.6 * breathe, '255,255,255', 0.9);
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Singularity (1 in 1,200,000, ~11 s) - space itself bends
  //   0.3  a glowing 3D grid of spacetime fades in, seen from above at an angle
  //   1.2  five heavy masses roll across it, each denting the grid
  //   3.8  they spiral together and merge - the grid sinks into a deep gravity well
  //   4.4  stars race around the funnel, background stars bend around it, the camera turns
  //   6.6  time slows down: everything crawls, the color drains away
  //   7.4  the whole grid is sucked into ONE point - total darkness
  //   7.9  release: gravitational waves ripple across the grid,
  //        a blazing ring of bent light circles a perfectly black point
  // =====================================================================
  SCENES.thesingularity = () => {
    const T_GRID = 0.3, T_MASS = 1.2, T_MERGE = 3.8, T_DEEP = 4.4, T_SLOW = 6.6, T_POINT = 7.4, T_WAVE = 7.9;
    const N = 22, SAMPLES = 34, SIZE = 1.6;
    let W, H, cx, cy, M, F;
    let masses = [], orbiters = [], stars = [];
    let simT = 0; // scene time that can slow down

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.46; M = Math.min(width, height); F = M * 1.15; }

    // Height of the grid at (x, z): a gravity well plus dents from the masses, plus waves later
    function heightAt(x, z, st) {
      const r = Math.hypot(x, z);
      const well = 0.15 * prog(st, T_MERGE - 0.6, T_MERGE + 0.6) + 1.4 * ease.inOut(prog(st, T_MERGE, T_POINT));
      let y = -well / (1 + Math.pow(r / 0.22, 2));
      if (st < T_MERGE + 0.4) {
        for (const m of masses) {
          const [mx, mz] = massPos(m, st);
          const d = Math.hypot(x - mx, z - mz);
          y -= m.w * prog(st, T_MASS, T_MASS + 0.6) / (1 + Math.pow(d / 0.12, 2));
        }
      }
      if (st >= T_WAVE) {
        const wt = st - T_WAVE;
        const front = wt * 0.9;
        y += 0.12 * Math.sin((r - front) * 18) * Math.exp(-Math.pow((r - front) * 3, 2)) * Math.exp(-wt * 0.25);
        y -= 0.35 * Math.exp(-wt * 0.6) / (1 + Math.pow(r / 0.08, 2));
      }
      return y;
    }

    function massPos(m, st) {
      const k = ease.inCubic(prog(st, T_MASS, T_MERGE));
      const a = m.a + k * Math.PI * 2.2;
      const d = m.d * (1 - k);
      return [Math.cos(a) * d, Math.sin(a) * d];
    }

    // 3D -> screen. Camera yaw turns slowly; pitch looks down at the grid.
    function project(x, y, z, yaw, pitch, zoom) {
      const x1 = x * Math.cos(yaw) - z * Math.sin(yaw);
      const z1 = x * Math.sin(yaw) + z * Math.cos(yaw);
      const y2 = y * Math.cos(pitch) - z1 * Math.sin(pitch);
      const z2 = y * Math.sin(pitch) + z1 * Math.cos(pitch);
      const d = z2 + 2.6;
      if (d < 0.2) return null;
      const f = F * zoom / d;
      return [cx + x1 * f, cy - y2 * f];
    }

    return {
      teaser: 'space is bending…',
      teaserAt: 0.4,
      teaserEnd: 2.8,
      flashAt: T_WAVE,
      flashColor: '#dfe8ff',
      textAt: 10.4,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        masses = [];
        for (let i = 0; i < 5; i++) masses.push({ a: i / 5 * Math.PI * 2 + 0.4, d: 0.75 + (i % 2) * 0.15, w: 0.28 + Math.random() * 0.1 });
        orbiters = [];
        for (let i = 0; i < 140; i++) orbiters.push({ a: Math.random() * Math.PI * 2, r: 0.12 + Math.random() * 0.6, s: 1 + Math.random() * 1.6 });
        stars = [];
        for (let i = 0; i < 220; i++) stars.push({ a: Math.random() * Math.PI * 2, d: 20 + Math.random() * Math.hypot(width, height) * 0.6, s: 0.6 + Math.random() * 1.2, p: Math.random() * 6.28 });
        simT = 0;
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        // Time slows down before the point, then runs normally again
        const slow = t >= T_SLOW && t < T_POINT ? 1 - prog(t, T_SLOW, T_POINT - 0.2) * 0.85 : 1;
        simT += dt * slow;
        if (t >= T_POINT && simT < T_POINT) simT = T_POINT;
        if (t >= T_WAVE && simT < T_WAVE) simT = T_WAVE;
        const st = simT;

        const pointing = t >= T_POINT && t < T_WAVE;
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#000';
        c.fillRect(0, 0, width, height);
        c.save();
        let shake = 0;
        if (t > T_DEEP && t < T_SLOW) shake = prog(t, T_DEEP, T_SLOW) * 5;
        const wd = t - T_WAVE;
        if (wd >= 0) shake = 16 * Math.max(0, 1 - wd / 1.4);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        const gray = t >= T_SLOW && t < T_WAVE ? prog(t, T_SLOW, T_POINT) : 0;     // color drains away
        const yaw = st * 0.12 + ease.inOut(prog(st, T_DEEP, T_POINT)) * 1.2;
        const pitch = -0.62;
        // Camera is pulled toward the center as it collapses
        const zoom = 1 + ease.inCubic(prog(t, T_SLOW, T_POINT)) * 0.6;
        const restore = t >= T_WAVE ? ease.outCubic(prog(t - T_WAVE, 0, 1.0)) : 0;
        const collapse = ease.inCubic(prog(t, T_POINT - 0.35, T_POINT)) * (1 - restore);

        // ---- Background stars, bent around the well ----
        const lens = (prog(st, T_MERGE, T_POINT) + (wd >= 0 ? 1 : 0)) * M * 0.03;
        c.fillStyle = '#dfe6ff';
        for (const s of stars) {
          const d = s.d * (1 - collapse) + (lens * lens) / Math.max(s.d, 1) * 40;
          c.globalAlpha = (0.35 + 0.3 * Math.sin(t * 2 + s.p)) * prog(t, 0, 1) * (pointing ? 0.15 : 1);
          c.fillRect(cx + Math.cos(s.a) * d, cy * 0.55 + Math.sin(s.a) * d * 0.6, s.s, s.s);
        }

        if (!pointing) {
          // ---- The spacetime grid ----
          const gv = prog(t, T_GRID, T_GRID + 1);
          const squeeze = 1 - collapse;        // grid shrinks into the point
          const hue = wd >= 0 ? 200 + Math.sin(t) * 20 : 190 + prog(st, T_MERGE, T_POINT) * 80;
          for (let dir = 0; dir < 2; dir++) {
            for (let i = 0; i <= N; i++) {
              const u = -SIZE + (i / N) * SIZE * 2;
              c.beginPath();
              let started = false;
              for (let k = 0; k <= SAMPLES; k++) {
                const v = -SIZE + (k / SAMPLES) * SIZE * 2;
                const x = (dir ? u : v) * squeeze, z = (dir ? v : u) * squeeze;
                const y = heightAt(x / squeeze || 0, z / squeeze || 0, st) * squeeze;
                const p = project(x, y, z, yaw, pitch, zoom);
                if (!p) { started = false; continue; }
                if (started) c.lineTo(p[0], p[1]); else { c.moveTo(p[0], p[1]); started = true; }
              }
              const edge = 1 - Math.abs(u) / SIZE;     // fade toward the edges
              c.globalAlpha = gv * (0.22 + edge * 0.78);
              c.strokeStyle = `hsl(${hue}, ${Math.round(90 * (1 - gray))}%, 65%)`;
              c.lineWidth = 1.3;
              c.stroke();
            }
          }

          // ---- Masses rolling in ----
          if (st >= T_MASS && st < T_MERGE + 0.4) {
            for (const m of masses) {
              const [mx, mz] = massPos(m, st);
              const p = project(mx, heightAt(mx, mz, st), mz, yaw, pitch, zoom);
              if (!p) continue;
              const v = prog(st, T_MASS, T_MASS + 0.5) * (1 - prog(st, T_MERGE, T_MERGE + 0.4));
              glow(c, p[0], p[1], 40, '255,210,140', 0.9 * v);
              glow(c, p[0], p[1], 11, '255,255,255', v);
            }
          }

          // ---- Stars racing around the funnel ----
          const ov = prog(st, T_MERGE, T_DEEP) * squeeze;
          if (ov > 0) {
            for (const o of orbiters) {
              o.a += dt * slow * (0.6 / (o.r * o.r + 0.02)) * 0.15;
              o.r = Math.max(0.05, o.r - dt * slow * 0.02 * prog(st, T_DEEP, T_POINT));
              const x = Math.cos(o.a) * o.r, z = Math.sin(o.a) * o.r;
              const p = project(x * squeeze, heightAt(x, z, st) * squeeze, z * squeeze, yaw, pitch, zoom);
              if (!p) continue;
              c.globalAlpha = ov * 0.9;
              c.fillStyle = gray > 0.5 ? '#d8d8d8' : (o.r < 0.25 ? '#ffe2b0' : '#bfe0ff');
              c.fillRect(p[0], p[1], o.s, o.s);
            }
          }

          // ---- The heart of the well ----
          const core = project(0, heightAt(0, 0, st) * squeeze, 0, yaw, pitch, zoom);
          if (core && st >= T_MERGE && t < T_WAVE) {
            const k = prog(st, T_MERGE, T_POINT);
            glow(c, core[0], core[1], 30 + k * 60, gray > 0.5 ? '220,220,220' : '200,170,255', 0.5 + k * 0.4);
            c.globalCompositeOperation = 'source-over';
            c.globalAlpha = 1;
            c.fillStyle = '#000';
            c.beginPath();
            c.arc(core[0], core[1], 6 + k * 14, 0, Math.PI * 2);
            c.fill();
            c.globalCompositeOperation = 'lighter';
          }
          if (collapse > 0 && t < T_WAVE) glow(c, cx, cy, 10 + (1 - collapse) * 50, '255,255,255', collapse);
        }

        // ---- After the release: a ring of bent light around a black point ----
        if (wd >= 0) {
          const k = ease.outCubic(prog(wd, 0, 1.2));
          const rr = M * 0.13 * k;
          const p = project(0, heightAt(0, 0, st), 0, yaw, pitch, 1) || [cx, cy];
          glow(c, p[0], p[1], rr * 3.2, '120,160,255', 0.35 * k);
          // Einstein ring: blue on one side, warm on the other, slowly turning
          for (const [lw, al] of [[12, 0.2], [5, 0.5], [2, 1]]) {
            c.lineWidth = lw;
            for (let i = 0; i < 48; i++) {
              const a0 = i / 48 * Math.PI * 2 + t * 0.6, a1 = a0 + Math.PI * 2 / 48 + 0.01;
              const mix = 0.5 + 0.5 * Math.sin(a0);
              c.globalAlpha = al * k;
              c.strokeStyle = `rgb(${Math.round(150 + mix * 105)},${Math.round(190 + mix * 30)},${Math.round(255 - mix * 120)})`;
              c.beginPath();
              c.arc(p[0], p[1], rr, a0, a1);
              c.stroke();
            }
          }
          // Gravitational wave rings racing outward
          for (let i = 0; i < 3; i++) {
            const s = ((wd * 0.55 + i / 3) % 1);
            c.globalAlpha = (1 - s) * 0.45 * k;
            c.strokeStyle = '#cfe0ff';
            c.lineWidth = 1.5;
            c.beginPath();
            c.ellipse(p[0], p[1], rr + s * M * 0.9, (rr + s * M * 0.9) * 0.55, 0, 0, Math.PI * 2);
            c.stroke();
          }
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = 1;
          c.fillStyle = '#000';
          c.beginPath();
          c.arc(p[0], p[1], rr * 0.82, 0, Math.PI * 2);
          c.fill();
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Jackpot (1 in 7,777, ~5.5 s) - a slot machine hits 7-7-7
  //   0.2  a slot machine with chasing marquee lights appears
  //   0.7  three reels spin
  //   2.0  reel 1 stops on 7, reel 2 stops on 7...
  //   2.6  ...reel 3 slows down painfully... 7!
  //   3.6  JACKPOT: gold flash, spinning light beams, a fountain of coins
  // =====================================================================
  SCENES.jackpot = () => {
    const SYMBOLS = ['7', 'BAR', '★', '♦', '$', '♣'];
    const STOPS = [2.0, 2.6, 3.6];   // when each reel lands on 7
    const T_WIN = 3.6;
    let W, H, cx, cy, M, coins = [], reels = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.38; M = Math.min(width, height); }

    function roundRect(c, x, y, w, h, r) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }

    function symbolStyle(sym) {
      if (sym === '7') return ['#ff3b3b', 'bold'];
      if (sym === 'BAR') return ['#ffd36b', 'bold'];
      if (sym === '★') return ['#ffe66b', 'normal'];
      if (sym === '♦') return ['#4fc8ff', 'normal'];
      if (sym === '$') return ['#6ee7a8', 'bold'];
      return ['#b48cff', 'normal'];
    }

    return {
      flashAt: T_WIN,
      flashColor: '#fff1b8',
      textAt: 5.0,
      autoCloseAt: 18,

      init(width, height) {
        layout(width, height);
        // Each reel keeps a position (in symbols) that scrolls; it ends exactly on a 7
        reels = [0, 1, 2].map(i => ({ pos: Math.random() * SYMBOLS.length, speed: 22 + i * 2 }));
        coins = [];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#07040c';
        c.fillRect(0, 0, width, height);
        const win = t >= T_WIN;
        const wd = t - T_WIN;
        c.save();
        if (wd >= 0 && wd < 0.6) c.translate((Math.random() - 0.5) * 18 * (1 - wd / 0.6), (Math.random() - 0.5) * 18 * (1 - wd / 0.6));

        // ---- Spinning light beams behind the machine after the win ----
        if (win) {
          c.globalCompositeOperation = 'lighter';
          const k = Math.min(1, wd / 0.5);
          for (let i = 0; i < 14; i++) {
            const a = i / 14 * Math.PI * 2 + t * 0.6;
            c.globalAlpha = 0.12 * k;
            c.fillStyle = i % 2 ? '#ffd36b' : '#fff4c2';
            c.beginPath();
            c.moveTo(cx, cy);
            c.lineTo(cx + Math.cos(a - 0.08) * H, cy + Math.sin(a - 0.08) * H);
            c.lineTo(cx + Math.cos(a + 0.08) * H, cy + Math.sin(a + 0.08) * H);
            c.closePath();
            c.fill();
          }
          glow(c, cx, cy, M * 0.9, '255,200,80', 0.35 * k);
          c.globalCompositeOperation = 'source-over';
        }

        // ---- The machine ----
        const appear = ease.outCubic(prog(t, 0.1, 0.6));
        const mw = Math.min(width * 0.86, 340), mh = mw * 0.62;
        const mx = cx - mw / 2, my = cy - mh / 2 + (1 - appear) * 40;
        c.globalAlpha = appear;
        roundRect(c, mx - 14, my - 14, mw + 28, mh + 28, 22);
        const body = c.createLinearGradient(0, my - 14, 0, my + mh + 14);
        body.addColorStop(0, '#5a1430');
        body.addColorStop(1, '#2a0716');
        c.fillStyle = body;
        c.fill();
        c.lineWidth = 3;
        c.strokeStyle = '#ffd36b';
        c.stroke();

        // Chasing marquee bulbs around the frame (go wild after the win)
        const bulbs = 30;
        for (let i = 0; i < bulbs; i++) {
          const f = i / bulbs;
          let x, y;
          const per = 2 * (mw + 28) + 2 * (mh + 28);
          let d = f * per;
          if (d < mw + 28) { x = mx - 14 + d; y = my - 14; }
          else if ((d -= mw + 28) < mh + 28) { x = mx + mw + 14; y = my - 14 + d; }
          else if ((d -= mh + 28) < mw + 28) { x = mx + mw + 14 - d; y = my + mh + 14; }
          else { d -= mw + 28; x = mx - 14; y = my + mh + 14 - d; }
          const on = win ? Math.sin(t * 30 + i) > 0 : (Math.floor(t * 10) + i) % 3 === 0;
          c.globalAlpha = appear;
          c.fillStyle = on ? '#fff4c2' : '#7a5a20';
          c.beginPath();
          c.arc(x, y, 4, 0, Math.PI * 2);
          c.fill();
          if (on) {
            c.globalCompositeOperation = 'lighter';
            glow(c, x, y, 12, '255,220,120', 0.6 * appear);
            c.globalCompositeOperation = 'source-over';
          }
        }

        // ---- Reels ----
        const rw = (mw - 40) / 3, rh = mh - 30, top = my + 15;
        const cell = rh / 1.6;   // symbol height (a bit more than one symbol visible)
        reels.forEach((r, i) => {
          const rx = mx + 10 + i * (rw + 10);
          const stopAt = STOPS[i];
          // Speed: fast while spinning, the last reel slows down slowly for suspense
          const slowStart = i === 2 ? stopAt - 1.0 : stopAt - 0.35;
          if (t < 0.7) {
            r.speed = 0;
          } else if (t < slowStart) {
            r.speed = 22 + i * 2;
            r.pos += r.speed * dt;
          } else if (t < stopAt) {
            // Glide smoothly into the next 7 (symbol index 0)
            if (r.target === undefined) {
              r.from = r.pos;
              const travel = (22 + i * 2) * (stopAt - slowStart) * 0.33;
              r.target = Math.ceil((r.pos + travel) / SYMBOLS.length) * SYMBOLS.length;
            }
            const k = ease.outCubic(prog(t, slowStart, stopAt));
            const prev = r.pos;
            r.pos = r.from + (r.target - r.from) * k;
            r.speed = (r.pos - prev) / Math.max(dt, 0.001);
          } else {
            r.speed = 0;
            if (r.target !== undefined) r.pos = r.target;
            if (!r.landed) r.landed = t;
          }

          c.save();
          roundRect(c, rx, top, rw, rh, 10);
          c.fillStyle = '#fbf6ea';
          c.fill();
          c.clip();
          // Landing bounce
          const bounce = r.landed ? Math.sin(Math.min(1, (t - r.landed) / 0.3) * Math.PI) * cell * 0.12 : 0;
          const base = Math.floor(r.pos);
          const frac = r.pos - base;
          for (let k = -2; k <= 2; k++) {
            const idx = ((base + k) % SYMBOLS.length + SYMBOLS.length) % SYMBOLS.length;
            const sym = SYMBOLS[idx];
            const y = top + rh / 2 + (k - frac) * cell + bounce;
            const [col, weight] = symbolStyle(sym);
            c.fillStyle = col;
            c.font = `${weight} ${sym === 'BAR' ? cell * 0.38 : cell * 0.62}px system-ui, sans-serif`;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            // Motion blur look while spinning fast
            c.globalAlpha = r.speed > 8 ? 0.55 : 1;
            c.fillText(sym, rx + rw / 2, y);
            if (r.speed > 8) c.fillText(sym, rx + rw / 2, y - cell * 0.15);
          }
          // Shading top/bottom of the drum
          const sh = c.createLinearGradient(0, top, 0, top + rh);
          sh.addColorStop(0, 'rgba(0,0,0,0.45)');
          sh.addColorStop(0.3, 'rgba(0,0,0,0)');
          sh.addColorStop(0.7, 'rgba(0,0,0,0)');
          sh.addColorStop(1, 'rgba(0,0,0,0.45)');
          c.globalAlpha = 1;
          c.fillStyle = sh;
          c.fillRect(rx, top, rw, rh);
          c.restore();
          // Winning reels glow
          if (r.landed) {
            c.globalCompositeOperation = 'lighter';
            glow(c, rx + rw / 2, top + rh / 2, rw * 0.7, '255,80,80', (win ? 0.55 + 0.25 * Math.sin(t * 12) : 0.35));
            c.globalCompositeOperation = 'source-over';
          }
        });
        c.textAlign = 'start';
        c.textBaseline = 'alphabetic';
        // Pay line
        c.globalAlpha = 0.8 * appear;
        c.fillStyle = '#ffd36b';
        c.fillRect(mx - 4, my + mh / 2 - 1, mw + 8, 2);

        // ---- Coin fountain ----
        if (win) {
          if (wd < 1.6) {
            for (let i = 0; i < 9; i++) {
              const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
              const v = 380 + Math.random() * 520;
              coins.push({ x: cx + (Math.random() - 0.5) * mw * 0.6, y: my + mh, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 6 + Math.random() * 6, spin: Math.random() * 6.28, vs: 6 + Math.random() * 10 });
            }
          }
          for (let i = coins.length - 1; i >= 0; i--) {
            const co = coins[i];
            co.vy += 900 * dt;
            co.x += co.vx * dt;
            co.y += co.vy * dt;
            co.spin += co.vs * dt;
            if (co.y > height + 30) { coins.splice(i, 1); continue; }
            const flip = Math.abs(Math.cos(co.spin));   // coins flip as they fly
            c.globalAlpha = 1;
            c.fillStyle = flip > 0.5 ? '#ffd36b' : '#c9962c';
            c.beginPath();
            c.ellipse(co.x, co.y, co.r * Math.max(0.15, flip), co.r, 0, 0, Math.PI * 2);
            c.fill();
            if (flip > 0.6) {
              c.fillStyle = '#fff1b8';
              c.beginPath();
              c.ellipse(co.x - co.r * 0.25 * flip, co.y - co.r * 0.3, co.r * 0.25 * flip, co.r * 0.25, 0, 0, Math.PI * 2);
              c.fill();
            }
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Velocity (1 in 7,120,780, ~10.5 s) - pure speed
  //   0.3  a speedometer appears, the needle starts climbing
  //   2.2  MACH 1: sonic boom - a white vapor cone and a shock ring
  //   2.2  speed lines stream past, faster and faster, km/s...
  //   4.0  the needle snaps past the end, the gauge cracks and shatters
  //   4.2  light speed: stars stretch into streaks, blue ahead, red behind - 0.9c, 0.99c...
  //   6.6  c reached: white-out
  //   6.9  beyond light: the streaks flow BACKWARDS, a clock spins backwards
  //   8.7  one blazing streak of light carves a giant V across the screen
  // =====================================================================
  SCENES.velocity = () => {
    const T_BOOM = 2.2, T_BREAK = 4.0, T_LIGHT = 4.2, T_C = 6.6, T_BACK = 6.9, T_V = 8.7;
    let W, H, cx, cy, M, diag;
    let lines = [], stars = [], shards = [], sparks = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); diag = Math.hypot(width, height); }

    // Speed readout for the gauge, plus needle position 0..1 (can go past 1)
    function reading(t) {
      if (t < 1.0) return ['0 km/h', 0];
      if (t < T_BOOM) { const k = ease.inQuad(prog(t, 1.0, T_BOOM)); return [`${Math.round(k * 1235).toLocaleString('en-US')} km/h`, k * 0.3]; }
      if (t < 3.2) { const k = prog(t, T_BOOM, 3.2); return [`MACH ${(1 + k * k * 29).toFixed(1)}`, 0.3 + k * 0.35]; }
      const k = prog(t, 3.2, T_BREAK);
      return [`${Math.round(10 + k * k * 290)} km/s`, 0.65 + k * 0.6];
    }

    function lightReading(t) {
      const k = prog(t, T_LIGHT, T_C);
      const nines = Math.floor(k * 6);
      if (k < 0.15) return `${(0.5 + k * 2.6).toFixed(2)}c`;
      return `0.${'9'.repeat(Math.max(1, nines))}c`;
    }

    function spawnLine(l) {
      l.a = Math.random() * Math.PI * 2;
      l.r = M * (0.15 + Math.random() * 0.2);
      l.v = 0.8 + Math.random() * 1.2;
    }

    function spawnStar(s, inward) {
      s.a = Math.random() * Math.PI * 2;
      s.r = inward ? diag * (0.6 + Math.random() * 0.2) : 2 + Math.random() * 40;
      s.v = 0.6 + Math.random() * 1.4;
    }

    return {
      flashAt: T_C,
      flashColor: '#ffffff',
      textAt: 10.0,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        lines = [];
        for (let i = 0; i < 160; i++) { const l = {}; spawnLine(l); l.r += Math.random() * diag * 0.5; lines.push(l); }
        stars = [];
        for (let i = 0; i < 400; i++) { const s = {}; spawnStar(s, false); s.r += Math.random() * diag * 0.5; stars.push(s); }
        shards = []; sparks = [];
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = t >= T_LIGHT ? 'rgba(0,0,6,0.45)' : '#04050a';
        c.fillRect(0, 0, width, height);
        c.save();

        // Shake: buzzing with speed, hits on the boom, the break and light speed
        let shake = prog(t, 1.5, T_BREAK) * 4;
        [[T_BOOM, 14], [T_BREAK, 12], [T_C, 10], [T_V, 8]].forEach(([k, a]) => { const d = t - k; if (d >= 0 && d < 0.5) shake = Math.max(shake, a * (1 - d / 0.5)); });
        if (t > T_LIGHT && t < T_C) shake = Math.max(shake, 3 + prog(t, T_LIGHT, T_C) * 5);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        c.globalCompositeOperation = 'lighter';

        // ---- Speed lines (from the sonic boom until light speed) ----
        const sl = prog(t, T_BOOM - 0.2, T_BREAK) * (1 - prog(t, T_LIGHT, T_LIGHT + 0.6));
        if (sl > 0) {
          const speed = 400 + prog(t, T_BOOM, T_BREAK) * 2200;
          c.strokeStyle = '#ffffff';
          c.lineWidth = 1.5;
          for (const l of lines) {
            l.r += speed * l.v * dt;
            if (l.r > diag * 0.7) spawnLine(l);
            const len = 30 + prog(t, T_BOOM, T_BREAK) * 160 * l.v;
            c.globalAlpha = sl * Math.min(1, (l.r - M * 0.15) / 80) * 0.7;
            c.beginPath();
            c.moveTo(cx + Math.cos(l.a) * l.r, cy + Math.sin(l.a) * l.r);
            c.lineTo(cx + Math.cos(l.a) * (l.r + len), cy + Math.sin(l.a) * (l.r + len));
            c.stroke();
          }
        }

        // ---- Sonic boom: vapor cone + shock ring ----
        const bd = t - T_BOOM;
        if (bd >= 0 && bd < 1.2) {
          const k = bd / 1.2;
          glow(c, cx, cy, M * (0.3 + k * 0.6), '230,240,255', 0.8 * (1 - k));
          c.globalAlpha = (1 - k) * 0.9;
          c.strokeStyle = '#ffffff';
          c.lineWidth = 6 * (1 - k) + 1;
          c.beginPath();
          c.ellipse(cx, cy, M * 0.25 + k * diag * 0.7, (M * 0.25 + k * diag * 0.7) * 0.75, 0, 0, Math.PI * 2);
          c.stroke();
        }

        // ---- The speedometer ----
        if (t < T_BREAK + 0.05) {
          const vis = prog(t, 0.2, 0.7);
          const R = M * 0.3;
          const a0 = Math.PI * 0.75, sweep = Math.PI * 1.5;
          const [txt, needle] = reading(t);
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = vis;
          c.fillStyle = 'rgba(12,14,24,0.92)';
          c.beginPath();
          c.arc(cx, cy, R * 1.12, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'lighter';
          // Colored scale: green -> yellow -> red
          for (let i = 0; i < 60; i++) {
            const f = i / 60, a = a0 + f * sweep;
            c.strokeStyle = f < 0.5 ? '#6ee7a8' : f < 0.8 ? '#ffd36b' : '#ff4d6d';
            c.lineWidth = i % 5 === 0 ? 3 : 1.5;
            c.globalAlpha = vis * (f <= needle ? 1 : 0.35);
            const inner = R * (i % 5 === 0 ? 0.82 : 0.88);
            c.beginPath();
            c.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
            c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
            c.stroke();
          }
          // Needle (shakes near the top)
          const na = a0 + Math.min(needle, 1.08) * sweep + (needle > 0.8 ? (Math.random() - 0.5) * 0.06 : 0);
          c.globalAlpha = vis;
          c.strokeStyle = '#ff3b3b';
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(cx, cy);
          c.lineTo(cx + Math.cos(na) * R * 0.9, cy + Math.sin(na) * R * 0.9);
          c.stroke();
          glow(c, cx + Math.cos(na) * R * 0.9, cy + Math.sin(na) * R * 0.9, 14, '255,80,80', vis);
          c.fillStyle = '#ffffff';
          c.beginPath();
          c.arc(cx, cy, 6, 0, Math.PI * 2);
          c.fill();
          // Readout
          c.globalCompositeOperation = 'source-over';
          c.font = 'bold 22px monospace';
          c.textAlign = 'center';
          c.fillStyle = needle > 0.8 ? '#ff6b6b' : '#e8ecf5';
          c.fillText(txt, cx, cy + R * 0.55);
          c.textAlign = 'start';
          c.globalCompositeOperation = 'lighter';
        }

        // ---- Gauge shatters ----
        if (t >= T_BREAK && !shards.length) {
          for (let i = 0; i < 60; i++) {
            const a = Math.random() * Math.PI * 2, v = 200 + Math.random() * 600;
            shards.push({ x: cx + Math.cos(a) * M * 0.2 * Math.random(), y: cy + Math.sin(a) * M * 0.2 * Math.random(), vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 3 + Math.random() * 9, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12 });
          }
        }
        if (shards.length && t < T_BREAK + 1.5) {
          c.strokeStyle = '#cfe0ff';
          c.lineWidth = 1.5;
          for (const s of shards) {
            s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt;
            c.globalAlpha = Math.max(0, 1 - (t - T_BREAK) / 1.5);
            c.beginPath();
            c.moveTo(s.x + Math.cos(s.rot) * s.s, s.y + Math.sin(s.rot) * s.s);
            c.lineTo(s.x + Math.cos(s.rot + 2.3) * s.s, s.y + Math.sin(s.rot + 2.3) * s.s);
            c.lineTo(s.x + Math.cos(s.rot + 4.2) * s.s * 0.6, s.y + Math.sin(s.rot + 4.2) * s.s * 0.6);
            c.closePath();
            c.stroke();
          }
        }

        // ---- Light speed: stretched stars, blue ahead and red behind; then backwards ----
        if (t >= T_LIGHT && t < T_V + 1.2) {
          const back = t >= T_BACK;
          const k = back ? 1 : prog(t, T_LIGHT, T_C);
          const fade = 1 - prog(t, T_V - 0.3, T_V + 1.2) * 0.8;
          c.lineWidth = 1.6;
          for (const s of stars) {
            const v = (300 + k * 2600) * s.v * (s.r / (diag * 0.2) + 0.3);
            if (back) {
              s.r -= v * dt * 0.7;
              if (s.r < 3) spawnStar(s, true);
            } else {
              s.r += v * dt;
              if (s.r > diag * 0.75) spawnStar(s, false);
            }
            const len = s.r * (0.05 + k * 0.6);
            const r0 = back ? s.r : Math.max(0, s.r - len), r1 = back ? s.r + len * 0.6 : s.r;
            // Doppler: inner (ahead) blue, outer (behind) red; backwards flips it
            const edge = Math.min(1, s.r / (diag * 0.45));
            const col = back ? (edge < 0.5 ? '#ff9a6b' : '#c9a0ff') : (edge < 0.35 ? '#9fd0ff' : edge < 0.7 ? '#ffffff' : '#ff8a8a');
            c.globalAlpha = fade * Math.min(1, s.r / 40) * 0.85;
            c.strokeStyle = col;
            c.beginPath();
            c.moveTo(cx + Math.cos(s.a) * r0, cy + Math.sin(s.a) * r0);
            c.lineTo(cx + Math.cos(s.a) * r1, cy + Math.sin(s.a) * r1);
            c.stroke();
          }
          c.globalAlpha = 1;
          if (!back) glow(c, cx, cy, M * (0.1 + k * 0.25), '150,200,255', 0.5 + k * 0.4);

          // Readout while approaching c
          if (t < T_C) {
            c.globalCompositeOperation = 'source-over';
            // Opaque plate so the fading trails don't ghost the changing digits
            c.globalAlpha = 1;
            c.fillStyle = '#04050a';
            c.fillRect(cx - 90, height * 0.78 - 26, 180, 36);
            c.font = 'bold 26px monospace';
            c.textAlign = 'center';
            c.fillStyle = '#e8f2ff';
            c.globalAlpha = 0.9;
            c.fillText(lightReading(t), cx, height * 0.78);
            c.textAlign = 'start';
            c.globalCompositeOperation = 'lighter';
          }

          // Beyond light: a clock spinning backwards, Cherenkov-blue glow
          if (back) {
            const cv = prog(t, T_BACK, T_BACK + 0.5) * fade;
            const R = M * 0.34;
            glow(c, cx, cy, R * 1.6, '60,120,255', 0.35 * cv);
            c.strokeStyle = '#9fc4ff';
            c.lineWidth = 2;
            c.globalAlpha = 0.7 * cv;
            c.beginPath();
            c.arc(cx, cy, R, 0, Math.PI * 2);
            c.stroke();
            c.font = 'bold 16px system-ui, sans-serif';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillStyle = '#cfe0ff';
            const spin = -(t - T_BACK) * 1.4;
            for (let i = 1; i <= 12; i++) {
              const a = i / 12 * Math.PI * 2 - Math.PI / 2 + spin;
              c.fillText(String(i), cx + Math.cos(a) * R * 0.84, cy + Math.sin(a) * R * 0.84);
            }
            c.textAlign = 'start';
            c.textBaseline = 'alphabetic';
            // Hands racing backwards
            const ah = -(t - T_BACK) * 9, am = -(t - T_BACK) * 26;
            c.lineWidth = 4;
            c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ah) * R * 0.45, cy + Math.sin(ah) * R * 0.45); c.stroke();
            c.lineWidth = 2;
            c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(am) * R * 0.7, cy + Math.sin(am) * R * 0.7); c.stroke();
          }
        }

        // ---- The streak that carves a V ----
        if (t >= T_V) {
          const pts = [[width * 0.08, height * 0.12], [cx, height * 0.6], [width * 0.92, height * 0.12]];
          const k = ease.inOut(prog(t, T_V, T_V + 0.7));
          // Point along the V at fraction f
          const at = f => {
            const seg = f < 0.5 ? 0 : 1, lf = f < 0.5 ? f * 2 : (f - 0.5) * 2;
            const a = pts[seg], b = pts[seg + 1];
            return [a[0] + (b[0] - a[0]) * lf, a[1] + (b[1] - a[1]) * lf];
          };
          const pulse = 0.85 + 0.15 * Math.sin(t * 6);
          for (const [lw, col, al] of [[22, '120,170,255', 0.25], [9, '170,210,255', 0.6], [3, '255,255,255', 1]]) {
            c.globalAlpha = al * pulse;
            c.strokeStyle = `rgb(${col})`;
            c.lineWidth = lw;
            c.lineCap = 'round';
            c.lineJoin = 'round';
            c.beginPath();
            const steps = 40;
            for (let i = 0; i <= steps * k; i++) {
              const [x, y] = at(i / steps);
              if (i) c.lineTo(x, y); else c.moveTo(x, y);
            }
            c.stroke();
          }
          c.lineCap = 'butt';
          c.lineJoin = 'miter';
          const [hx, hy] = at(Math.min(k, 1));
          if (k < 1) {
            glow(c, hx, hy, 50, '255,255,255', 1);
            for (let i = 0; i < 4; i++) sparks.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 300, vy: (Math.random() - 0.5) * 300, life: 0 });
          } else {
            // Light keeps racing along the finished V
            const f = ((t - T_V - 0.7) * 0.8) % 1;
            const [px, py] = at(f);
            glow(c, px, py, 26, '220,235,255', 0.9);
          }
          glow(c, cx, height * 0.6, M * 0.4, '100,150,255', 0.25 * k);
          c.fillStyle = '#e8f0ff';
          for (let i = sparks.length - 1; i >= 0; i--) {
            const s = sparks[i];
            s.life += dt;
            if (s.life > 0.8) { sparks.splice(i, 1); continue; }
            s.x += s.vx * dt; s.y += s.vy * dt;
            c.globalAlpha = 1 - s.life / 0.8;
            c.fillRect(s.x, s.y, 2, 2);
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Null (1 in 720,000, ~9 s) - everything gets erased
  //   0.0  a quiet, colorful starfield
  //   1.0  the colors drain to grey
  //   1.8  a black hole-less "absence" opens and erases everything it touches;
  //        erased stars crumble into pixels that fall into it
  //   4.3  nothing is left - pure black
  //   4.6  a terminal line types itself: "> value = null"
  //   6.2  the screen inverts to white; a black ∅ ring is drawn and slashed
  //   7.2  inverts back: a white ∅ hangs in the void, grey dust drifts into it
  // =====================================================================
  SCENES.null = () => {
    const T_GREY = 1.0, T_ERASE = 1.8, T_EMPTY = 4.3, T_TYPE = 4.6, T_INV = 6.2, T_SLASH = 6.85, T_BACK = 7.25;
    const LINE = '> value = null';
    let W, H, cx, cy, M, diag;
    let stars = [], bits = [], dust = [], clouds = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); diag = Math.hypot(width, height); }

    // HSL -> 'r,g,b' string for glow()
    function hslRgb(h, sat, l) {
      const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
      return `${f(0)},${f(8)},${f(4)}`;
    }

    function eraseR(t) { return ease.inCubic(prog(t, T_ERASE, T_EMPTY)) * diag * 0.62; }

    function spawnDust(d) {
      d.a = Math.random() * Math.PI * 2;
      d.r = M * (0.45 + Math.random() * 0.5);
      d.v = 0.3 + Math.random() * 0.6;
      d.s = 1 + Math.random() * 2;
    }

    // The ∅ symbol: ring drawn by progress kRing, slash by kSlash
    function drawNullSign(c, kRing, kSlash, color, R) {
      c.strokeStyle = color;
      c.lineCap = 'round';
      c.lineWidth = Math.max(6, R * 0.13);
      if (kRing > 0) {
        c.beginPath();
        c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + kRing * Math.PI * 2);
        c.stroke();
      }
      if (kSlash > 0) {
        const L = R * 1.45;
        const x0 = cx + L * 0.62, y0 = cy - L * 0.78, x1 = cx - L * 0.62, y1 = cy + L * 0.78;
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x0 + (x1 - x0) * kSlash, y0 + (y1 - y0) * kSlash);
        c.stroke();
      }
      c.lineCap = 'butt';
    }

    return {
      flashAt: T_INV,
      flashColor: '#ffffff',
      textAt: 8.6,
      autoCloseAt: 24,

      init(width, height) {
        layout(width, height);
        stars = [];
        for (let i = 0; i < 260; i++) {
          stars.push({ x: Math.random() * width, y: Math.random() * height, s: 1 + Math.random() * 2.2, h: Math.random() * 360, tw: Math.random() * 6, alive: true });
        }
        // Soft colorful nebulae - the first things to lose their color
        clouds = [[0.25, 0.25, 280], [0.75, 0.55, 190], [0.4, 0.8, 330]].map(([fx, fy, h]) => ({ x: fx * width, y: fy * height, h, r: Math.min(width, height) * (0.35 + Math.random() * 0.15) }));
        bits = [];
        dust = [];
        for (let i = 0; i < 90; i++) { const d = {}; spawnDust(d); d.r = M * (0.2 + Math.random() * 0.8); dust.push(d); }
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;

        // Inverted phase: white world, black ink
        const inverted = t >= T_INV && t < T_BACK;
        // A few flickers between white and black right before settling back
        const flick = t >= T_BACK - 0.25 && t < T_BACK && Math.floor(t * 30) % 2 === 0;
        c.fillStyle = inverted && !flick ? '#f4f4f2' : '#020203';
        c.fillRect(0, 0, width, height);
        c.save();

        let shake = 0;
        [[T_SLASH, 12], [T_BACK, 6]].forEach(([k, a]) => { const d = t - k; if (d >= 0 && d < 0.4) shake = Math.max(shake, a * (1 - d / 0.4)); });
        if (t > T_ERASE && t < T_EMPTY) shake = Math.max(shake, prog(t, T_ERASE, T_EMPTY) * 2.5);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        // ---- Starfield, losing its color, then erased ----
        if (t < T_EMPTY + 0.2) {
          const sat = 90 * (1 - prog(t, T_GREY, T_ERASE + 0.4));
          const R = eraseR(t);
          // Nebulae: drain to grey, fade once the void reaches them
          c.globalCompositeOperation = 'lighter';
          for (const n of clouds) {
            const gone = R > 0 ? clamp((R - Math.hypot(n.x - cx, n.y - cy) + n.r * 0.5) / n.r, 0, 1) : 0;
            const rgb = hslRgb(n.h, sat / 100, 0.6);
            glow(c, n.x, n.y, n.r, rgb, 0.45 * (1 - gone) * prog(t, 0, 0.8));
          }
          c.globalCompositeOperation = 'source-over';
          for (const s of stars) {
            if (!s.alive) continue;
            if (R > 0 && Math.hypot(s.x - cx, s.y - cy) < R) {
              // Crumble into pixels that fall into the void
              s.alive = false;
              for (let i = 0; i < 4; i++) bits.push({ x: s.x + (Math.random() - 0.5) * 6, y: s.y + (Math.random() - 0.5) * 6, life: 0, max: 0.3 + Math.random() * 0.4, s: 1 + Math.random() * 2 });
              continue;
            }
            const a = 0.55 + 0.45 * Math.sin(t * 2 + s.tw);
            c.globalAlpha = a * prog(t, 0, 0.6);
            c.fillStyle = `hsl(${s.h},${sat}%,80%)`;
            c.fillRect(s.x, s.y, s.s, s.s);
          }

          // The absence: a perfect black disc with a thin bright rim
          if (R > 0) {
            c.globalAlpha = 1;
            c.fillStyle = '#000000';
            c.beginPath();
            c.arc(cx, cy, R, 0, Math.PI * 2);
            c.fill();
            c.globalCompositeOperation = 'lighter';
            glow(c, cx, cy, R + 30, '200,210,220', 0.08);
            c.strokeStyle = '#e8ecef';
            c.lineWidth = 1.5;
            c.globalAlpha = 0.85 * (1 - prog(t, T_EMPTY - 0.3, T_EMPTY + 0.2));
            c.beginPath();
            c.arc(cx, cy, R, 0, Math.PI * 2);
            c.stroke();
            // Static jitter along the rim
            c.fillStyle = '#ffffff';
            for (let i = 0; i < 40; i++) {
              const a = Math.random() * Math.PI * 2, rr = R + (Math.random() - 0.5) * 8;
              c.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2, 2);
            }
            c.globalCompositeOperation = 'source-over';
          }
        }

        // Erased pixels sliding inward and vanishing
        c.fillStyle = '#c8ccd0';
        for (let i = bits.length - 1; i >= 0; i--) {
          const b = bits[i];
          b.life += dt;
          if (b.life > b.max) { bits.splice(i, 1); continue; }
          b.x += (cx - b.x) * dt * 3;
          b.y += (cy - b.y) * dt * 3;
          c.globalAlpha = 1 - b.life / b.max;
          c.fillRect(b.x, b.y, b.s, b.s);
        }

        // ---- The terminal line in the empty void ----
        if (t >= T_TYPE && t < T_INV) {
          const n = Math.min(LINE.length, Math.floor((t - T_TYPE) / 0.075));
          const txt = LINE.slice(0, n);
          c.globalAlpha = 1;
          c.font = '20px monospace';
          c.textBaseline = 'middle';
          const fullW = c.measureText(LINE).width;
          const x = cx - fullW / 2;
          c.fillStyle = '#9aa0a6';
          c.fillText(txt, x, cy);
          if (n >= LINE.length) {
            // Highlight the word "null"
            const pre = c.measureText('> value = ').width;
            c.fillStyle = '#ffffff';
            c.fillText('null', x + pre, cy);
          }
          if (Math.floor(t * 2.5) % 2 === 0) {
            c.fillStyle = '#d0d4d8';
            c.fillRect(x + c.measureText(txt).width + 3, cy - 11, 10, 22);
          }
          c.textBaseline = 'alphabetic';
        }

        // ---- The ∅ sign ----
        const R = M * 0.22;
        if (inverted && !flick) {
          // Black ink on white: ring drawn, then the slash cuts through
          drawNullSign(c, ease.outCubic(prog(t, T_INV + 0.1, T_SLASH - 0.05)), ease.outCubic(prog(t, T_SLASH, T_SLASH + 0.15)), '#050505', R);
        } else if (t >= T_BACK - 0.25) {
          // White ∅ hanging in the void, slowly breathing
          c.globalCompositeOperation = 'lighter';
          const pulse = 0.85 + 0.15 * Math.sin((t - T_BACK) * 3);
          glow(c, cx, cy, R * 2.2, '200,215,230', 0.25 * pulse);
          // Grey dust drifting in and disappearing at the ring
          c.fillStyle = '#b8bec4';
          for (const d of dust) {
            d.r -= d.v * 60 * dt;
            d.a += dt * 0.25;
            if (d.r < R * 0.9) spawnDust(d);
            c.globalAlpha = Math.min(1, (d.r - R * 0.9) / 40) * 0.7;
            c.fillRect(cx + Math.cos(d.a) * d.r, cy + Math.sin(d.a) * d.r, d.s, d.s);
          }
          c.globalAlpha = pulse;
          drawNullSign(c, 1, 1, '#f2f4f6', R);
          c.globalCompositeOperation = 'source-over';
          // A thin shock ring when the world snaps back
          const d = t - T_BACK;
          if (d >= 0 && d < 0.8) {
            c.globalAlpha = 1 - d / 0.8;
            c.strokeStyle = '#ffffff';
            c.lineWidth = 2;
            c.beginPath();
            c.arc(cx, cy, R + d * diag * 0.7, 0, Math.PI * 2);
            c.stroke();
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Null: Nihility (mutation, 1 in 36,000,000, ~11 s) - even nothing ends
  //   0.0  the white ∅ from Null hangs in the void
  //   0.6  a terminal line types: "> delete null"
  //   1.9  the ∅ unravels; hairline cracks race across the black screen
  //   3.9  reality shatters into shards that fall away
  //   4.0  behind it: an endless tunnel of nothing, spiralling inward
  //   7.3  everything collapses into one point...
  //   7.9  ...which bursts (white flash)
  //   8.3  a hole in a faint grey haze; light falls in and is gone.
  //        a thin hollow ∅ marks where it was
  // =====================================================================
  SCENES.null_nihility = () => {
    const T_TYPE = 0.6, T_CRACK = 1.9, T_SHATTER = 3.9, T_COLLAPSE = 7.3, T_BURST = 7.9, T_END = 8.3;
    const LINE = '> delete null';
    let W, H, cx, cy, M, diag;
    let cracks = [], shards = [], motes = [], arcs = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); diag = Math.hypot(width, height); }

    // Random-walk crack polylines branching out from the center
    function buildCracks() {
      cracks = [];
      const grow = (x, y, a, len, depth, start) => {
        const pts = [[x, y]];
        let d = 0;
        const step = 18;
        while (d < len) {
          a += (Math.random() - 0.5) * 0.7;
          x += Math.cos(a) * step; y += Math.sin(a) * step; d += step;
          pts.push([x, y]);
          if (depth < 2 && Math.random() < 0.08) grow(x, y, a + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.6), len * 0.45, depth + 1, start + d / len * 0.5);
        }
        cracks.push({ pts, start, w: depth === 0 ? 2 : 1 });
      };
      for (let i = 0; i < 14; i++) grow(cx, cy, i / 14 * Math.PI * 2 + Math.random() * 0.3, diag * (0.45 + Math.random() * 0.25), 0, Math.random() * 0.15);
    }

    // Jittered triangle grid covering the screen
    function buildShards() {
      shards = [];
      const cols = 7, rows = 12;
      const gx = [], cw = W / cols, ch = H / rows;
      for (let r = 0; r <= rows; r++) {
        gx.push([]);
        for (let q = 0; q <= cols; q++) {
          const edge = r === 0 || r === rows || q === 0 || q === cols;
          gx[r].push([q * cw + (edge ? 0 : (Math.random() - 0.5) * cw * 0.6), r * ch + (edge ? 0 : (Math.random() - 0.5) * ch * 0.6)]);
        }
      }
      for (let r = 0; r < rows; r++) {
        for (let q = 0; q < cols; q++) {
          const a = gx[r][q], b = gx[r][q + 1], c2 = gx[r + 1][q + 1], d = gx[r + 1][q];
          for (const tri of [[a, b, c2], [a, c2, d]]) {
            const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, my = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
            const ang = Math.atan2(my - cy, mx - cx), dist = Math.hypot(mx - cx, my - cy);
            shards.push({
              pts: tri.map(p => [p[0] - mx, p[1] - my]), x: mx, y: my,
              vx: Math.cos(ang) * (60 + dist * 0.6), vy: Math.sin(ang) * (60 + dist * 0.6) + 40,
              rot: 0, vr: (Math.random() - 0.5) * 3, delay: dist / diag * 0.5, sc: 1
            });
          }
        }
      }
    }

    function spawnMote(m) {
      m.a = Math.random() * Math.PI * 2;
      m.r = diag * (0.35 + Math.random() * 0.3);
      m.v = 0.4 + Math.random() * 0.8;
      m.s = 1 + Math.random() * 1.8;
    }

    // ∅ sign (ring + slash) at radius R
    function sign(c, R, lw, color, alpha) {
      c.globalAlpha = alpha;
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(cx, cy, R, 0, Math.PI * 2);
      c.stroke();
      const L = R * 1.45;
      c.beginPath();
      c.moveTo(cx + L * 0.62, cy - L * 0.78);
      c.lineTo(cx - L * 0.62, cy + L * 0.78);
      c.stroke();
      c.lineCap = 'butt';
    }

    return {
      flashAt: T_BURST,
      flashColor: '#ffffff',
      textAt: 10.3,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        buildCracks();
        buildShards();
        motes = [];
        for (let i = 0; i < 140; i++) { const m = {}; spawnMote(m); m.r *= Math.random(); motes.push(m); }
        // The ∅ ring broken into arc pieces for the unravel
        arcs = [];
        for (let i = 0; i < 16; i++) arcs.push({ a0: i / 16 * Math.PI * 2, da: (Math.random() - 0.5) * 2.5, dr: 40 + Math.random() * 120 });
      },

      resize(width, height) { layout(width, height); buildCracks(); buildShards(); },

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#020203';
        c.fillRect(0, 0, width, height);
        c.save();

        let shake = 0;
        if (t > T_CRACK && t < T_SHATTER) shake = 1 + prog(t, T_CRACK, T_SHATTER) * 5;
        [[T_SHATTER, 14], [T_BURST, 10]].forEach(([k, a]) => { const d = t - k; if (d >= 0 && d < 0.5) shake = Math.max(shake, a * (1 - d / 0.5)); });
        if (t > T_COLLAPSE && t < T_BURST) shake = Math.max(shake, prog(t, T_COLLAPSE, T_BURST) * 7);
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        const R0 = M * 0.22;

        // ---- Act 1: the ∅ from Null, then it unravels ----
        if (t < T_SHATTER) {
          const un = ease.inCubic(prog(t, T_CRACK, T_SHATTER - 0.2));
          c.globalCompositeOperation = 'lighter';
          glow(c, cx, cy, R0 * 2.2, '200,215,230', 0.25 * (1 - un) * prog(t, 0, 0.4));
          c.globalCompositeOperation = 'source-over';
          const lw = Math.max(6, R0 * 0.13);
          c.strokeStyle = '#f2f4f6';
          c.lineWidth = lw;
          c.lineCap = 'round';
          // Ring pieces drift apart, twist and fade
          for (const p of arcs) {
            const r = R0 + un * p.dr;
            const a = p.a0 + un * p.da;
            c.globalAlpha = prog(t, 0, 0.4) * (1 - un);
            c.beginPath();
            c.arc(cx, cy, r, a, a + Math.PI * 2 / 16 * (1 - un * 0.7));
            c.stroke();
          }
          // Slash splits into two halves that slide apart
          const L = R0 * 1.45, off = un * 60;
          c.globalAlpha = prog(t, 0, 0.4) * (1 - un);
          c.beginPath(); c.moveTo(cx + L * 0.62 + off, cy - L * 0.78 - off * 0.4); c.lineTo(cx + off * 0.5, cy - off * 0.2); c.stroke();
          c.beginPath(); c.moveTo(cx - off * 0.5, cy + off * 0.2); c.lineTo(cx - L * 0.62 - off, cy + L * 0.78 + off * 0.4); c.stroke();
          c.lineCap = 'butt';

          // Terminal line (glitches out once the cracks start)
          if (t >= T_TYPE) {
            const n = Math.min(LINE.length, Math.floor((t - T_TYPE) / 0.08));
            let txt = LINE.slice(0, n);
            if (t > T_CRACK) txt = txt.split('').map(ch => Math.random() < prog(t, T_CRACK, T_CRACK + 1.2) ? ' ' : ch).join('');
            c.globalAlpha = 1 - prog(t, T_CRACK + 0.8, T_CRACK + 1.4);
            c.font = '18px monospace';
            c.textBaseline = 'middle';
            const x = cx - c.measureText(LINE).width / 2, y = cy + R0 * 2.1;
            c.fillStyle = '#9aa0a6';
            c.fillText(txt, x, y);
            if (t < T_CRACK && Math.floor(t * 2.5) % 2 === 0) { c.fillStyle = '#d0d4d8'; c.fillRect(x + c.measureText(txt).width + 3, y - 10, 9, 20); }
            c.textBaseline = 'alphabetic';
          }

          // Hairline cracks across the void
          if (t >= T_CRACK) {
            const k = prog(t, T_CRACK, T_SHATTER - 0.1);
            c.strokeStyle = '#e8ecf0';
            c.globalAlpha = 0.85;
            for (const cr of cracks) {
              const local = clamp((k - cr.start) / (1 - cr.start), 0, 1);
              if (local <= 0) continue;
              const n = Math.max(2, Math.floor(cr.pts.length * ease.outCubic(local)));
              c.lineWidth = cr.w;
              c.beginPath();
              c.moveTo(cr.pts[0][0], cr.pts[0][1]);
              for (let i = 1; i < n; i++) c.lineTo(cr.pts[i][0], cr.pts[i][1]);
              c.stroke();
            }
            // The cracks start to glow right before they break
            const g = prog(t, T_SHATTER - 0.6, T_SHATTER);
            if (g > 0) {
              c.globalCompositeOperation = 'lighter';
              glow(c, cx, cy, diag * 0.5, '180,190,210', 0.25 * g);
              c.globalCompositeOperation = 'source-over';
            }
          }
        }

        // ---- Act 2: the tunnel of nothing (behind the shattered screen) ----
        if (t >= T_SHATTER && t < T_BURST) {
          const col = ease.inCubic(prog(t, T_COLLAPSE, T_BURST));   // collapse to a point
          const scale = 1 - col;
          const ph = (t - T_SHATTER) * 0.6;
          c.lineWidth = 1.5;
          for (let i = 0; i < 18; i++) {
            const f = ((i + ph) % 18) / 18;
            const r = f * f * diag * 0.75 * scale;
            c.globalAlpha = f * 0.5 * prog(t, T_SHATTER, T_SHATTER + 0.6);
            c.strokeStyle = i % 3 === 0 ? '#8c8ca8' : '#55555f';
            c.beginPath();
            // Slightly squashed, twisting rings
            c.ellipse(cx, cy, r, r * 0.92, ph * 0.5 + i * 0.2, 0, Math.PI * 2);
            c.stroke();
          }
          // Light motes spiralling in and blinking out at the core
          c.fillStyle = '#d8dce6';
          for (const m of motes) {
            m.r -= m.v * (90 + m.r * 0.6) * dt * (1 + col * 4);
            m.a += dt * (0.6 + 40 / (m.r + 30));
            if (m.r < 6) spawnMote(m);
            c.globalAlpha = Math.min(1, m.r / 60) * 0.8 * prog(t, T_SHATTER, T_SHATTER + 0.6);
            c.fillRect(cx + Math.cos(m.a) * m.r * scale, cy + Math.sin(m.a) * m.r * scale, m.s, m.s);
          }
          // The core: a black disc with a pale rim
          const core = M * 0.08 * scale + 3;
          c.globalAlpha = 1;
          c.fillStyle = '#000000';
          c.beginPath(); c.arc(cx, cy, core, 0, Math.PI * 2); c.fill();
          c.strokeStyle = '#c8cce0';
          c.lineWidth = 1;
          c.beginPath(); c.arc(cx, cy, core, 0, Math.PI * 2); c.stroke();
          // The last point of light before the burst
          if (col > 0.6) { c.globalCompositeOperation = 'lighter'; glow(c, cx, cy, 30 + col * 40, '255,255,255', col); c.globalCompositeOperation = 'source-over'; }

          // Shards of the old black screen falling away
          const sd = t - T_SHATTER;
          if (sd < 2.6) {
            for (const s of shards) {
              const lt = Math.max(0, sd - s.delay);
              const x = s.x + s.vx * lt, y = s.y + s.vy * lt + 120 * lt * lt;
              const sc = Math.max(0, 1 - lt * 0.35);
              const rot = s.vr * lt;
              const co = Math.cos(rot) * sc, si = Math.sin(rot) * sc;
              c.globalAlpha = 1;
              c.beginPath();
              s.pts.forEach(([px, py], i) => { const X = x + px * co - py * si, Y = y + px * si + py * co; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); });
              c.closePath();
              c.fillStyle = '#030304';
              c.fill();
              c.strokeStyle = 'rgba(220,225,235,0.5)';
              c.lineWidth = 1;
              c.stroke();
            }
          }
        }

        // ---- Act 3: a hole in a pale haze, light falling in ----
        if (t >= T_BURST) {
          const k = prog(t, T_BURST, T_END + 0.6);
          c.globalCompositeOperation = 'lighter';
          glow(c, cx, cy, diag * 0.7, '70,66,90', 0.55 * k);
          c.globalCompositeOperation = 'source-over';
          // Motes drifting inward and vanishing at the edge of the hole
          const Rh = M * 0.24;
          c.fillStyle = '#e6e8f0';
          for (const m of motes) {
            m.r -= m.v * 40 * dt;
            m.a += dt * 0.2;
            if (m.r < Rh * 0.85) spawnMote(m);
            c.globalAlpha = clamp((m.r - Rh * 0.85) / 50, 0, 1) * 0.8 * k;
            c.fillRect(cx + Math.cos(m.a) * m.r, cy + Math.sin(m.a) * m.r, m.s, m.s);
          }
          // Anti-light: a soft-edged black hole in the haze
          const g = c.createRadialGradient(cx, cy, Rh * 0.6, cx, cy, Rh * 1.5);
          g.addColorStop(0, 'rgba(0,0,0,1)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.globalAlpha = k;
          c.fillStyle = g;
          c.beginPath(); c.arc(cx, cy, Rh * 1.5, 0, Math.PI * 2); c.fill();
          // A thin hollow ∅: double ring and slash, drawn as outlines only
          const breathe = 0.85 + 0.15 * Math.sin((t - T_END) * 2.2);
          const ka = prog(t, T_END, T_END + 0.8) * breathe;
          sign(c, R0 * 1.06, 1.5, '#eef0f6', ka);
          sign(c, R0 * 0.94, 1.5, '#eef0f6', ka * 0.8);
          // A faint violet echo ring expanding outward every 2 s
          const e = ((t - T_END) % 2) / 2;
          if (t > T_END) {
            c.globalAlpha = (1 - e) * 0.4;
            c.strokeStyle = '#a99cff';
            c.lineWidth = 1;
            c.beginPath(); c.arc(cx, cy, R0 + e * M * 0.5, 0, Math.PI * 2); c.stroke();
          }
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Dimension (1 in 15,000,000, ~11 s) - climbing through dimensions
  // One 6D hypercube drives the whole scene: each axis grows in turn, so
  //   0.3  0D: a single point
  //   1.5  1D: it stretches into a line
  //   2.8  2D: the line sweeps into a square on a flat grid
  //   4.0  3D: the square extrudes into a rotating cube in space
  //   5.5  4D: the cube grows a fourth axis - a tesseract turning inside out
  //   8.0  flash; space folds into a kaleidoscope
  //   8.1  5D, 6D... ∞D: the hypercube explodes into a huge spinning lattice
  // =====================================================================
  SCENES.dimension = () => {
    const N = 6;
    // Axis growth windows [start, end] for x, y, z, w, v, u
    const GROW = [[1.5, 2.5], [2.8, 3.7], [4.0, 5.0], [5.5, 6.7], [8.1, 8.8], [8.9, 9.6]];
    // Edge colors per axis
    const COLS = ['120,230,255', '110,150,255', '180,120,255', '255,110,220', '255,210,110', '255,255,255'];
    // Rotation planes [axis i, axis j, speed]
    const PLANES = [[0, 2, 0.55], [1, 2, 0.35], [0, 3, 0.7], [1, 3, 0.45], [2, 3, 0.3], [0, 4, 0.5], [3, 4, 0.6], [1, 5, 0.55], [4, 5, 0.4]];
    const T_FLASH = 8.0;
    let W, H, cx, cy, M;
    let verts = [], edges = [], ang = [], stars = [], proj = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); }

    function scales(t) { return GROW.map(([a, b]) => ease.inOut(prog(t, a, b))); }

    // Rotate, then project nD -> 2D with nested perspective
    function project(sc, R) {
      for (let k = 0; k < verts.length; k++) {
        const v = verts[k].map((x, i) => x * sc[i]);
        PLANES.forEach(([i, j], p) => {
          const c = Math.cos(ang[p]), s = Math.sin(ang[p]);
          const a = v[i], b = v[j];
          v[i] = a * c - b * s;
          v[j] = a * s + b * c;
        });
        for (let d = N - 1; d >= 3; d--) {
          // Gentle perspective per extra dimension, clamped so nothing flies off-screen
          const f = clamp(3 / (3.4 - v[d] * 0.55), 0.6, 1.6);
          for (let i = 0; i < d; i++) v[i] *= f;
        }
        const f = 4 / (4 - v[2]);
        proj[k] = [cx + v[0] * f * R, cy + v[1] * f * R, f];
      }
    }

    return {
      flashAt: T_FLASH,
      flashColor: '#d6c8ff',
      textAt: 10.6,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        verts = []; edges = []; proj = [];
        for (let m = 0; m < (1 << N); m++) verts.push(Array.from({ length: N }, (_, i) => (m >> i & 1 ? 1 : -1)));
        for (let m = 0; m < (1 << N); m++) for (let i = 0; i < N; i++) if (!(m >> i & 1)) edges.push([m, m | (1 << i), i]);
        ang = PLANES.map(() => 0);
        ang[0] = 0.5; ang[1] = 0.35; // start the 3D view at an angle
        stars = makeStars(140);
      },

      resize: layout,

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#03020a';
        c.fillRect(0, 0, width, height);
        c.save();

        const sc = scales(t);
        // Which dimension we're in (for the label and effects)
        let dim = 0;
        sc.forEach((s, i) => { if (s > 0.02) dim = i + 1; });

        // Shake when a new axis arrives
        let shake = 0;
        GROW.forEach(([a], i) => { const d = t - a; if (d >= 0 && d < 0.35) shake = Math.max(shake, (2 + i * 2) * (1 - d / 0.35)); });
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);

        // ---- Backgrounds ----
        // Stars from 3D on
        drawStars(c, stars, t, width, height, prog(t, 4.0, 5.0) * (1 - prog(t, T_FLASH - 0.2, T_FLASH) * 0.5));
        // Flat 2D grid that spreads out, then tilts away as depth appears
        const gv = prog(t, 2.8, 3.4) * (1 - prog(t, 4.0, 4.8));
        if (gv > 0) {
          c.strokeStyle = '#6e8cff';
          c.lineWidth = 1;
          const step = M * 0.09, reach = prog(t, 2.8, 3.7) * Math.max(width, height);
          for (let k = -12; k <= 12; k++) {
            for (const vert of [true, false]) {
              const off = k * step;
              if (Math.abs(off) > reach) continue;
              c.globalAlpha = gv * 0.22 * (1 - Math.abs(off) / (reach + 1));
              c.beginPath();
              if (vert) { c.moveTo(cx + off, cy - reach); c.lineTo(cx + off, cy + reach); }
              else { c.moveTo(cx - reach, cy + off); c.lineTo(cx + reach, cy + off); }
              c.stroke();
            }
          }
        }
        // After the flash: kaleidoscope folds of space
        if (t >= T_FLASH) {
          const k = prog(t, T_FLASH, T_FLASH + 1);
          c.globalCompositeOperation = 'lighter';
          const rays = 12, rot = (t - T_FLASH) * 0.15;
          for (let i = 0; i < rays; i++) {
            const a = rot + i / rays * Math.PI * 2;
            const g = c.createLinearGradient(cx, cy, cx + Math.cos(a) * M, cy + Math.sin(a) * M);
            g.addColorStop(0, `rgba(${COLS[i % 5]},${0.22 * k})`);
            g.addColorStop(1, 'rgba(0,0,0,0)');
            c.fillStyle = g;
            c.globalAlpha = 1;
            c.beginPath();
            c.moveTo(cx, cy);
            c.arc(cx, cy, M * 1.2, a - 0.09, a + 0.09);
            c.closePath();
            c.fill();
          }
          c.globalCompositeOperation = 'source-over';
        }

        // ---- The hypercube ----
        // Rotations only run in planes whose both axes exist (and speed up at the end)
        const fast = 1 + prog(t, 5.5, 7.6) * 1.5 - prog(t, 9.6, 11) * 1.2;
        PLANES.forEach(([i, j, sp], p) => { ang[p] += sp * dt * Math.min(sc[i], sc[j]) * fast; });
        // Size: the lattice swells as higher dimensions unfold
        const R = M * (0.2 + prog(t, 5.5, 6.7) * 0.04 + ease.outCubic(prog(t, 8.1, 9.8)) * 0.16);
        project(sc, R);

        c.globalCompositeOperation = 'lighter';
        c.lineCap = 'round';
        // Fades in at the start, dims a bit behind the title
        const appear = prog(t, 0.2, 0.6) * (1 - prog(t, 10.3, 11) * 0.45);
        // Chromatic ghosting once we're past 3D
        const ghost = prog(t, 5.5, 6.7) * 3 + prog(t, 8.1, 9.6) * 3;
        // (Skipped once 5D+ has many edges, to keep the frame rate up)
        const passes = ghost > 0.2 && dim < 5 ? [[-ghost, '255,80,120', 0.35], [ghost, '80,220,255', 0.35], [0, null, 1]] : [[0, null, 1]];
        for (const [off, tint, pa] of passes) {
          for (const [a, b, axis] of edges) {
            const s = sc[axis];
            if (s < 0.01) continue;
            // Edges along axes that haven't arrived yet would collapse onto each other; draw each once
            let dup = false;
            for (let i = 0; i < N; i++) if (sc[i] < 0.01 && (a >> i & 1)) { dup = true; break; }
            if (dup) continue;
            const pa1 = proj[a], pb = proj[b];
            const depth = (pa1[2] + pb[2]) / 2;
            c.strokeStyle = `rgb(${tint || COLS[axis]})`;
            c.globalAlpha = appear * pa * Math.min(1, s * 3) * clamp(0.35 + (depth - 0.7) * 0.9, 0.25, 1) * (dim >= 5 ? 0.6 : 1);
            c.lineWidth = tint ? 1.5 : 2;
            c.beginPath();
            c.moveTo(pa1[0] + off, pa1[1]);
            c.lineTo(pb[0] + off, pb[1]);
            c.stroke();
          }
        }
        c.lineCap = 'butt';
        // Vertices as glowing dots (only distinct ones)
        for (let m = 0; m < verts.length; m++) {
          let dup = false;
          for (let i = 0; i < N; i++) if (sc[i] < 0.01 && (m >> i & 1)) { dup = true; break; }
          if (dup) continue;
          const [x, y, f] = proj[m];
          if (dim >= 5) {
            // Cheap dots instead of 64 gradients
            c.globalAlpha = 0.9;
            c.fillStyle = '#eef2ff';
            c.fillRect(x - 1.5, y - 1.5, 3, 3);
            continue;
          }
          const r = dim === 0 ? 10 + Math.sin(t * 5) * 2 : 3 * f;
          glow(c, x, y, r * 4, '220,230,255', appear * 0.6);
        }

        // Pulse ring each time a dimension is added
        GROW.forEach(([a], i) => {
          const d = t - a;
          if (d >= 0 && d < 0.9) {
            c.globalAlpha = (1 - d / 0.9) * 0.6;
            c.strokeStyle = `rgb(${COLS[i]})`;
            c.lineWidth = 2;
            c.beginPath();
            c.arc(cx, cy, R * 1.2 + d * M * 0.6, 0, Math.PI * 2);
            c.stroke();
          }
        });
        c.globalCompositeOperation = 'source-over';

        // ---- Dimension counter ----
        if (t < 10.4) {
          let label = `${dim}D`;
          if (t >= 9.7) label = '∞D';
          const lastStart = dim > 0 ? GROW[dim - 1][0] : 0.3;
          const pop = 1 + 0.35 * (1 - prog(t, lastStart, lastStart + 0.3));
          c.globalAlpha = prog(t, 0.3, 0.7) * (1 - prog(t, 10.0, 10.4));
          c.font = `bold ${Math.round(30 * pop)}px monospace`;
          c.textAlign = 'center';
          c.fillStyle = dim > 0 ? `rgb(${COLS[Math.min(dim, N) - 1]})` : '#e8ecff';
          c.fillText(label, cx, height * 0.8);
          c.textAlign = 'start';
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Omega (1 in 9,999,999, ~11 s) - the end of everything
  //   0.0  a full universe: stars and galaxies; a year counter starts racing
  //   0.5  stars burn out one by one, turning redder; galaxies fade
  //   3.8  the last black holes evaporate in small flashes
  //   5.6  one red star is left; the camera closes in on it
  //   7.6  it goes out. Total darkness. "∞"
  //   8.4  a thin line of light draws Ω in the dark
  //   9.3  Ω ignites (flash) - and sparks of a new universe burst out of it
  // =====================================================================
  SCENES.omega = () => {
    const T_HOLES = 3.8, T_LAST = 5.6, T_OUT = 7.6, T_DRAW = 8.4, T_IGNITE = 9.3;
    const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    let W, H, cx, cy, M;
    let stars = [], galaxies = [], holes = [], omegaPts = [], sparks = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; cy = height * 0.42; M = Math.min(width, height); }

    // Ω outline as a polyline: left foot -> big arc over the top -> right foot
    function buildOmega() {
      const r = M * 0.2, pts = [];
      const a0 = Math.PI * 0.68, a1 = Math.PI * 2.32;
      const sx = cx + Math.cos(a0) * r, sy = cy + Math.sin(a0) * r;
      const ex = cx + Math.cos(a1) * r, ey = cy + Math.sin(a1) * r;
      const footY = cy + r * 1.22;
      const line = (x0, y0, x1, y1, n) => { for (let i = 0; i <= n; i++) pts.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]); };
      line(cx - r * 1.08, footY, cx - r * 0.42, footY, 8);
      line(cx - r * 0.42, footY, sx, sy, 6);
      for (let i = 0; i <= 60; i++) { const a = a0 + (a1 - a0) * i / 60; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      line(ex, ey, cx + r * 0.42, footY, 6);
      line(cx + r * 0.42, footY, cx + r * 1.08, footY, 8);
      omegaPts = pts;
    }

    function sup(n) { return String(n).split('').map(d => SUP[+d]).join(''); }

    function strokeOmega(c, k, lw, color, alpha) {
      const n = Math.floor((omegaPts.length - 1) * k);
      if (n < 1) return;
      c.globalAlpha = alpha;
      c.strokeStyle = color;
      c.lineWidth = lw;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(omegaPts[0][0], omegaPts[0][1]);
      for (let i = 1; i <= n; i++) c.lineTo(omegaPts[i][0], omegaPts[i][1]);
      c.stroke();
      c.lineCap = 'butt';
      c.lineJoin = 'miter';
    }

    return {
      flashAt: T_IGNITE,
      flashColor: '#fff3d6',
      textAt: 10.5,
      autoCloseAt: 26,

      init(width, height) {
        layout(width, height);
        stars = [];
        for (let i = 0; i < 420; i++) {
          // Death times spread over the first act, more of them early
          stars.push({ x: Math.random() * width, y: Math.random() * height, s: 0.8 + Math.random() * 2, h: 190 + Math.random() * 60, die: 0.5 + Math.pow(Math.random(), 1.4) * 4.8, tw: Math.random() * 6 });
        }
        galaxies = [[0.22, 0.2, '170,150,255'], [0.78, 0.66, '120,200,255'], [0.3, 0.82, '255,170,210']].map(([fx, fy, col]) => ({ x: fx * width, y: fy * height, col, rot: Math.random() * 6, die: 2.4 + Math.random() * 1.2 }));
        holes = [];
        for (let i = 0; i < 5; i++) holes.push({ x: width * (0.15 + Math.random() * 0.7), y: height * (0.1 + Math.random() * 0.75), pop: T_HOLES + 0.2 + i * 0.32 + Math.random() * 0.15, r: 6 + Math.random() * 6 });
        sparks = [];
        buildOmega();
      },

      resize(width, height) { layout(width, height); buildOmega(); },

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#020104';
        c.fillRect(0, 0, width, height);
        c.save();

        // Very slow zoom toward the last star
        const zoom = 1 + ease.inCubic(prog(t, T_LAST, T_OUT)) * 0.6;
        c.translate(cx, cy);
        c.scale(zoom, zoom);
        c.translate(-cx, -cy);
        c.globalCompositeOperation = 'lighter';

        // ---- Galaxies fading out ----
        for (const g of galaxies) {
          const a = prog(t, 0, 0.6) * (1 - prog(t, g.die - 1.2, g.die));
          if (a <= 0) continue;
          glow(c, g.x, g.y, M * 0.28, g.col, 0.28 * a);
          // Two faint spiral arms
          c.strokeStyle = `rgb(${g.col})`;
          c.lineWidth = 1.2;
          c.globalAlpha = 0.35 * a;
          for (let arm = 0; arm < 2; arm++) {
            c.beginPath();
            for (let i = 0; i < 40; i++) {
              const r = i * M * 0.006, an = g.rot + t * 0.2 + arm * Math.PI + i * 0.18;
              const x = g.x + Math.cos(an) * r, y = g.y + Math.sin(an) * r * 0.6;
              if (i) c.lineTo(x, y); else c.moveTo(x, y);
            }
            c.stroke();
          }
        }

        // ---- Stars burning out (they redden as the universe ages) ----
        const age = prog(t, 0, T_LAST);
        for (const s of stars) {
          const d = t - s.die;
          if (d > 0.35) continue;
          const hue = s.h - age * 190; // blue-white -> orange -> red
          if (d > 0) {
            // A last little flare as it dies
            glow(c, s.x, s.y, 8 + d * 30, '255,190,150', (1 - d / 0.35) * 0.6);
            continue;
          }
          c.globalAlpha = (0.55 + 0.45 * Math.sin(t * 2 + s.tw)) * prog(t, 0, 0.5) * (1 - age * 0.4);
          c.fillStyle = `hsl(${(hue + 360) % 360},70%,${80 - age * 20}%)`;
          c.fillRect(s.x, s.y, s.s, s.s);
        }

        // ---- Black holes evaporating ----
        for (const h of holes) {
          const vis = prog(t, T_HOLES - 1.5, T_HOLES - 0.5);
          if (t > h.pop + 0.5 || vis <= 0) continue;
          if (t < h.pop) {
            const r = h.r * (1 - prog(t, T_HOLES, h.pop) * 0.7);
            glow(c, h.x, h.y, r * 3, '255,140,80', 0.35 * vis);
            c.globalCompositeOperation = 'source-over';
            c.globalAlpha = vis;
            c.fillStyle = '#000000';
            c.beginPath(); c.arc(h.x, h.y, r, 0, Math.PI * 2); c.fill();
            c.globalCompositeOperation = 'lighter';
          } else {
            const d = (t - h.pop) / 0.5;
            glow(c, h.x, h.y, 10 + d * 50, '255,230,200', 1 - d);
          }
        }

        // ---- The last star ----
        if (t < T_OUT + 0.3) {
          const vis = prog(t, 0.2, 0.8);
          // Flickers more and more as it dies
          const flick = t > T_LAST ? 0.6 + 0.4 * Math.sin(t * 13) * Math.sin(t * 7.3) : 1;
          const dying = 1 - prog(t, T_OUT - 0.15, T_OUT);
          const after = t > T_OUT ? 1 - prog(t, T_OUT, T_OUT + 0.3) : 0;
          const col = t < T_LAST ? '255,236,200' : '255,120,80';
          glow(c, cx, cy, (14 + prog(t, T_HOLES, T_LAST) * 30) * flick, col, vis * dying * 0.95);
          // A faint wide halo so the last star feels important
          if (t > T_HOLES) glow(c, cx, cy, M * 0.25 * flick, '255,110,70', 0.12 * prog(t, T_HOLES, T_LAST) * dying);
          c.globalAlpha = vis * dying;
          c.fillStyle = '#fff4e6';
          c.beginPath(); c.arc(cx, cy, 2.2 + prog(t, T_HOLES, T_LAST) * 1.8, 0, Math.PI * 2); c.fill();
          // Final tiny puff
          if (after > 0) glow(c, cx, cy, 40 * (1 - after), '255,120,80', after * 0.5);
        }

        c.restore();
        c.save();
        c.globalCompositeOperation = 'lighter';

        // ---- Ω drawn by a line of light ----
        if (t >= T_DRAW) {
          const k = ease.inOut(prog(t, T_DRAW, T_IGNITE));
          const lit = prog(t, T_IGNITE, T_IGNITE + 0.6);
          // Rays behind Ω after it ignites
          if (lit > 0) {
            glow(c, cx, cy + M * 0.05, M * 0.9, '255,200,120', 0.35 * lit);
            const rays = 16, rot = (t - T_IGNITE) * 0.12;
            for (let i = 0; i < rays; i++) {
              const a = rot + i / rays * Math.PI * 2;
              const g = c.createLinearGradient(cx, cy, cx + Math.cos(a) * M, cy + Math.sin(a) * M);
              g.addColorStop(0, `rgba(255,220,160,${0.22 * lit})`);
              g.addColorStop(1, 'rgba(255,220,160,0)');
              c.fillStyle = g;
              c.globalAlpha = 1;
              c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, M * 1.1, a - 0.05, a + 0.05); c.closePath(); c.fill();
            }
          }
          const pulse = 1 + 0.08 * Math.sin((t - T_IGNITE) * 3) * lit;
          strokeOmega(c, k, (10 + 10 * lit) * pulse, '#ffb35c', 0.25 + 0.2 * lit);
          strokeOmega(c, k, (4 + 3 * lit) * pulse, '#ffe2b0', 0.8);
          strokeOmega(c, k, 1.6 + 1.4 * lit, '#ffffff', 1);
          // The drawing head
          if (k < 1) {
            const p = omegaPts[Math.floor((omegaPts.length - 1) * k)];
            glow(c, p[0], p[1], 28, '255,240,210', 1);
          }
          // A new universe: sparks bursting out of Ω
          if (lit > 0 && sparks.length < 260) {
            for (let i = 0; i < 6; i++) {
              const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 380;
              sparks.push({ x: cx, y: cy + M * 0.05, vx: Math.cos(a) * v, vy: Math.sin(a) * v, h: Math.random() * 360 });
            }
          }
          for (const s of sparks) {
            s.x += s.vx * dt; s.y += s.vy * dt;
            s.vx *= 0.985; s.vy *= 0.985;
            c.globalAlpha = 0.8;
            c.fillStyle = `hsl(${s.h},80%,80%)`;
            c.fillRect(s.x, s.y, 2, 2);
          }
        }

        // ---- Year counter ----
        c.globalCompositeOperation = 'source-over';
        if (t > 0.3 && t < T_DRAW) {
          let label;
          if (t < T_OUT) {
            const exp = Math.round(10 + Math.pow(prog(t, 0.3, T_OUT - 0.4), 1.6) * 90);
            label = `year 10${sup(exp)}`;
          } else label = '∞';
          c.globalAlpha = prog(t, 0.3, 0.8) * (1 - prog(t, T_DRAW - 0.4, T_DRAW)) * 0.85;
          c.font = t < T_OUT ? '18px monospace' : 'bold 30px monospace';
          c.textAlign = 'center';
          c.fillStyle = t < T_OUT ? '#c9c2d8' : '#ffffff';
          c.fillText(label, cx, height * 0.8);
          c.textAlign = 'start';
        }

        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  // =====================================================================
  // Scene: Shadow: Monarch (mutation, 1 in 1,200,000,000, ~30 s, 3 parts)
  // Part 1 "The System" (0-10 s)
  //   0.0  a torch-lit stone dungeon fades in; the camera creeps forward
  //        past pillars toward a ring of giant statues; a lone figure stands
  //   2.0  a blue system window opens: "You have been chosen. Accept?"
  //   4.6  YES is pressed; the window closes
  //   5.6  the statues' eyes light up red one by one, torches gutter,
  //        the floor cracks open around the figure
  //   7.6  the window returns, glitching from blue to purple: "JOB CHANGE"
  //   9.6  torches die, only purple light from the cracks remains
  // Part 2 "Arise" (10-20 s)
  //  10.4  shadow ink spreads from under the figure, who raises an arm
  //  11.4  ARISE slams onto the screen
  //  12.0  the first soldier rises; the camera pulls back as the whole army rises
  //  16.2  two elites rise: a horned knight and a winged beast
  //  18.0  a wave of flaring eyes sweeps through the ranks
  // Part 3 "Monarch" (20-30 s)
  //  20.0  the camera whips up to a hooded Monarch on a throne of shadows before a huge moon
  //  22.0  the Monarch's eyes ignite, trailing blue fire
  //  23.0  the army kneels in a wave rolling out from the throne
  //  24.4  window: "Title acquired: SHADOW MONARCH", level racing to MAX
  //  27.5  a crown sigil is drawn in the sky; purple lightning starts striking
  //  28.4  the crown ignites (flash, shockwave), rune rings turn; title at 29.6
  // =====================================================================
  SCENES.shadow_monarch = () => {
    const P1 = { WIN: 2.0, YES: 4.6, CLOSE: 5.0, EYES: 5.6, JOB: 7.6, DARK: 9.6, END: 10 };
    const BLUE = '90,200,255', PURPLE = '170,90,255';
    const WALL_Z = 9, FIG_Z = 3.6;
    let W, H, cx, hor, M, F;
    let pillars = [], statues = [], cracks = [], embers = [];

    function layout(width, height) { W = width; H = height; cx = width / 2; hor = height * 0.45; M = Math.min(width, height); F = M * 0.9; }

    // World -> screen. Eye height 1 above the floor; y is height above the floor.
    let eye = 1;   // camera height above the floor (part 2 raises it)
    function P(x, y, z) { return [cx + x * F / z, hor + (eye - y) * F / z]; }

    function buildWorld() {
      pillars = [];
      for (let i = 0; i < 4; i++) for (const side of [-1, 1]) pillars.push({ x: side * 2.4, z: 2.2 + i * 1.7, side, ph: Math.random() * 6 });
      // Giant seated statues along the back wall (generic blocky silhouettes)
      statues = [[-3.6, 3.6], [-1.9, 4.3], [0, 5.6], [1.9, 4.3], [3.6, 3.6]].map(([x, h], i) => ({ x, h, eyeAt: P1.EYES + [0.3, 0.6, 1.5, 0.9, 1.2][i] }));
      // Floor cracks: random walks on the floor around the figure
      cracks = [];
      for (let i = 0; i < 10; i++) {
        let x = 0, z = FIG_Z, a = i / 10 * Math.PI * 2;
        const pts = [[x, z]];
        for (let k = 0; k < 14; k++) {
          a += (Math.random() - 0.5) * 0.8;
          x += Math.cos(a) * 0.2; z += Math.sin(a) * 0.12;
          // Stay near the figure so no crack stretches toward the camera
          if (z < FIG_Z - 0.5 || z > FIG_Z + 1.6) break;
          pts.push([x, z]);
        }
        cracks.push({ pts, start: Math.random() * 0.3 });
      }
      embers = [];
    }

    // Camera creeps forward through part 1
    function camZ(t) { return ease.outCubic(prog(t, 0, P1.END)) * 1.6; }

    // Torch brightness: flickers, gutters when the eyes wake, dies at the end
    function torch(t, ph) {
      const flick = 0.8 + 0.2 * Math.sin(t * 11 + ph) * Math.sin(t * 7.3 + ph * 2);
      const gutter = t > P1.EYES ? 0.55 + 0.45 * Math.abs(Math.sin(t * 23 + ph)) : 1;
      return flick * gutter * (1 - prog(t, P1.DARK - 0.4, P1.DARK)) * prog(t, 0.2, 1.2);
    }

    function drawDungeon(c, t, dt) {
      const cz = camZ(t);
      const light = prog(t, 0, 1.2) * (1 - prog(t, P1.DARK - 0.4, P1.DARK) * 0.85);
      const zWall = WALL_Z - cz;

      // Back wall
      const [wl, wt] = P(-6, 7, zWall), [wr, wb] = P(6, 0, zWall);
      c.globalAlpha = light;
      c.fillStyle = '#1c1924';
      c.fillRect(wl, wt, wr - wl, wb - wt);
      // Wall blocks
      c.strokeStyle = 'rgba(0,0,0,0.5)';
      c.lineWidth = 1;
      for (let y = 0.6; y < 7; y += 0.6) {
        const [, sy] = P(0, y, zWall);
        c.beginPath(); c.moveTo(wl, sy); c.lineTo(wr, sy); c.stroke();
      }

      // Floor: dark stone with tile lines converging to the horizon
      const [, fy] = P(0, 0, zWall);
      const g = c.createLinearGradient(0, fy, 0, H);
      g.addColorStop(0, '#0e0c12');
      g.addColorStop(1, '#1d1922');
      c.fillStyle = g;
      c.fillRect(0, fy, W, H - fy);
      c.strokeStyle = 'rgba(0,0,0,0.55)';
      for (let x = -6; x <= 6; x++) {
        const [x0, y0] = P(x, 0, 0.6), [x1, y1] = P(x, 0, zWall);
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
      }
      for (let z = Math.ceil(cz); z < WALL_Z; z++) {
        const zz = z - cz;
        if (zz < 0.6) continue;
        const [x0, y0] = P(-6, 0, zz), [x1] = P(6, 0, zz);
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y0); c.stroke();
      }

      // Statues against the back wall
      for (const s of statues) {
        const z = zWall - 0.3, h = s.h;
        const q = (x, y) => P(s.x + x, y, z);
        c.fillStyle = '#2b2633';
        c.beginPath();
        // Base, seated body, shoulders, head
        const pts = [[-0.7, 0], [-0.7, 0.35], [-0.55, 0.35], [-0.55, h * 0.55], [-0.45, h * 0.78], [-0.18, h * 0.8], [-0.18, h * 0.84],
          [-0.16, h * 0.96], [0.16, h * 0.96], [0.18, h * 0.84], [0.18, h * 0.8], [0.45, h * 0.78], [0.55, h * 0.55], [0.55, 0.35], [0.7, 0.35], [0.7, 0]];
        pts.forEach(([x, y], i) => { const [px, py] = q(x, y); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
        c.closePath();
        c.fill();
        // Torch light catching the statue edges
        c.strokeStyle = 'rgba(255,150,80,0.2)';
        c.stroke();
        // Eyes wake up
        if (t >= s.eyeAt) {
          const k = prog(t, s.eyeAt, s.eyeAt + 0.25);
          c.globalCompositeOperation = 'lighter';
          for (const ex of [-0.07, 0.07]) {
            const [px, py] = q(ex, h * 0.9);
            glow(c, px, py, (s.x === 0 ? 14 : 9) * (1 + 0.3 * Math.sin(t * 8)), '255,40,40', k);
          }
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = light;
        }
      }

      // Floor cracks with purple light seeping out
      if (t > P1.EYES + 0.4) {
        const k = prog(t, P1.EYES + 0.4, P1.JOB + 1);
        const seep = prog(t, P1.JOB, P1.END);
        c.globalAlpha = 1;
        c.lineCap = 'round';
        for (const [lw, col, al] of [[5, PURPLE, 0.35 * seep], [1.5, '230,200,255', 0.5 + 0.5 * seep]]) {
          c.strokeStyle = `rgba(${col},${al})`;
          c.lineWidth = lw;
          for (const cr of cracks) {
            const local = clamp((k - cr.start) / (1 - cr.start), 0, 1);
            const n = Math.floor((cr.pts.length - 1) * local);
            if (n < 1) continue;
            c.beginPath();
            cr.pts.slice(0, n + 1).forEach(([x, z], i) => { const [px, py] = P(x, 0, z - cz); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
            c.stroke();
          }
        }
        c.lineCap = 'butt';
        if (seep > 0) {
          c.globalCompositeOperation = 'lighter';
          const [px, py] = P(0, 0, FIG_Z - cz);
          glow(c, px, py, M * (0.3 + seep * 0.4), PURPLE, 0.35 * seep);
          c.globalCompositeOperation = 'source-over';
        }
      }

      // Pillars, far to near, each with a torch on its inner face
      c.globalAlpha = light;
      const sorted = pillars.filter(p => p.z - cz > 0.5).sort((a, b) => b.z - a.z);
      for (const p of sorted) {
        const z = p.z - cz;
        const [x0, y0] = P(p.x - 0.35, 7, z), [x1, y1] = P(p.x + 0.35, 0, z);
        c.fillStyle = '#1a1720';
        c.fillRect(x0, y0, x1 - x0, y1 - y0);
        // Inner edge highlight from the torches
        c.fillStyle = 'rgba(255,140,60,0.08)';
        const ex = p.side < 0 ? x1 - (x1 - x0) * 0.25 : x0;
        c.fillRect(ex, y0, (x1 - x0) * 0.25, y1 - y0);
        // Torch
        const b = torch(t, p.ph);
        if (b > 0.02) {
          const [tx, ty] = P(p.x - p.side * 0.42, 2.2, z);
          const s = F / z;
          c.globalCompositeOperation = 'lighter';
          glow(c, tx, ty, s * 1.2 * b, '255,140,60', 0.45 * b);
          // Warm pool of light on the floor below the torch
          const [lx, ly] = P(p.x - p.side * 0.9, 0, z);
          glow(c, lx, ly, s * 0.9 * b, '255,120,50', 0.18 * b);
          glow(c, tx, ty - s * 0.08, s * 0.18 * b, '255,220,150', 0.9 * b);
          c.globalCompositeOperation = 'source-over';
          c.globalAlpha = light;
          if (Math.random() < dt * 6 * b) embers.push({ x: tx, y: ty, vx: (Math.random() - 0.5) * 20, vy: -30 - Math.random() * 40, life: 0 });
        }
      }

      // Rising embers
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = '#ffb070';
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.life += dt;
        if (e.life > 1.2) { embers.splice(i, 1); continue; }
        e.x += e.vx * dt; e.y += e.vy * dt;
        c.globalAlpha = (1 - e.life / 1.2) * 0.8;
        c.fillRect(e.x, e.y, 1.5, 1.5);
      }
      c.globalCompositeOperation = 'source-over';

      // The lone figure standing in the middle, back to the camera
      drawFigure(c, cz, prog(t, 0.6, 1.6), t > P1.JOB ? 0.6 * prog(t, P1.JOB, P1.END) : 0, 0);

      // Vignette
      const v = c.createRadialGradient(cx, H * 0.5, M * 0.3, cx, H * 0.5, Math.hypot(W, H) * 0.6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.8)');
      c.fillStyle = v;
      c.fillRect(0, 0, W, H);
    }

    // The lone figure (back to the camera). rim = purple outline strength, arm = 0..1 raising the right arm
    function drawFigure(c, cz, alpha, rim, arm) {
      const [fx, fyy] = P(0, 0, FIG_Z - cz);
      const s = F / (FIG_Z - cz);
      c.globalAlpha = alpha;
      c.fillStyle = '#050407';
      c.beginPath();
      c.ellipse(fx, fyy - s * 0.92, s * 0.07, s * 0.09, 0, 0, Math.PI * 2);   // head
      c.fill();
      c.beginPath();
      c.moveTo(fx - s * 0.13, fyy - s * 0.8);
      c.lineTo(fx + s * 0.13, fyy - s * 0.8);
      c.lineTo(fx + s * 0.11, fyy - s * 0.42);
      c.lineTo(fx + s * 0.08, fyy);
      c.lineTo(fx + s * 0.02, fyy);
      c.lineTo(fx, fyy - s * 0.38);
      c.lineTo(fx - s * 0.02, fyy);
      c.lineTo(fx - s * 0.08, fyy);
      c.lineTo(fx - s * 0.11, fyy - s * 0.42);
      c.closePath();
      c.fill();
      if (rim > 0) {
        c.strokeStyle = `rgba(${PURPLE},${rim})`;
        c.lineWidth = 1.2;
        c.stroke();
      }
      // Right arm swinging up and out
      if (arm > 0) {
        const a = Math.PI * 0.5 - arm * Math.PI * 0.72;   // from hanging down to raised up-right
        const x0 = fx + s * 0.12, y0 = fyy - s * 0.76;
        c.strokeStyle = '#050407';
        c.lineCap = 'round';
        c.lineWidth = s * 0.06;
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + Math.cos(a) * s * 0.42, y0 + Math.sin(a) * s * 0.42); c.stroke();
        c.strokeStyle = `rgba(${PURPLE},${rim})`;
        c.lineWidth = 1.2;
        c.stroke();
        c.lineCap = 'butt';
        // Purple energy in the raised hand
        c.globalCompositeOperation = 'lighter';
        glow(c, x0 + Math.cos(a) * s * 0.44, y0 + Math.sin(a) * s * 0.44, s * 0.12, PURPLE, arm * alpha);
        c.globalCompositeOperation = 'source-over';
      }
      c.globalAlpha = 1;
    }

    // Rounded holographic window. k = open amount (0..1), col = 'r,g,b'
    function windowBox(c, k, col, lines, yes, t, yc = H * 0.76) {
      const w = Math.min(W * 0.86, 340), h = 150 + (yes != null ? 44 : 0);
      // Sits in the lower part of the screen by default, below the figure
      const x = cx - w / 2, y = yc - h / 2;
      const hh = h * ease.outCubic(k);
      if (hh < 2) return;
      c.save();
      c.beginPath();
      c.rect(x - 4, y + (h - hh) / 2 - 4, w + 8, hh + 8);
      c.clip();
      c.globalAlpha = 1;
      c.fillStyle = 'rgba(6,14,30,0.82)';
      c.fillRect(x, y, w, h);
      // Faint scanlines inside
      c.fillStyle = `rgba(${col},0.05)`;
      for (let sy = y + ((t * 40) % 4); sy < y + h; sy += 4) c.fillRect(x, sy, w, 1);
      // Glowing border with corner brackets
      c.strokeStyle = `rgba(${col},0.25)`;
      c.lineWidth = 6;
      c.strokeRect(x, y, w, h);
      c.strokeStyle = `rgb(${col})`;
      c.lineWidth = 1.5;
      c.strokeRect(x, y, w, h);
      c.lineWidth = 3;
      const L = 16;
      [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(([px, py, sx, sy]) => {
        c.beginPath(); c.moveTo(px + sx * L, py); c.lineTo(px, py); c.lineTo(px, py + sy * L); c.stroke();
      });
      // Header
      c.fillStyle = `rgb(${col})`;
      c.font = 'bold 13px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText('◆  NOTIFICATION  ◆', cx, y + 26);
      c.fillStyle = `rgba(${col},0.4)`;
      c.fillRect(x + 20, y + 36, w - 40, 1);
      // Body lines (typed)
      c.font = '15px system-ui, sans-serif';
      lines.forEach(([text, chars, bold], i) => {
        c.font = `${bold ? 'bold ' : ''}15px system-ui, sans-serif`;
        c.fillStyle = bold ? '#ffffff' : '#d6e6f5';
        c.fillText(text.slice(0, chars), cx, y + 66 + i * 26);
      });
      // YES / NO buttons
      if (yes != null) {
        const bw = 86, bh = 30, by = y + h - 46;
        [['YES', cx - bw - 10, yes], ['NO', cx + 10, 0]].forEach(([label, bx, press]) => {
          c.fillStyle = press > 0 ? `rgba(${col},${0.25 + 0.6 * press})` : 'rgba(255,255,255,0.04)';
          c.fillRect(bx, by, bw, bh);
          c.strokeStyle = `rgba(${col},0.8)`;
          c.lineWidth = 1;
          c.strokeRect(bx, by, bw, bh);
          c.fillStyle = '#ffffff';
          c.font = 'bold 14px system-ui, sans-serif';
          c.fillText(label, bx + bw / 2, by + 20);
        });
      }
      c.textAlign = 'start';
      c.restore();
    }

    // Copy horizontal strips of the canvas sideways (digital glitch)
    function sliceGlitch(c, amount, y0, y1) {
      const k = c.canvas.width / W;
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      for (let i = 0; i < 4; i++) {
        const sy = (y0 + Math.random() * (y1 - y0)) * k, sh = (4 + Math.random() * 14) * k;
        const dx = (Math.random() - 0.5) * amount * k;
        c.drawImage(c.canvas, 0, sy, c.canvas.width, sh, dx, sy, c.canvas.width, sh);
      }
      c.restore();
    }

    function part1(c, t, dt) {
      drawDungeon(c, t, dt);

      // First window: chosen / accept
      if (t >= P1.WIN && t < P1.CLOSE + 0.3) {
        const open = prog(t, P1.WIN, P1.WIN + 0.35) * (1 - prog(t, P1.CLOSE, P1.CLOSE + 0.3));
        const typed = s => Math.floor((t - P1.WIN - 0.4) / 0.045 - s);
        const l1 = 'You have been chosen.', l2 = 'Will you accept?';
        const press = t >= P1.YES ? 1 - prog(t, P1.YES + 0.15, P1.CLOSE) * 0.5 : 0;
        windowBox(c, open, BLUE, [[l1, typed(0), true], [l2, typed(l1.length + 8), false]], press, t);
        // A tap ripple on YES
        if (t >= P1.YES && t < P1.YES + 0.5) {
          const d = (t - P1.YES) / 0.5;
          const w = Math.min(W * 0.86, 340);
          c.globalAlpha = 1 - d;
          c.strokeStyle = '#ffffff';
          c.lineWidth = 2;
          c.beginPath();
          c.arc(cx - 53, H * 0.76 + 97 - 46 + 15, 6 + d * 30, 0, Math.PI * 2);
          c.stroke();
          void w;
        }
      }

      // Second window: job change, glitching blue -> purple
      if (t >= P1.JOB && t < P1.END) {
        const open = prog(t, P1.JOB, P1.JOB + 0.3) * (1 - prog(t, P1.END - 0.25, P1.END));
        const mix = prog(t, P1.JOB + 0.3, P1.JOB + 1.4);
        // Flicker between blue and purple while it turns
        const col = mix < 1 && Math.random() < 0.5 ? BLUE : PURPLE;
        const dots = '.'.repeat(1 + Math.floor(t * 3) % 3);
        const pct = Math.floor(prog(t, P1.JOB + 0.4, P1.DARK) * 100);
        windowBox(c, open, mix > 0.05 ? col : BLUE, [['JOB CHANGE' + dots, 99, true], [`progress  ${pct}%`, 99, false], ['class: ??????', 99, false]], null, t);
        if (open > 0.05) sliceGlitch(c, 10 + prog(t, P1.JOB, P1.END) * 40, H * 0.6, H * 0.92);
      }
    }

    // ---------------- Part 2: "Arise" (10-20 s) ----------------
    const P2 = { ARM: 10.6, INK: 10.4, ARISE: 11.4, FIRST: 12.0, PULL: 12.5, ELITE1: 16.2, ELITE2: 16.8, WAVE: 18.0, END: 20 };
    let soldiers = [], smoke = [];

    // Soldier silhouettes in local units (x across, y up), height 1
    const SHAPE_SOLDIER = [[-0.1, 0], [-0.12, 0.45], [-0.15, 0.55], [-0.22, 0.78], [-0.1, 0.83], [-0.09, 0.97], [0, 1.02], [0.09, 0.97], [0.1, 0.83], [0.22, 0.78], [0.15, 0.55], [0.12, 0.45], [0.1, 0], [0.02, 0], [0, 0.4], [-0.02, 0]];
    // Big knight: horned helm, wide pauldrons, cape flaring to the ground
    const SHAPE_KNIGHT = [[-0.32, 0], [-0.2, 0.5], [-0.3, 0.78], [-0.16, 0.84], [-0.13, 0.86], [-0.22, 1.08], [-0.08, 0.95], [0, 0.99], [0.08, 0.95], [0.22, 1.08], [0.13, 0.86], [0.16, 0.84], [0.3, 0.78], [0.2, 0.5], [0.32, 0]];
    // Winged beast: hunched body, jagged wings spread wide
    const SHAPE_BEAST = [[-0.12, 0], [-0.16, 0.4], [-0.3, 0.6], [-0.75, 1.0], [-0.6, 0.78], [-0.68, 0.72], [-0.5, 0.62], [-0.55, 0.52], [-0.2, 0.62], [-0.08, 0.8], [-0.05, 0.88], [0, 0.85], [0.05, 0.88], [0.08, 0.8], [0.2, 0.62], [0.55, 0.52], [0.5, 0.62], [0.68, 0.72], [0.6, 0.78], [0.75, 1.0], [0.3, 0.6], [0.16, 0.4], [0.12, 0]];

    function buildArmy() {
      soldiers = [];
      // First one rises alone right behind the figure
      soldiers.push({ x: 0.0, z: FIG_Z + 1.4, h: 1.1, shape: SHAPE_SOLDIER, rise: P2.FIRST, spear: false, eye: 0.06, row: 0 });
      for (let r = 0; r < 11; r++) {
        const z = FIG_Z + 1.4 + r * 1.25;
        const n = 7 + r * 3, spread = 2.6 + r * 1.2;
        for (let i = 0; i < n; i++) {
          const x = -spread + (i + 0.5) / n * spread * 2 + (Math.random() - 0.5) * 0.4;
          soldiers.push({ x, z: z + (Math.random() - 0.5) * 0.5, h: 1.0 + Math.random() * 0.2, shape: SHAPE_SOLDIER, rise: P2.FIRST + 0.6 + r * 0.3 + Math.random() * 0.5, spear: Math.random() < 0.4, eye: 0.06, row: r + 1 });
        }
      }
      // Closer ranks on both sides of the figure (they fill the lower screen)
      for (let r = 0; r < 3; r++) {
        for (const side of [-1, 1]) {
          for (let i = 0; i < 3; i++) {
            const x = side * (2.0 + r * 0.5 + i * 0.8 + Math.random() * 0.2);
            soldiers.push({ x, z: FIG_Z - 0.2 - r * 0.8, h: 1.0 + Math.random() * 0.15, shape: SHAPE_SOLDIER, rise: P2.FIRST + 1.2 + r * 0.35 + Math.random() * 0.4, spear: Math.random() < 0.5, eye: 0.06, row: 0 });
          }
        }
      }
      // The two elites flank the figure
      soldiers.push({ x: -1.1, z: FIG_Z + 0.5, h: 1.7, shape: SHAPE_KNIGHT, rise: P2.ELITE1, sword: true, eye: 0.07, row: 0, elite: true });
      soldiers.push({ x: 1.2, z: FIG_Z + 0.5, h: 1.4, shape: SHAPE_BEAST, rise: P2.ELITE2, eye: 0.05, row: 0, elite: true });
      soldiers.sort((a, b) => b.z - a.z);
      smoke = [];
    }

    // Camera for part 2: pulls back and rises to show the army
    function cam2(t) {
      const k = ease.inOut(prog(t, P2.PULL, 17.2));
      return { cz: 1.6 - k * 2.0, eye: 1 + k * 1.6, hor: H * (0.45 - k * 0.24) };
    }

    function drawSoldier(c, s, t, cz, dt) {
      const k = ease.outCubic(prog(t, s.rise, s.rise + (s.elite ? 1.0 : 0.7)));
      if (k <= 0) return;
      const z = s.z - cz;
      if (z < 0.4) return;
      // Skip soldiers that are off-screen to the sides
      const sx = cx + s.x * F / z, half = s.h * F / z;
      if (sx < -half || sx > W + half) return;
      const sink = (1 - k) * s.h;
      const fog = clamp(1 - (z - 6) / 22, 0.25, 1);
      const q = (lx, ly) => P(s.x + lx * s.h, Math.max(0, ly * s.h - sink), z);
      c.globalAlpha = fog;
      c.fillStyle = '#0a0610';
      c.beginPath();
      s.shape.forEach(([lx, ly], i) => { const [px, py] = q(lx, ly); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
      c.closePath();
      c.fill();
      // Purple rim (skipped far back where it would be sub-pixel anyway)
      if (z < 11 || s.elite) {
        c.strokeStyle = `rgba(${PURPLE},${(s.elite ? 0.7 : 0.35) * fog})`;
        c.lineWidth = s.elite ? 1.6 : 1;
        c.stroke();
      }
      // Weapons
      if (s.spear || s.sword) {
        const [ax, ay] = s.sword ? q(0.36, 0) : q(0.26, 0.15);
        const [bx, by] = s.sword ? q(0.36, 0.9) : q(0.26, 1.35);
        c.strokeStyle = s.sword ? `rgba(200,170,255,${0.8 * fog})` : `rgba(${PURPLE},${0.45 * fog})`;
        c.lineWidth = s.sword ? 3 : 1.2;
        c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      }
      // Eyes: open once risen, flare in the wave at the end
      const open = prog(t, s.rise + 0.4, s.rise + 0.7);
      const wave = Math.max(0, 1 - Math.abs((t - P2.WAVE) * 6 - s.row) / 2);
      if (open > 0 && sink < s.h * 0.1) {
        const sc = F / z;
        c.globalCompositeOperation = 'lighter';
        for (const ex of [-s.eye, s.eye]) {
          const [px, py] = q(ex / s.h, 0.92);
          if (s.elite || z < 5) {
            glow(c, px, py, sc * (s.elite ? 0.09 : 0.05) * (1 + wave), s.elite ? '200,120,255' : '120,140,255', open * fog * (0.8 + wave));
          } else {
            // Rank and file: cheap bright dots (hundreds of them)
            const d = Math.max(1.2, sc * 0.025) * (1 + wave);
            c.globalAlpha = open * fog;
            c.fillStyle = wave > 0.3 ? '#d9d0ff' : '#8f9bff';
            c.fillRect(px - d / 2, py - d / 2, d, d);
          }
        }
        // Purple aura flames on the elites
        if (s.elite) {
          const [px, py] = q(0, 0.5);
          glow(c, px, py, sc * s.h * 0.45 * (0.9 + 0.1 * Math.sin(t * 9)), PURPLE, 0.14 * open);
        }
        c.globalCompositeOperation = 'source-over';
      }
      // Shadow smoke pouring off while it rises
      if (k < 1 && Math.random() < dt * (s.elite ? 40 : 6) && smoke.length < 110) {
        const [px, py] = q((Math.random() - 0.5) * 0.4, 0);
        smoke.push({ x: px, y: py, vx: (Math.random() - 0.5) * 20, vy: -20 - Math.random() * 40, life: 0, s: (F / z) * (0.08 + Math.random() * 0.12) * (s.elite ? 2 : 1) });
      }
    }

    // Ink pool spreading over the floor from beneath the figure
    function drawInk(c, t, cz) {
      const r = ease.inCubic(prog(t, P2.INK, 14.2)) * 40 + prog(t, P2.INK, P2.INK + 0.6) * 0.8;
      if (r <= 0) return;
      c.globalAlpha = 1;
      c.beginPath();
      let first = true;
      for (let i = 0; i <= 64; i++) {
        const a = i / 64 * Math.PI * 2;
        const rr = r * (1 + 0.07 * Math.sin(a * 5 + t * 3) + 0.04 * Math.sin(a * 11 - t * 4));
        const z = Math.max(0.5, FIG_Z + Math.sin(a) * rr - cz);
        const [px, py] = P(Math.cos(a) * rr, 0, z);
        if (first) { c.moveTo(px, py); first = false; } else c.lineTo(px, py);
      }
      c.closePath();
      c.fillStyle = '#060309';
      c.fill();
      c.strokeStyle = `rgba(${PURPLE},0.8)`;
      c.lineWidth = 2;
      c.stroke();
      c.globalCompositeOperation = 'lighter';
      const [px, py] = P(0, 0, FIG_Z - cz);
      glow(c, px, py, M * 0.5, PURPLE, 0.25 * (1 - prog(t, 14, 16) * 0.5));
      c.globalCompositeOperation = 'source-over';
    }

    function drawArise(c, t) {
      const d = t - P2.ARISE;
      if (d < 0 || d > 2.3) return;
      const slam = ease.outCubic(clamp(d / 0.18, 0, 1));
      const sc = 2.4 - slam * 1.4;
      const a = Math.min(1, d / 0.08) * (1 - prog(t, P2.ARISE + 1.7, P2.ARISE + 2.3));
      const y = H * 0.2;
      const size = Math.min(72, W * 0.17);
      c.save();
      c.translate(cx, y);
      c.scale(sc, sc);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `900 ${size}px system-ui, sans-serif`;
      try { c.letterSpacing = `${Math.round(size * 0.12)}px`; } catch (e) {}
      c.globalAlpha = a * 0.5;
      c.strokeStyle = `rgb(${PURPLE})`;
      c.lineWidth = 10;
      c.strokeText('ARISE', 0, 0);
      c.globalAlpha = a;
      c.fillStyle = '#f4ecff';
      c.fillText('ARISE', 0, 0);
      try { c.letterSpacing = '0px'; } catch (e) {}
      c.restore();
      // Shockwave from the word
      if (d < 0.7) {
        const k = d / 0.7;
        c.globalCompositeOperation = 'lighter';
        glow(c, cx, y, size * (2 + k * 4), PURPLE, 0.7 * (1 - k));
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = (1 - k) * 0.7;
        c.strokeStyle = '#e6d6ff';
        c.lineWidth = 2;
        c.beginPath();
        c.ellipse(cx, y, size * 2.6 + k * W, size * 0.9 + k * W * 0.35, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }

    function part2(c, t, dt) {
      const { cz, eye: e, hor: h2 } = cam2(t);
      eye = 1;
      hor = H * 0.45;
      // The dungeon fades away (frozen at the end of part 1)
      // (gone before ARISE so the old scene isn't drawn underneath for long)
      const gone = prog(t, P1.END + 0.2, P2.ARISE - 0.1);
      if (gone < 1) {
        part1(c, P1.END - 0.001, 0);
        c.globalAlpha = gone;
        c.fillStyle = '#030205';
        c.fillRect(0, 0, W, H);
      }
      eye = e;
      hor = h2;
      // Endless dark plain with purple fog at the horizon
      if (gone > 0) {
        c.globalAlpha = gone;
        const sky = c.createLinearGradient(0, 0, 0, hor);
        sky.addColorStop(0, '#030205');
        sky.addColorStop(1, '#1a0d2a');
        c.fillStyle = sky;
        c.fillRect(0, 0, W, hor);
        const ground = c.createLinearGradient(0, hor, 0, H);
        ground.addColorStop(0, '#120a1c');
        ground.addColorStop(1, '#050308');
        c.fillStyle = ground;
        c.fillRect(0, hor, W, H - hor);
        c.globalCompositeOperation = 'lighter';
        glow(c, cx, hor, W * 0.9, PURPLE, 0.25 * gone);
        c.globalCompositeOperation = 'source-over';
      }
      drawInk(c, t, cz);

      // Soldiers behind the figure (far to near), then the figure, then anyone in front
      for (const s of soldiers) if (s.z > FIG_Z) drawSoldier(c, s, t, cz, dt);
      drawFigure(c, cz, 1, 0.6 + 0.3 * Math.sin(t * 4), ease.outCubic(prog(t, P2.ARM, P2.ARISE)) * (1 - prog(t, 15.5, 16.5) * 0.6));
      for (const s of soldiers) if (s.z <= FIG_Z) drawSoldier(c, s, t, cz, dt);

      // Smoke
      c.globalCompositeOperation = 'source-over';
      for (let i = smoke.length - 1; i >= 0; i--) {
        const p = smoke[i];
        p.life += dt;
        if (p.life > 1.4) { smoke.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        c.globalAlpha = (1 - p.life / 1.4) * 0.3;
        c.fillStyle = p.life < 0.3 ? '#3a1d5c' : '#120a1e';
        c.beginPath(); c.arc(p.x, p.y, p.s * (1 + p.life), 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;

      // Low shadow mist rolling over the ground in the foreground
      const mist = prog(t, P2.PULL, 15);
      if (mist > 0) {
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) glow(c, W * (0.2 + i * 0.3) + Math.sin(t * 0.7 + i * 2) * 30, H * 0.82, W * 0.55, '90,40,150', 0.16 * mist);
        c.globalCompositeOperation = 'source-over';
      }
      drawArise(c, t);

      // Vignette
      const v = c.createRadialGradient(cx, H * 0.5, M * 0.35, cx, H * 0.5, Math.hypot(W, H) * 0.6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.75)');
      c.fillStyle = v;
      c.fillRect(0, 0, W, H);
    }

    // ---------------- Part 3: "Monarch" (20-30 s) ----------------
    const P3 = { START: 20, SETTLE: 20.8, EYES: 22.0, KNEEL: 23.0, WIN: 24.4, WIN_END: 27.3, CROWN: 27.5, BURST: 28.4, END: 30 };
    let ranks = [], eyeFire = [], bolts = [], boltTimer = 0, motes3 = [];

    function buildRanks() {
      // Rows of soldiers (seen from behind) between the camera and the throne. r = 0 is nearest the throne.
      ranks = [];
      for (let r = 0; r < 7; r++) {
        const f = r / 6;
        const y = H * (0.63 + f * 0.42), h = M * (0.07 + f * 0.2);
        const n = 7 + r, spread = W * (0.42 + f * 0.25);
        for (let i = 0; i < n; i++) {
          const x = cx - spread + (i + 0.5) / n * spread * 2 + (Math.random() - 0.5) * h * 0.3;
          // Keep a clear aisle up to the throne
          if (Math.abs(x - cx) < h * 0.45) continue;
          ranks.push({ x, y: y + (Math.random() - 0.5) * h * 0.1, h, r });
        }
      }
      ranks.sort((a, b) => a.y - b.y);
      eyeFire = []; bolts = []; motes3 = [];
      for (let i = 0; i < 60; i++) motes3.push({ x: Math.random() * W, y: Math.random() * H, v: 10 + Math.random() * 30, s: 1 + Math.random() * 1.5 });
    }

    // Jagged lightning polyline from (x0,y0) to (x1,y1)
    function makeBolt(x0, y0, x1, y1) {
      const pts = [[x0, y0]], n = 12;
      for (let i = 1; i < n; i++) {
        const k = i / n;
        pts.push([x0 + (x1 - x0) * k + (Math.random() - 0.5) * W * 0.12, y0 + (y1 - y0) * k + (Math.random() - 0.5) * 10]);
      }
      pts.push([x1, y1]);
      return { pts, life: 0 };
    }

    // Throne of shadows with the seated, hooded Monarch on it
    function drawThrone(c, t) {
      const base = H * 0.6, tw = W * 0.5, th = H * 0.36;
      // Throne: jagged spires of shadow
      const spires = [[-0.5, 0], [-0.5, -0.45], [-0.44, -0.62], [-0.38, -0.48], [-0.3, -0.85], [-0.22, -0.6], [-0.12, -1.0], [0, -0.82], [0.12, -1.0], [0.22, -0.6], [0.3, -0.85], [0.38, -0.48], [0.44, -0.62], [0.5, -0.45], [0.5, 0]];
      c.fillStyle = '#07040b';
      c.beginPath();
      spires.forEach(([x, y], i) => { const px = cx + x * tw, py = base + y * th; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
      c.closePath();
      c.fill();
      c.strokeStyle = `rgba(${PURPLE},0.55)`;
      c.lineWidth = 1.5;
      c.stroke();
      // Steps below the throne
      for (let i = 0; i < 3; i++) {
        const w = tw * (0.6 + i * 0.2), y = base + i * H * 0.012;
        c.fillStyle = '#0b0711';
        c.fillRect(cx - w / 2, y, w, H * 0.012);
        c.fillStyle = `rgba(${PURPLE},0.35)`;
        c.fillRect(cx - w / 2, y, w, 1);
      }

      // The Monarch: hood, broad shoulders, cloak billowing out over the throne
      const s = M * 0.5;
      const hx = cx, hy = base - s * 0.86;
      const bil = t => Math.sin(t * 2.2) * s * 0.03;
      c.fillStyle = '#020104';
      c.beginPath();
      c.moveTo(hx - s * 0.08, hy - s * 0.1);
      c.quadraticCurveTo(hx, hy - s * 0.2, hx + s * 0.08, hy - s * 0.1);   // hood peak
      c.lineTo(hx + s * 0.12, hy + s * 0.08);
      c.lineTo(hx + s * 0.3, hy + s * 0.2);                                   // shoulder
      c.quadraticCurveTo(hx + s * 0.42 + bil(t), hy + s * 0.55, hx + s * 0.55 + bil(t + 1), hy + s * 0.8);   // cloak flaring
      c.lineTo(hx + s * 0.42 + bil(t + 2), hy + s * 0.78);
      c.lineTo(hx + s * 0.48 + bil(t + 3), hy + s * 0.86);
      c.lineTo(hx - s * 0.48 - bil(t + 3), hy + s * 0.86);
      c.lineTo(hx - s * 0.42 - bil(t + 2), hy + s * 0.78);
      c.lineTo(hx - s * 0.55 - bil(t + 1), hy + s * 0.8);
      c.quadraticCurveTo(hx - s * 0.42 - bil(t), hy + s * 0.55, hx - s * 0.3, hy + s * 0.2);
      c.lineTo(hx - s * 0.12, hy + s * 0.08);
      c.closePath();
      c.fill();
      c.strokeStyle = `rgba(${PURPLE},0.75)`;
      c.lineWidth = 1.5;
      c.stroke();
      // Hood opening (darker face)
      c.fillStyle = '#000000';
      c.beginPath();
      c.ellipse(hx, hy, s * 0.055, s * 0.07, 0, 0, Math.PI * 2);
      c.fill();

      // Eyes ignite, trailing blue-violet fire
      const on = prog(t, P3.EYES, P3.EYES + 0.3);
      if (on > 0) {
        c.globalCompositeOperation = 'lighter';
        for (const ex of [-1, 1]) {
          const x = hx + ex * s * 0.022, y = hy - s * 0.005;
          glow(c, x, y, s * 0.05 * (1 + 0.4 * (1 - prog(t, P3.EYES, P3.EYES + 0.5))), '150,160,255', on);
          if (Math.random() < 0.7 && eyeFire.length < 120) eyeFire.push({ x, y, vx: ex * (10 + Math.random() * 20), vy: -20 - Math.random() * 30, life: 0 });
        }
        c.globalCompositeOperation = 'source-over';
      }
      return { hx, hy, s };
    }

    function drawRank(c, u, t) {
      // Kneel wave rolls out from the throne
      const k = ease.inOut(prog(t, P3.KNEEL + u.r * 0.22, P3.KNEEL + u.r * 0.22 + 0.35));
      const h = u.h * (1 - 0.36 * k);
      c.fillStyle = '#06040a';
      c.beginPath();
      SHAPE_SOLDIER.forEach(([lx, ly], i) => {
        // Head bows forward (down) as it kneels
        const bow = ly > 0.95 ? k * 0.05 : 0;
        const px = u.x + lx * u.h, py = u.y - (ly - bow) * h;
        if (i) c.lineTo(px, py); else c.moveTo(px, py);
      });
      c.closePath();
      c.fill();
      c.strokeStyle = `rgba(${PURPLE},${0.45 + 0.3 * (1 - u.r / 6)})`;
      c.lineWidth = 1.2;
      c.stroke();
      // Little dust puff when the knee hits the ground
      const d = t - (P3.KNEEL + u.r * 0.22 + 0.35);
      if (d > 0 && d < 0.5) {
        c.globalAlpha = (1 - d / 0.5) * 0.5;
        c.strokeStyle = `rgb(${PURPLE})`;
        c.beginPath();
        c.ellipse(u.x, u.y, u.h * (0.2 + d * 0.8), u.h * (0.05 + d * 0.15), 0, 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
    }

    // Crown sigil above the throne: drawn by k (0..1), then lit by lit (0..1)
    function drawCrown(c, t, k, lit) {
      const R = M * 0.2, X = cx, Y = H * 0.17;
      const pts = [[-1, 0.35], [-1, -0.15], [-0.85, -0.75], [-0.6, -0.2], [-0.35, -0.9], [-0.15, -0.3], [0, -1.15], [0.15, -0.3], [0.35, -0.9], [0.6, -0.2], [0.85, -0.75], [1, -0.15], [1, 0.35], [-1, 0.35]];
      const total = pts.length - 1, n = total * k;
      c.globalCompositeOperation = 'lighter';
      if (lit > 0) glow(c, X, Y - R * 0.2, R * 2.4, PURPLE, 0.45 * lit);
      for (const [lw, col, al] of [[12, PURPLE, 0.3], [5, '210,180,255', 0.7], [2, '255,255,255', 1]]) {
        c.globalAlpha = al * (0.5 + 0.5 * Math.max(lit, 0.4));
        c.strokeStyle = `rgb(${col})`;
        c.lineWidth = lw;
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(X + pts[0][0] * R, Y + pts[0][1] * R);
        for (let i = 1; i <= Math.floor(n); i++) c.lineTo(X + pts[i][0] * R, Y + pts[i][1] * R);
        const f = n - Math.floor(n), a = pts[Math.floor(n)], b = pts[Math.min(total, Math.floor(n) + 1)];
        c.lineTo(X + (a[0] + (b[0] - a[0]) * f) * R, Y + (a[1] + (b[1] - a[1]) * f) * R);
        c.stroke();
      }
      c.lineJoin = 'miter';
      // Two rune rings turning in opposite directions
      if (lit > 0) {
        for (const [rr, dir, cnt] of [[1.45, 1, 28], [1.75, -1, 36]]) {
          c.globalAlpha = 0.7 * lit;
          c.strokeStyle = '#cdb6ff';
          c.lineWidth = 1;
          c.beginPath(); c.arc(X, Y - R * 0.2, R * rr, 0, Math.PI * 2); c.stroke();
          for (let i = 0; i < cnt; i++) {
            const a = dir * t * 0.4 + i / cnt * Math.PI * 2;
            const r0 = R * rr, x = X + Math.cos(a) * r0, y = Y - R * 0.2 + Math.sin(a) * r0;
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(x + Math.cos(a + (i % 3)) * 6, y + Math.sin(a + (i % 3)) * 6);
            c.stroke();
          }
        }
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }

    function part3(c, t, dt) {
      // Sky with a huge pale moon behind the throne
      const sky = c.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#05030a');
      sky.addColorStop(0.6, '#140a22');
      sky.addColorStop(1, '#050308');
      c.fillStyle = sky;
      c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'lighter';
      glow(c, cx, H * 0.33, W * 0.75, '150,120,220', 0.22);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 0.9;
      c.fillStyle = '#d9ccf5';
      c.beginPath(); c.arc(cx, H * 0.33, W * 0.34, 0, Math.PI * 2); c.fill();
      // Craters / haze on the moon
      c.fillStyle = 'rgba(120,100,170,0.25)';
      [[-0.12, -0.1, 0.07], [0.1, 0.05, 0.05], [-0.04, 0.14, 0.04], [0.16, -0.12, 0.03]].forEach(([x, y, r]) => { c.beginPath(); c.arc(cx + x * W, H * 0.33 + y * W, r * W, 0, Math.PI * 2); c.fill(); });
      c.globalAlpha = 1;
      // Dark cloud bands drifting across the moon
      for (let i = 0; i < 3; i++) {
        const y = H * (0.22 + i * 0.09), x = ((t * (12 + i * 6) + i * 140) % (W + 400)) - 200;
        const g = c.createLinearGradient(x - W * 0.35, 0, x + W * 0.35, 0);
        g.addColorStop(0, 'rgba(10,6,18,0)');
        g.addColorStop(0.5, 'rgba(10,6,18,0.45)');
        g.addColorStop(1, 'rgba(10,6,18,0)');
        c.fillStyle = g;
        c.fillRect(x - W * 0.35, y - H * 0.008, W * 0.7, H * 0.016);
      }

      // Rising motes in the air
      c.fillStyle = '#b89cff';
      for (const m of motes3) {
        m.y -= m.v * dt;
        if (m.y < 0) { m.y = H; m.x = Math.random() * W; }
        c.globalAlpha = 0.5;
        c.fillRect(m.x, m.y, m.s, m.s);
      }
      c.globalAlpha = 1;

      // Purple lightning striking around the throne from the burst on
      if (t > P3.CROWN + 0.2) {
        boltTimer -= dt;
        if (boltTimer <= 0) {
          boltTimer = 0.18 + Math.random() * 0.25;
          const x = cx + (Math.random() < 0.5 ? -1 : 1) * W * (0.2 + Math.random() * 0.3);
          bolts.push(makeBolt(x + (Math.random() - 0.5) * 40, 0, x, H * (0.5 + Math.random() * 0.1)));
        }
      }
      c.globalCompositeOperation = 'lighter';
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.life += dt;
        if (b.life > 0.3) { bolts.splice(i, 1); continue; }
        const a = 1 - b.life / 0.3;
        for (const [lw, col] of [[8, `rgba(${PURPLE},${0.35 * a})`], [2, `rgba(240,225,255,${a})`]]) {
          c.strokeStyle = col;
          c.lineWidth = lw;
          c.beginPath();
          b.pts.forEach(([x, y], k) => { if (k) c.lineTo(x, y); else c.moveTo(x, y); });
          c.stroke();
        }
        const [ex, ey] = b.pts[b.pts.length - 1];
        glow(c, ex, ey, 40, PURPLE, 0.6 * a);
      }
      c.globalCompositeOperation = 'source-over';

      // Throne, Monarch and the fire from the eyes
      drawThrone(c, t);
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = '#9fa8ff';
      for (let i = eyeFire.length - 1; i >= 0; i--) {
        const p = eyeFire[i];
        p.life += dt;
        if (p.life > 0.6) { eyeFire.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        c.globalAlpha = (1 - p.life / 0.6) * 0.9;
        c.fillRect(p.x, p.y, 2, 2);
      }
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;

      // The army, kneeling in a wave
      for (const u of ranks) drawRank(c, u, t);

      // Crown sigil
      if (t >= P3.CROWN) drawCrown(c, t, ease.inOut(prog(t, P3.CROWN, P3.BURST)), prog(t, P3.BURST, P3.BURST + 0.4));
      // Shockwave from the burst
      const d = t - P3.BURST;
      if (d >= 0 && d < 1.0) {
        c.globalAlpha = (1 - d) * 0.8;
        c.strokeStyle = '#e8dcff';
        c.lineWidth = 3;
        c.beginPath(); c.arc(cx, H * 0.17, M * 0.2 + d * Math.hypot(W, H), 0, Math.PI * 2); c.stroke();
        c.globalAlpha = 1;
      }

      // Title window with a racing level counter
      if (t >= P3.WIN && t < P3.WIN_END + 0.3) {
        const open = prog(t, P3.WIN, P3.WIN + 0.3) * (1 - prog(t, P3.WIN_END, P3.WIN_END + 0.3));
        const lk = prog(t, P3.WIN + 0.6, P3.WIN_END - 0.5);
        const lvl = lk >= 1 ? 'MAX' : String(Math.max(1, Math.floor(Math.pow(lk, 2.2) * 999)));
        windowBox(c, open, PURPLE, [['Title acquired:', 99, false], ['SHADOW MONARCH', Math.floor((t - P3.WIN - 0.3) / 0.06), true], [`Level  ${lvl}`, 99, false]], null, t, H * 0.17);
      }

      // Vignette
      const v = c.createRadialGradient(cx, H * 0.45, M * 0.4, cx, H * 0.45, Math.hypot(W, H) * 0.6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.7)');
      c.fillStyle = v;
      c.fillRect(0, 0, W, H);
    }

    return {
      flashAt: P3.BURST,
      flashColor: '#cbb2ff',
      textAt: 29.6,
      autoCloseAt: 45,

      init(width, height) {
        layout(width, height);
        buildWorld();
        buildArmy();
        buildRanks();
      },

      resize(width, height) { layout(width, height); buildRanks(); },

      draw(c, t, dt, width, height) {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = '#030205';
        c.fillRect(0, 0, width, height);
        c.save();
        // Rumble from the eyes waking up, building during the job change
        let shake = t > P1.EYES ? 1.5 : 0;
        if (t > P1.JOB) shake = 1.5 + prog(t, P1.JOB, P1.END) * 5;
        if (t >= P1.END && t < P3.START) {
          // Part 2: hits on ARISE and when the elites rise, rumble while the army rises
          shake = t < 16.5 && t > P2.FIRST ? 2 : 0;
          [[P2.ARISE, 16], [P2.ELITE1 + 0.3, 8], [P2.ELITE2 + 0.3, 8], [P2.WAVE, 5]].forEach(([k, a]) => { const d = t - k; if (d >= 0 && d < 0.5) shake = Math.max(shake, a * (1 - d / 0.5)); });
        }
        if (t >= P3.START) shake = 0;
        if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        if (t >= P3.START) {
          [[P3.START, 10], [P3.EYES, 6], [P3.BURST, 16]].forEach(([k, a]) => { const d = t - k; if (d >= 0 && d < 0.5) shake = Math.max(shake, a * (1 - d / 0.5)); });
          if (t > P3.CROWN) shake = Math.max(shake, 2);
          if (shake > 0) c.translate((Math.random() - 0.5) * shake * 2, (Math.random() - 0.5) * shake * 2);
        }
        if (t < P1.END) part1(c, t, dt);
        else if (t < P3.START) part2(c, t, dt);
        else if (t < P3.SETTLE) {
          // Whip pan upward: the army slides down out of view, the throne slides in from above
          const k = ease.inOut(prog(t, P3.START, P3.SETTLE));
          c.save(); c.translate(0, k * H); part2(c, P2.END - 0.001, 0); c.restore();
          c.save(); c.translate(0, (k - 1) * H); part3(c, t, dt); c.restore();
          // Speed streaks
          c.globalAlpha = 0.25 * Math.sin(k * Math.PI);
          c.fillStyle = '#b89cff';
          for (let i = 0; i < 24; i++) c.fillRect(Math.random() * width, Math.random() * height, 1, 40 + Math.random() * 80);
          c.globalAlpha = 1;
        } else part3(c, t, dt);
        c.restore();
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
    };
  };

  return { setup, has, play, tap, get active() { return running; } };
})();
