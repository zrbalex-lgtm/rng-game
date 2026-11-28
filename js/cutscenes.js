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
  // Scene: Galaxy (1 in 16,384) - the biggest one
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

  return { setup, has, play, tap, get active() { return running; } };
})();
