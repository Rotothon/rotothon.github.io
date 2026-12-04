// v1-glass: Liquid Glass Christmas tuner UI. Data comes only from window.RotoUI.
(function () {
  'use strict';
  const R = window.RotoUI;
  const G = R.GUITAR;
  const $ = id => document.getElementById(id);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MODES = ['single', 'beat', 'strum', 'chord'];
  const STATUS = { single: 'Yksittäinen kieli', beat: 'Huojunta', strum: 'Rämpytys', chord: 'Sointu', silent: 'Kuunnellaan…' };
  const F_MIN = 60, F_MAX = 1400;

  // Deterministic pseudo-random (sin hash), no Math.random.
  const hash = (i, s = 0) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };

  // ---------- canvas helpers ----------
  function fit(c) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const r = c.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: r.width, h: r.height, dpr };
  }
  const xOfHz = (hz, w) => Math.log(hz / F_MIN) / Math.log(F_MAX / F_MIN) * w;
  const hzOfX = (x, w) => F_MIN * Math.pow(F_MAX / F_MIN, x / w);
  const fmtC = c => (c > 0 ? '+' : c < 0 ? '−' : '±') + Math.abs(Math.round(c));

  // ---------- background: bokeh fairy lights + snow ----------
  const bg = $('bg');
  const BOKEH = Array.from({ length: 16 }, (_, i) => ({
    x: hash(i, 1), y: hash(i, 2), r: 40 + hash(i, 3) * 110, sp: 0.02 + hash(i, 4) * 0.05, ph: hash(i, 5) * 6.28,
    col: ['255,90,80', '255,200,110', '70,210,140', '255,170,90'][i % 4], a: 0.18 + hash(i, 6) * 0.22,
  }));
  const SNOW = Array.from({ length: 70 }, (_, i) => ({
    x: hash(i, 11), y: hash(i, 12), r: 0.6 + hash(i, 13) * 1.8, v: 8 + hash(i, 14) * 22, sw: hash(i, 15) * 6.28,
  }));
  function drawBg(t) {
    const { ctx, w, h } = fit(bg);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0b1630'); g.addColorStop(0.55, '#070d1d'); g.addColorStop(1, '#03060c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const b of BOKEH) {
      const x = (b.x + Math.sin(t * b.sp + b.ph) * 0.06) * w;
      const y = (b.y + Math.cos(t * b.sp * 0.8 + b.ph) * 0.05) * h;
      const tw = 0.75 + 0.25 * Math.sin(t * 0.7 + b.ph * 3);
      const rg = ctx.createRadialGradient(x, y, 0, x, y, b.r);
      rg.addColorStop(0, `rgba(${b.col},${b.a * tw})`);
      rg.addColorStop(0.55, `rgba(${b.col},${b.a * tw * 0.35})`);
      rg.addColorStop(1, `rgba(${b.col},0)`);
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, b.r, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    for (const s of SNOW) {
      const y = ((s.y * h + t * s.v) % (h + 10)) - 5;
      const x = (s.x * w + Math.sin(t * 0.6 + s.sw) * 14 + w) % w;
      ctx.globalAlpha = 0.25 + s.r * 0.25;
      ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- celebration: frosted snowflake burst ----------
  const fx = $('fx');
  let parts = [], burstSeed = 0;
  function burst(cx, cy) {
    burstSeed++;
    const n = reduced ? 0 : 42;
    for (let i = 0; i < n; i++) {
      const a = hash(i, burstSeed) * 6.283, sp = 120 + hash(i, burstSeed + 50) * 260;
      parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, life: 0, max: 1.4 + hash(i, burstSeed + 9) * 0.9,
        rot: a, vr: (hash(i, burstSeed + 3) - 0.5) * 6, s: 5 + hash(i, burstSeed + 7) * 9, gold: i % 3 === 0 });
    }
  }
  function flake(ctx, s) {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3, cx = Math.cos(a), sy = Math.sin(a);
      ctx.moveTo(0, 0); ctx.lineTo(cx * s, sy * s);
      const bx = cx * s * 0.55, by = sy * s * 0.55;
      ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(a + 0.7) * s * 0.3, by + Math.sin(a + 0.7) * s * 0.3);
      ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(a - 0.7) * s * 0.3, by + Math.sin(a - 0.7) * s * 0.3);
    }
    ctx.stroke();
  }
  function drawFx(dt) {
    const { ctx, w, h } = fit(fx);
    ctx.clearRect(0, 0, w, h);
    if (!parts.length) return;
    ctx.lineCap = 'round'; ctx.lineWidth = 1.6;
    parts = parts.filter(p => (p.life += dt) < p.max);
    for (const p of parts) {
      p.vx *= Math.pow(0.25, dt); p.vy = p.vy * Math.pow(0.35, dt) + 60 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      const k = p.life / p.max;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = (1 - k) * Math.min(1, p.life * 8);
      ctx.strokeStyle = p.gold ? '#ffe0a0' : '#eaffff';
      ctx.shadowColor = p.gold ? '#ffd27a' : '#bff'; ctx.shadowBlur = 8;
      flake(ctx, p.s * (0.6 + 0.4 * (1 - k)));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- UI build ----------
  const chips = $('chips');
  G.forEach(s => {
    const d = document.createElement('div');
    d.className = 'chip'; d.innerHTML = `<b>${s.name}</b><small>${s.label}.</small>`;
    chips.appendChild(d);
  });
  const chipEls = [...chips.children];
  const rowsEl = $('strum-rows');
  G.forEach(s => {
    const d = document.createElement('div');
    d.className = 'srow off';
    d.innerHTML = `<b>${s.name}<small>${s.label}.</small></b><div class="bar"><u></u><i></i></div><span class="c">–</span>`;
    rowsEl.appendChild(d);
  });
  const rowEls = [...rowsEl.children];

  // mode control: auto-follows frame.mode, tap to pin, tap again to unpin
  let pinned = null, shownMode = 'single';
  const seg = $('modes'), segBtns = [...seg.querySelectorAll('button')];
  segBtns.forEach(b => b.addEventListener('click', () => {
    pinned = pinned === b.dataset.mode ? null : b.dataset.mode;
    seg.classList.toggle('pinned', !!pinned);
    $('pin-hint').textContent = pinned ? 'Kiinnitetty · napauta uudelleen palataksesi automaattiseen' : 'Automaattinen tila · napauta kiinnittääksesi';
    if (pinned) showMode(pinned);
  }));
  const panels = [...document.querySelectorAll('.panel')];
  function showMode(m) {
    if (!MODES.includes(m)) return;
    if (m === shownMode && panels.some(p => p.classList.contains('on'))) return;
    shownMode = m;
    const i = MODES.indexOf(m);
    $('seg-thumb').style.transform = `translateX(${i * 100}%)`;
    segBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    panels.forEach(p => p.classList.toggle('on', p.dataset.panel === m));
  }
  showMode('single');

  // ---------- state ----------
  let frame = null, lastMode = 'silent', silentFor = 0;
  let sc = 0, needle = 0, needleV = 0, glow = 0;   // smoothed cents, spring needle
  let tunedHold = 0, tunedShown = false, lastStrIdx = -1;
  const strumC = new Float32Array(6);
  let specSmooth = null, beatSmooth = 0;

  R.subscribe(f => { frame = f; R.fillJuryFields(f); });

  // ---------- drawing ----------
  function drawDial(dt) {
    const c = $('dial');
    const { ctx, w, h } = fit(c);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h * 0.93, r = Math.min(w * 0.46, h * 0.86);
    const A0 = Math.PI * 1.12, A1 = Math.PI * 1.88, span = A1 - A0;
    const angOf = cents => A0 + (Math.max(-50, Math.min(50, cents)) + 50) / 100 * span;
    // track
    ctx.lineCap = 'round';
    ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(255,255,255,.07)';
    ctx.beginPath(); ctx.arc(cx, cy, r, A0, A1); ctx.stroke();
    // in-tune zone
    ctx.strokeStyle = `rgba(125,255,178,${0.35 + glow * 0.5})`;
    ctx.shadowColor = '#7dffb2'; ctx.shadowBlur = 8 + glow * 24;
    ctx.beginPath(); ctx.arc(cx, cy, r, angOf(-5), angOf(5)); ctx.stroke();
    ctx.shadowBlur = 0;
    // cents arc from centre to needle
    const grad = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
    grad.addColorStop(0, '#ff5a5f'); grad.addColorStop(0.5, '#ffd27a'); grad.addColorStop(1, '#ff5a5f');
    ctx.strokeStyle = glow > 0.5 ? '#7dffb2' : grad; ctx.lineWidth = 6;
    const a = angOf(needle), mid = angOf(0);
    ctx.globalAlpha = frame && frame.cents != null ? 0.9 : 0.25;
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.min(a, mid), Math.max(a, mid) + 0.0001); ctx.stroke();
    ctx.globalAlpha = 1;
    // ticks
    for (let k = -50; k <= 50; k += 5) {
      const an = angOf(k), major = k % 25 === 0;
      const r0 = r - (major ? 30 : 22), r1 = r - 14;
      ctx.strokeStyle = major ? 'rgba(255,255,255,.65)' : 'rgba(255,255,255,.25)';
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0);
      ctx.lineTo(cx + Math.cos(an) * r1, cy + Math.sin(an) * r1); ctx.stroke();
      if (major) {
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = '600 11px -apple-system,system-ui,sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const rl = r - 44;
        ctx.fillText(k === 0 ? '0' : (k > 0 ? '+' : '−') + Math.abs(k), cx + Math.cos(an) * rl, cy + Math.sin(an) * rl);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.font = '500 11px -apple-system,system-ui,sans-serif';
    ctx.textAlign = 'left'; ctx.fillText('matala', cx - r - 4, cy + 4);
    ctx.textAlign = 'right'; ctx.fillText('korkea', cx + r + 4, cy + 4);
    // needle (glowing comet at the arc)
    const col = glow > 0.5 ? '#7dffb2' : '#ffd27a';
    const nx = cx + Math.cos(a) * r, ny = cy + Math.sin(a) * r;
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.shadowColor = col; ctx.shadowBlur = 18 + glow * 20;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (r - 58), cy + Math.sin(a) * (r - 58)); ctx.lineTo(nx, ny); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(nx, ny, 8, 0, 6.283); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(nx, ny, 5, 0, 6.283); ctx.fill();
    ctx.shadowBlur = 0;
  }

  // Spectrum with log frequency axis. Returns per-pixel smoothed levels for reuse.
  function drawSpectrum(f) {
    const c = $('spectrum');
    const { ctx, w, h } = fit(c);
    ctx.clearRect(0, 0, w, h);
    const padB = 18, H = h - padB;
    const n = Math.max(2, Math.round(w));
    if (!specSmooth || specSmooth.length !== n) specSmooth = new Float32Array(n);
    const spec = f && f.spectrum;
    if (spec) {
      for (let x = 0; x < n; x++) {
        const lo = hzOfX(x, n) / spec.binHz, hi = hzOfX(x + 1, n) / spec.binHz;
        let m = -200;
        for (let b = Math.floor(lo); b <= Math.ceil(hi); b++) { const v = spec.db[b]; if (v !== undefined && v > m) m = v; }
        const v = R.norm(spec, m);
        specSmooth[x] += (v - specSmooth[x]) * (v > specSmooth[x] ? 0.6 : 0.18);
      }
    } else for (let x = 0; x < n; x++) specSmooth[x] *= 0.92;

    // grid: string targets as ornament dots
    ctx.font = '600 10px -apple-system,system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const curIdx = f && f.string ? f.string.index : -1;
    G.forEach((s, i) => {
      const x = xOfHz(s.hz, w);
      ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      const on = i === curIdx;
      ctx.fillStyle = on ? '#ff5a5f' : 'rgba(255,90,95,.55)';
      ctx.shadowColor = '#ff5a5f'; ctx.shadowBlur = on ? 10 : 0;
      ctx.beginPath(); ctx.arc(x, H + 1, on ? 4.5 : 3.2, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = on ? '#fff' : 'rgba(255,255,255,.55)';
      ctx.fillText(s.name, x, h - 2);
    });

    // harmonic cursor families
    const fam = [];
    if (f) {
      if (f.mode === 'strum' && f.pitches) f.pitches.forEach(p => fam.push({ f0: p.hz, ok: p.inTune, lab: false }));
      else if (f.mode === 'chord' && f.pitches) f.pitches.forEach(p => fam.push({ f0: p.hz, ok: false, chord: true, lab: false }));
      else if (f.harmonics && f.harmonics.length) fam.push({ f0: f.harmonics[0], ok: !!f.inTune, lab: true, list: f.harmonics });
      if (f.mode === 'beat' && f.pair) fam.push({ f0: f.pair[1].hz, ok: false, lab: false, alt: true });
    }
    fam.forEach((fm, fi) => {
      const list = fm.list || [1, 2, 3, 4, 5, 6].map(k => fm.f0 * k);
      list.forEach((hz, k) => {
        if (hz < F_MIN || hz > F_MAX) return;
        const x = xOfHz(hz, w);
        const a = k === 0 ? 0.9 : 0.55 - k * 0.05;
        ctx.strokeStyle = fm.ok ? `rgba(125,255,178,${a})` : fm.chord ? `rgba(255,120,120,${a})` : fm.alt ? `rgba(140,200,255,${a})` : `rgba(255,210,122,${a})`;
        ctx.lineWidth = k === 0 ? 1.5 : 1;
        ctx.setLineDash(k === 0 ? [] : [3, 4]);
        ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x, H); ctx.stroke();
        if (fm.lab && k < 6) { ctx.fillStyle = 'rgba(255,210,122,.9)'; ctx.fillText((k + 1) + '×', x, 10); }
      });
    });
    ctx.setLineDash([]);

    // glowing gradient line + fill
    const lg = ctx.createLinearGradient(0, 0, w, 0);
    lg.addColorStop(0, '#ff6b6b'); lg.addColorStop(0.5, '#ffd27a'); lg.addColorStop(1, '#7dffb2');
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x < n; x++) ctx.lineTo(x * w / n, H - specSmooth[x] * (H - 14));
    ctx.lineTo(w, H); ctx.closePath();
    const fg = ctx.createLinearGradient(0, 0, 0, H);
    fg.addColorStop(0, 'rgba(255,210,122,.30)'); fg.addColorStop(1, 'rgba(255,90,95,0)');
    ctx.fillStyle = fg; ctx.fill();
    ctx.beginPath();
    for (let x = 0; x < n; x++) { const y = H - specSmooth[x] * (H - 14); x ? ctx.lineTo(x * w / n, y) : ctx.moveTo(0, y); }
    ctx.strokeStyle = lg; ctx.lineWidth = 2; ctx.shadowColor = '#ffd27a'; ctx.shadowBlur = 12; ctx.stroke(); ctx.shadowBlur = 0;
  }

  // Zoomed band +-50 cents around the current string target (fundamental and 2x combined)
  function drawZoom(f) {
    const c = $('zoom');
    const { ctx, w, h } = fit(c);
    ctx.clearRect(0, 0, w, h);
    const s = f && f.string;
    const spec = f && f.spectrum;
    // centre line + in-tune band
    const xc = w / 2, px5 = w * 5 / 100;
    ctx.fillStyle = `rgba(125,255,178,${0.08 + glow * 0.18})`; ctx.fillRect(xc - px5, 0, px5 * 2, h);
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.moveTo(xc, 0); ctx.lineTo(xc, h); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.font = '500 10px -apple-system,system-ui,sans-serif';
    ctx.textAlign = 'left'; ctx.fillText('−50', 4, h - 5); ctx.textAlign = 'right'; ctx.fillText('+50', w - 4, h - 5);
    if (!s || !spec) return;
    $('zoom-label').textContent = `${s.name} · ${s.hz.toFixed(2)} Hz ±50 senttiä`;
    ctx.beginPath();
    const n = Math.round(w);
    for (let x = 0; x <= n; x++) {
      const cents = (x / n) * 100 - 50;
      let v = 0;
      for (let k = 1; k <= 3; k++) {
        const hz = s.hz * k * Math.pow(2, cents / 1200);
        v = Math.max(v, R.norm(spec, R.dbAt(spec, hz)));
      }
      const y = h - 4 - v * (h - 10);
      x ? ctx.lineTo(x * w / n, y) : ctx.moveTo(0, y);
    }
    ctx.strokeStyle = glow > 0.5 ? '#7dffb2' : '#ffd27a'; ctx.lineWidth = 2;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
    if (f.cents != null) {
      const x = (Math.max(-50, Math.min(50, sc)) + 50) / 100 * w;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, 6, 3.5, 0, 6.283); ctx.fill();
    }
  }

  function drawEnvelope(f) {
    const c = $('envelope');
    const { ctx, w, h } = fit(c);
    ctx.clearRect(0, 0, w, h);
    const MAXF = 10;
    ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.font = '500 10px -apple-system,system-ui,sans-serif'; ctx.textAlign = 'center';
    for (let k = 0; k <= MAXF; k += 2) {
      const x = k / MAXF * w; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h - 14); ctx.stroke();
      ctx.fillText(k + '', Math.min(w - 6, Math.max(6, x)), h - 3);
    }
    const env = f && f.envelope;
    if (!env) return;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < env.db.length; i++) { const v = env.db[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    hi = Math.max(hi, lo + 20);
    const H = h - 18;
    ctx.beginPath(); ctx.moveTo(0, H);
    const n = Math.round(w);
    for (let x = 0; x <= n; x++) {
      const i = (x / n * MAXF) / env.binHz;
      const v = env.db[Math.floor(i)] ?? lo;
      ctx.lineTo(x * w / n, H - (v - lo) / (hi - lo) * (H - 8));
    }
    ctx.lineTo(w, H); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,210,122,.45)'); g.addColorStop(1, 'rgba(255,90,95,0)');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 2; ctx.shadowColor = '#ffd27a'; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
    if (f.beatHz) {
      const x = f.beatHz / MAXF * w;
      ctx.strokeStyle = '#fff'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // ---------- per-frame text/state ----------
  const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  function updateSingle(f, dt) {
    const s = f && f.string;
    const has = s && f.cents != null && (f.mode === 'single' || f.mode === 'beat');
    if (has) {
      if (s.index !== lastStrIdx) { sc = f.cents; lastStrIdx = s.index; }
      sc += (f.cents - sc) * (1 - Math.exp(-dt / 0.12));          // light smoothing (~0.12 s)
    }
    // spring needle towards smoothed cents (or rest at 0 when silent)
    const target = has ? sc : 0;
    const k = 170, d = 2 * Math.sqrt(k) * 0.72;
    needleV += (k * (target - needle) - d * needleV) * dt; needle += needleV * dt;
    if (reduced) { needle = target; needleV = 0; }

    const tunedNow = !!(has && f.inTune && Math.abs(sc) <= R.IN_TUNE_CENTS);
    tunedHold = tunedNow ? tunedHold + dt : Math.max(0, tunedHold - dt * 2);
    const tuned = tunedHold > 0.25;
    if (tuned && !tunedShown) {
      const r = $('dial').getBoundingClientRect();
      if (shownMode === 'single' || shownMode === 'beat') burst(r.left + r.width / 2, r.top + r.height * 0.7);
    }
    tunedShown = tuned;
    document.body.classList.toggle('tuned', tuned);
    glow += ((tuned ? 1 : 0) - glow) * (1 - Math.exp(-dt / 0.25));

    setText($('d-string'), s ? s.name : '–');
    setText($('d-num'), s ? `${s.label}. kieli · ${s.hz.toFixed(2)} Hz` : 'Soita yhtä kieltä');
    setText($('d-cents'), has ? `${fmtC(sc)} senttiä` : ' ');
    setText($('d-state'), !has ? 'Kuunnellaan…' : tuned ? 'Vireessä ✓' : sc < 0 ? 'Liian matala · kiristä' : 'Liian korkea · löysää');
    chipEls.forEach((el, i) => {
      el.classList.toggle('on', !!s && s.index === i && !tuned);
      el.classList.toggle('ok', !!s && s.index === i && tuned);
    });
  }

  function updateBeat(f, dt) {
    if (f && f.mode === 'beat' && f.beatHz != null) beatSmooth += (f.beatHz - beatSmooth) * (1 - Math.exp(-dt / 0.15));
    const on = f && f.mode === 'beat';
    setText($('b-big'), on && f.beatHz != null ? beatSmooth.toFixed(1) : '–');
    setText($('b-sub'), !on ? 'Soita kaksi kieltä yhtä aikaa' : f.beatHz === 0 || beatSmooth < 0.1 ? 'Ei huojuntaa · vireessä ✓' : 'huojuntaa sekunnissa · säädä kunnes hidastuu');
    const pair = on && f.pair ? f.pair.map(p => `<span>${p.label} <i>${p.hz.toFixed(2)} Hz</i></span>`).join('') : '';
    const pe = $('b-pair'); if (pe.dataset.v !== pair) { pe.innerHTML = pair; pe.dataset.v = pair; }
  }

  function updateStrum(f, dt) {
    const got = new Array(6).fill(null);
    if (f && (f.mode === 'strum') && f.pitches) f.pitches.forEach(p => { if (p.string) got[p.string.index] = p; });
    let ok = 0;
    rowEls.forEach((el, i) => {
      const p = got[i];
      if (p) strumC[i] += (p.cents - strumC[i]) * (1 - Math.exp(-dt / 0.12));
      const okk = !!(p && p.inTune);
      if (okk) ok++;
      el.classList.toggle('off', !p); el.classList.toggle('ok', okk);
      const x = Math.max(-50, Math.min(50, strumC[i]));
      el.querySelector('i').style.transform = `translateX(${x / 50 * (el.querySelector('.bar').clientWidth / 2)}px)`;
      const u = el.querySelector('u'), pct = Math.abs(x) / 50 * 50;
      u.style.left = (x < 0 ? 50 - pct : 50) + '%'; u.style.width = pct + '%';
      u.style.background = okk ? 'var(--ok)' : x >= 0 ? '#3ddc97' : '#f6b44b';
      setText(el.querySelector('.c'), p ? fmtC(strumC[i]) + ' c' : '–');
    });
    setText($('s-count'), `${ok}/6 vireessä`);
  }

  function updateChord(f) {
    const ch = f && f.chord;
    setText($('c-name'), ch ? ch.name : '–');
    const html = ch ? ch.notes.map(hz => `<span>${hz.toFixed(1)} Hz</span>`).join('') : '<span>Soita sointu</span>';
    const el = $('c-notes'); if (el.dataset.v !== html) { el.innerHTML = html; el.dataset.v = html; }
  }

  // ---------- main loop ----------
  let last = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = now / 1000;
    drawBg(reduced ? 0 : t);
    const f = frame;
    if (f) {
      if (f.mode === 'silent') silentFor += dt; else { silentFor = 0; lastMode = f.mode; }
      if (!pinned && f.mode !== 'silent') showMode(f.mode);
      setText($('status-line'), f.mode === 'silent' ? 'Kuunnellaan…' : STATUS[f.mode]);
      setText($('src-pill'), f.source === 'mic' ? '● Mikrofoni' : '◌ Demo');
    }
    updateSingle(f, dt);
    updateBeat(f, dt);
    updateStrum(f, dt);
    updateChord(f);
    if (shownMode === 'single') { drawDial(dt); drawZoom(f); }
    if (shownMode === 'beat') drawEnvelope(f);
    drawSpectrum(f);
    drawFx(dt);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  // ---------- start ----------
  async function begin(demo) {
    try {
      await (demo ? R.startDemo() : R.start());
      $('start').classList.add('hide');
    } catch (e) {
      $('err').textContent = 'Mikrofonia ei saatu käyttöön. Kokeile demoa.';
    }
  }
  $('go').addEventListener('click', () => begin(false));
  $('demo').addEventListener('click', () => begin(true));
})();
