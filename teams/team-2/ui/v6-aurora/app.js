// v6-aurora: the scrolling spectrogram is drawn as northern lights over a snowy spruce forest.
// Data comes only from window.RotoUI (real engine or demo).
(() => {
  'use strict';
  const R = window.RotoUI;
  const G = R.GUITAR;
  const $ = (id) => document.getElementById(id);
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  let reduce = mq.matches;
  if (mq.addEventListener) mq.addEventListener('change', (e) => { reduce = e.matches; });

  // Log frequency axis shared by the sky and markers.
  const FMIN = 60, FMAX = 1400, LR = Math.log(FMAX / FMIN);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // Deterministic pseudo-random (sin hash) for stars, snow and trees.
  function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function fmtC(c) { const r = Math.round(c); if (!r) return '0'; return (r > 0 ? '+' : '−') + Math.abs(r); }
  // One aurora colour per string (6..1): green, cyan, blue, violet, magenta, gold.
  const STR_COL = ['80,245,150', '60,215,255', '105,135,255', '185,105,255', '255,105,200', '255,205,95'];

  // ---------- DOM ----------
  const sky = $('spectrum'), sx = sky.getContext('2d');
  const zoom = $('zoom'), zx = zoom.getContext('2d');
  const hero = $('hero');
  const el = { label: $('h-label'), big: $('h-big'), sub: $('h-sub'), state: $('h-state'), dot: $('h-dot'), pill: $('mode-pill') };
  const setT = (node, v) => { if (node.textContent !== v) node.textContent = v; };
  const setH = (node, v) => { if (node.__h !== v) { node.__h = v; node.innerHTML = v; } };

  const chips = G.map((s) => {
    const d = document.createElement('div');
    d.className = 'chip';
    d.style.setProperty('--sc', `rgb(${STR_COL[s.index]})`);
    d.innerHTML = `<div class="n">${s.label}</div><div class="l">${s.name}</div><div class="c"></div>`;
    $('strings').appendChild(d);
    return { root: d, c: d.querySelector('.c'), cls: '' };
  });
  const rows = G.map((s) => {
    const d = document.createElement('div');
    d.className = 'srow';
    d.innerHTML = `<div class="nm">${s.label}<b>${s.name}</b></div><div class="bar"><i></i><u></u></div><div class="cv"></div>`;
    $('strum-list').appendChild(d);
    return { root: d, bar: d.querySelector('i'), cv: d.querySelector('.cv'), cls: '' };
  });

  // ---------- Layout ----------
  let W = 0, H = 0, DPR = 1, hy = 0, gy = 0, zw = 0, zh = 0, zdpr = 1;
  const forest = document.createElement('canvas');
  const gradCache = new Map();
  let skyGrad = null, fadeGrad = null;

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    sky.width = Math.round(W * DPR); sky.height = Math.round(H * DPR);
    const top = $('ground').getBoundingClientRect().top;
    gy = Math.max(H * 0.55, top - 4);
    hy = gy - Math.max(80, H * 0.13);
    zdpr = window.devicePixelRatio || 1;
    zw = zoom.clientWidth; zh = zoom.clientHeight;
    zoom.width = Math.round(zw * zdpr); zoom.height = Math.round(zh * zdpr);
    gradCache.clear();
    sx.setTransform(DPR, 0, 0, DPR, 0, 0);
    skyGrad = sx.createLinearGradient(0, 0, 0, H);
    skyGrad.addColorStop(0, '#02050d'); skyGrad.addColorStop(0.5, '#061226'); skyGrad.addColorStop(1, '#0a1a30');
    fadeGrad = sx.createLinearGradient(0, 0, 0, hy * 0.55);
    fadeGrad.addColorStop(0, 'rgba(2,5,13,0.85)'); fadeGrad.addColorStop(1, 'rgba(2,5,13,0)');
    drawForest();
  }

  function drawForest() {
    forest.width = sky.width; forest.height = sky.height;
    const c = forest.getContext('2d');
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    const far = gy - (gy - hy) * 0.1;
    layer(c, 1, far, (gy - hy) * 0.35, (gy - hy) * 0.6, '#0b1a33', 'rgba(170,205,240,0.22)', 1.3);
    const g = c.createLinearGradient(0, gy - 10, 0, H);
    g.addColorStop(0, '#22344f'); g.addColorStop(0.12, '#111f36'); g.addColorStop(1, '#050a15');
    c.fillStyle = g; c.beginPath(); c.moveTo(0, H); c.lineTo(0, gy);
    for (let x = 0; x <= W + 8; x += 8) c.lineTo(x, gy - 5 * Math.sin(x * 0.012 + 1) - 3 * Math.sin(x * 0.031));
    c.lineTo(W, H); c.closePath(); c.fill();
    // The near tree line is drawn in 3D by santa.js (snowy spruces lit by the aurora).
  }
  function layer(c, seed, base, hmin, hmax, fill, snow, density) {
    let x = -10 - 20 * hash(seed), i = 0;
    while (x < W + 30) {
      const r = hash(seed * 101 + i * 7.3);
      const h = hmin + (hmax - hmin) * r;
      spruce(c, x, base + r * 4, h, fill, snow);
      x += h * (0.22 + 0.34 * hash(seed * 77 + i * 3.1)) / density;
      i++;
    }
  }
  function spruce(c, x, base, h, fill, snow) {
    const w = h * 0.46, tiers = 6;
    c.fillStyle = fill;
    c.fillRect(x - h * 0.02, base - h * 0.1, h * 0.04, h * 0.12);
    c.strokeStyle = snow; c.lineWidth = 1.2; c.lineCap = 'round';
    for (let k = 0; k < tiers; k++) {
      const yb = base - h * (0.06 + 0.14 * k);
      const wk = w * (1 - (k / tiers) * 0.82) / 2;
      const yt = k === tiers - 1 ? base - h : yb - h * 0.27;
      c.beginPath(); c.moveTo(x - wk, yb); c.lineTo(x + wk, yb); c.lineTo(x, yt); c.closePath(); c.fill();
      // frosted branch tips
      c.beginPath();
      c.moveTo(x - wk * 0.95, yb - 0.5); c.lineTo(x - wk * 0.45, yb - (yb - yt) * 0.42);
      c.moveTo(x + wk * 0.95, yb - 0.5); c.lineTo(x + wk * 0.55, yb - (yb - yt) * 0.38);
      c.stroke();
    }
  }

  const xOf = (hz) => W * Math.log(hz / FMIN) / LR;

  function beamGrad(rgb) {
    let g = gradCache.get(rgb);
    if (!g) {
      g = sx.createLinearGradient(0, hy, 0, 0);
      g.addColorStop(0, `rgba(${rgb},0.9)`); g.addColorStop(0.5, `rgba(${rgb},0.25)`); g.addColorStop(1, `rgba(${rgb},0)`);
      gradCache.set(rgb, g);
    }
    return g;
  }

  // ---------- Aurora waterfall (ring buffer of rows) ----------
  const COLS = 512, ROWS = 240;
  const wf = document.createElement('canvas'); wf.width = COLS; wf.height = ROWS;
  const wx = wf.getContext('2d');
  wx.fillStyle = '#000'; wx.fillRect(0, 0, COLS, ROWS);
  const glow = document.createElement('canvas'); glow.width = 160; glow.height = 96;
  const gx = glow.getContext('2d');
  const rowImg = wx.createImageData(COLS, 1);
  let ring = 0;
  const colLo = new Int32Array(COLS), colHi = new Int32Array(COLS);
  let colBin = -1, colN = -1;
  const colV = new Float32Array(COLS), colS = new Float32Array(COLS), lineV = new Float32Array(COLS);

  // Tint: columns near the harmonics of each sounding string take that string's aurora colour.
  const tintR = new Float32Array(COLS), tintG = new Float32Array(COLS), tintB = new Float32Array(COLS), tintW = new Float32Array(COLS);
  let tintList = [];
  function buildTint() {
    tintW.fill(0);
    const sig = COLS * 0.006;
    for (const { hz, rgb } of tintList) {
      const [r, g, b] = rgb.split(',').map(Number);
      for (let k = 1; k <= 8; k++) {
        const f = hz * k; if (f < FMIN || f > FMAX) continue;
        const cc = (COLS * Math.log(f / FMIN)) / LR;
        const lo = Math.max(0, Math.floor(cc - 4 * sig)), hi = Math.min(COLS - 1, Math.ceil(cc + 4 * sig));
        for (let c = lo; c <= hi; c++) {
          const d = (c - cc) / sig, w = Math.exp(-0.5 * d * d) * (k === 1 ? 1 : 0.85);
          if (w > tintW[c]) { tintW[c] = w; tintR[c] = r; tintG[c] = g; tintB[c] = b; }
        }
      }
    }
  }

  function pushRow(spec, gain) {
    const n = spec.db.length;
    if (spec.binHz !== colBin || n !== colN) {
      colBin = spec.binHz; colN = n;
      for (let c = 0; c < COLS; c++) {
        const lo = Math.floor(FMIN * Math.exp((c / COLS) * LR) / colBin);
        const hi = Math.floor(FMIN * Math.exp(((c + 1) / COLS) * LR) / colBin);
        colLo[c] = clamp(lo, 0, n - 1); colHi[c] = clamp(Math.max(lo, hi), 0, n - 1);
      }
    }
    const db = spec.db;
    for (let c = 0; c < COLS; c++) {
      let m = -300;
      for (let b = colLo[c]; b <= colHi[c]; b++) if (db[b] > m) m = db[b];
      colV[c] = clamp((R.norm(spec, m) - 0.12) / 0.88, 0, 1);
    }
    for (let c = 0; c < COLS; c++) {
      const a = colV[c - 2] || 0, b = colV[c - 1] || 0, d = colV[c + 1] || 0, e = colV[c + 2] || 0;
      colS[c] = Math.max(colV[c], a * 0.06 + b * 0.18 + colV[c] * 0.52 + d * 0.18 + e * 0.06);
      lineV[c] += (colV[c] - lineV[c]) * 0.45;
    }
    writeRow(gain);
  }
  function writeRow(gain) {
    const px = rowImg.data;
    for (let c = 0; c < COLS; c++) {
      const v = Math.pow(colS[c], 1.25) * gain;
      let r, g, b;
      if (v < 0.5) { const t = v * 2; r = 40; g = 240 - 30 * t; b = 150 + 85 * t; }
      else { const t = (v - 0.5) * 2; r = 40 + 150 * t; g = 210 - 100 * t; b = 235 + 20 * t; }
      const tw = tintW[c];
      if (tw > 0) { const m = Math.min(1, tw * 1.1); r += (tintR[c] - r) * m; g += (tintG[c] - g) * m; b += (tintB[c] - b) * m; }
      const k = Math.min(1, v * 1.25);
      const o = c * 4;
      px[o] = r * k; px[o + 1] = g * k; px[o + 2] = b * k; px[o + 3] = 255;
    }
    ring = (ring + 1) % ROWS;
    wx.putImageData(rowImg, 0, ring);
  }
  function fadeRow() { for (let c = 0; c < COLS; c++) { colS[c] *= 0.9; lineV[c] *= 0.9; } writeRow(1); }

  function drawWaterfall(ctx, w, h) {
    const old = ring + 1, nA = ROWS - old;
    const hA = (h * nA) / ROWS;
    if (nA > 0) ctx.drawImage(wf, 0, old, COLS, nA, 0, 0, w, hA);
    ctx.drawImage(wf, 0, 0, COLS, ring + 1, 0, hA, w, h - hA);
  }

  // ---------- State ----------
  let frame = null, lastT = performance.now(), started = false;
  const sm = new Float64Array(6); const smOk = new Uint8Array(6);
  let lastSingle = -1, tuneSince = 0, lastShot = -1e9, shotIdx = 0, shot = null, beatPhase = 0;
  const tunedSet = new Set();
  // Santa cheers every time a string is hit in tune: armed again when you move to a string or drift > 6 c.
  const armed = [true, true, true, true, true, true];
  let prevLevel = 0, cheeredChord = '';

  // While Santa's ho-ho-ho plays through the speaker (santa.js sets window.__santaHoldUntil), keep the last
  // reading: the laugh must never show up as a guitar note. Smoothing restarts on every mode change.
  let lastMode = '';
  R.subscribe((f) => {
    if (performance.now() < (window.__santaHoldUntil || 0)) return;
    if (f && f.mode !== lastMode) { lastMode = f.mode; smOk.fill(0); }
    frame = f; R.fillJuryFields(f);
  });

  function smooth(i, c, dt) {
    if (!smOk[i]) { sm[i] = c; smOk[i] = 1; return c; }
    sm[i] += (c - sm[i]) * (1 - Math.exp(-dt / 0.15));
    return sm[i];
  }

  // One-shot "string got in tune" event for the Santa overlay (sound + swoop). Fires once per string:
  let allStrumTuned = false;
  function celebrate(key, string) {
    window.dispatchEvent(new CustomEvent('aurora:tuned', { detail: { key, string } }));
  }

  function shoot(now) {
    if (now - lastShot < 2500) return;
    lastShot = now; shotIdx++;
    shot = {
      t0: now,
      x0: W * (0.1 + 0.4 * hash(shotIdx * 3.7)), y0: hy * (0.06 + 0.16 * hash(shotIdx * 5.1)),
      dx: W * (0.45 + 0.2 * hash(shotIdx * 1.3)), dy: hy * (0.22 + 0.15 * hash(shotIdx * 2.9)),
    };
  }

  // ---------- Hero / DOM per frame ----------
  const MODE_FI = { single: 'Vire', beat: 'Huojunta', strum: 'Rämpytys', chord: 'Sointu', silent: 'Kuuntelen' };
  let heroMode = '';

  function updateDom(f, dt, now) {
    const mode = f ? f.mode || 'silent' : 'silent';
    if (mode !== 'single' && mode !== 'chord') hero.style.removeProperty('--sc');
    if (mode === 'silent') { armed.fill(true); prevLevel = 0; cheeredChord = ''; }
    setT(el.pill, started ? MODE_FI[mode] || mode : 'Valmiina');
    let tuned = false, active = -1;
    const chipState = new Array(6).fill('');
    const chipText = new Array(6).fill('');

    if (mode === 'single' && f.string && f.cents != null) {
      const s = f.string; active = s.index;
      if (lastSingle !== s.index) { smOk[s.index] = 0; lastSingle = s.index; tuneSince = now; armed[s.index] = true; }
      // A new pluck (level jumps up) or a note that has died away re-arms the cheer, so Santa cheers again.
      const lvl = f.level != null ? f.level : 0;
      if (f.held || (lvl > 0.15 && lvl > prevLevel * 1.6)) armed[s.index] = true;
      prevLevel = lvl;
      const c = smooth(s.index, f.cents, dt);
      tuned = !!f.inTune;
      setT(el.label, `${s.label}. kieli · ${f.hz != null ? f.hz.toFixed(1) : '--'} Hz`);
      setT(el.big, s.name);
      hero.style.setProperty('--sc', `rgb(${STR_COL[s.index]})`);
      setH(el.sub, `${fmtC(c)}<small>snt</small>`);
      setT(el.state, tuned ? 'Vireessä' : c < 0 ? 'matala – kiristä' : 'korkea – löysää');
      el.dot.style.transform = `translateX(${(clamp(c, -50, 50) / 50) * (el.dot.parentNode.clientWidth / 2)}px)`;
      chipText[s.index] = fmtC(c);
      if (tuned) {
        if (now - tuneSince > 250) { if (armed[s.index]) { armed[s.index] = false; celebrate('s' + s.index, s); } tunedSet.add(s.index); shoot(now); }
      } else { tuneSince = now; if (Math.abs(c) > 6) armed[s.index] = true; if (Math.abs(c) > 10) tunedSet.delete(s.index); }
    } else if (mode === 'beat') {
      const b = f.beatHz != null ? f.beatHz : 0;
      tuned = b < 0.1;
      if (f.string) active = f.string.index;
      const p = f.pair || [];
      setT(el.label, p.length === 2 ? `${p[0].label} ↔ ${p[1].label}` : 'Huojunta');
      setH(el.big, `${b.toFixed(1)}<span style="font-size:.35em;margin-left:.15em">Hz</span>`);
      setT(el.sub, p.length === 2 ? `${p[0].hz.toFixed(1)} ↔ ${p[1].hz.toFixed(1)} Hz` : '');
      setT(el.state, tuned ? 'Vireessä – ei huojuntaa' : b < 1 ? 'hidas huojunta – melkein' : 'huojuu – säädä hitaasti');
      const c = f.cents != null ? f.cents : 0;
      el.dot.style.transform = `translateX(${(clamp(c, -50, 50) / 50) * (el.dot.parentNode.clientWidth / 2)}px)`;
      if (tuned && f.inTune) shoot(now);
    } else if (mode === 'strum' || mode === 'chord') {
      const ps = f.pitches || [];
      let ok = 0, worst = null;
      for (const p of ps) {
        if (!p.string) continue;
        const i = p.string.index;
        const c = smooth(i, p.cents, dt);
        if (p.inTune) ok++;
        chipState[i] = p.inTune ? 'ok' : 'on';
        chipText[i] = fmtC(c);
        if (mode === 'strum') {
          if (p.inTune) tunedSet.add(i); else if (Math.abs(c) > 10) tunedSet.delete(i);
          if (!worst || Math.abs(c) > Math.abs(worst.c)) worst = { s: p.string, c };
        }
      }
      if (mode === 'strum') {
        setT(el.label, 'Rämpytys · kaikki kielet');
        setT(el.big, `${ok}/${ps.length || 6}`);
        setT(el.sub, 'kieltä vireessä');
        tuned = ps.length > 0 && ok === ps.length;
        setT(el.state, tuned ? 'Vireessä – kaikki kielet' : worst ? `eniten pielessä: ${worst.s.label}. ${worst.s.name} ${fmtC(worst.c)} snt` : '');
        for (let i = 0; i < 6; i++) {
          const p = ps.find((q) => q.string && q.string.index === i);
          const r = rows[i];
          if (!p) { setT(r.cv, '–'); r.bar.style.width = '0'; continue; }
          const c = sm[i];
          const w = (clamp(Math.abs(c), 0, 50) / 50) * 50;
          r.bar.className = c >= 0 ? 'plus' : 'minus';
          r.bar.style.left = c >= 0 ? '50%' : `${50 - w}%`;
          r.bar.style.width = `${w}%`;
          setT(r.cv, `${fmtC(c)} c`);
          const cls = 'srow' + (p.inTune ? ' ok' : '');
          if (r.cls !== cls) { r.cls = cls; r.root.className = cls; }
        }
        if (tuned) { if (!allStrumTuned) celebrate('strum', null); allStrumTuned = true; shoot(now); }
        else if (ok < ps.length - 1) allStrumTuned = false;
      } else {
        const ch = f.chord;
        setT(el.label, ch ? 'Sointu tunnistettu' : 'Sointu');
        setT(el.big, ch ? ch.name : '…');
        setT(el.sub, ch ? (ch.tones && ch.tones.length ? ch.tones.join(' · ') : ch.notes.map((h) => Math.round(h)).join(' · ') + ' Hz') : '');
        setT(el.state, ch ? `${ch.notes.length} säveltä · ${ch.notes.map((h) => h.toFixed(0)).join(' ')} Hz` : 'tunnistan soinnun…');
        hero.style.setProperty('--sc', 'rgb(255,205,95)');
        // Santa cheers for each newly recognised chord, and again on a fresh strum of it.
        const lvl = f.level != null ? f.level : 0;
        if (lvl > 0.15 && lvl > prevLevel * 1.6) cheeredChord = '';
        prevLevel = lvl;
        if (ch && ch.name !== cheeredChord) { cheeredChord = ch.name; celebrate('chord-' + ch.name, null); shoot(now); }
        tuned = !!ch;
      }
    } else {
      setT(el.label, started ? 'Kuuntelen' : 'Valmiina');
      setT(el.big, '');
      setT(el.sub, started ? 'Soita yksi kieli' : '');
      setT(el.state, '');
    }

    const cls = `mode-${mode}` + (tuned && mode !== 'silent' ? ' tuned' : '');
    if (heroMode !== cls) { heroMode = cls; hero.className = cls; }
    for (let i = 0; i < 6; i++) {
      let st = chipState[i];
      if (i === active) st = tuned ? 'on ok' : 'on';
      else if (!st && tunedSet.has(i)) st = 'ok';
      const c = 'chip ' + st;
      if (chips[i].cls !== c) { chips[i].cls = c; chips[i].root.className = c; }
      setT(chips[i].c, chipText[i] || (tunedSet.has(i) ? '✓' : ''));
    }
    return { mode, active, tuned };
  }

  // ---------- Sky drawing ----------
  function drawSky(f, t, info) {
    const c = sx;
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    c.fillStyle = skyGrad; c.fillRect(0, 0, W, H);

    // background stars
    for (let i = 0; i < 90; i++) {
      const x = hash(i * 1.7) * W, y = hash(i * 2.3 + 9) * hy * 0.95;
      const tw = reduce ? 0.6 : 0.45 + 0.4 * Math.sin(t * (0.6 + hash(i) * 1.6) + i);
      c.globalAlpha = tw * (0.35 + 0.65 * hash(i * 4.1));
      const s = 0.6 + 1.1 * hash(i * 5.7);
      c.fillStyle = '#dfeaff'; c.fillRect(x, y, s, s);
    }

    // aurora: waterfall with additive blend, pulsing in beat mode
    let pulse = 1;
    if (info.mode === 'beat' && f.beatHz > 0.05 && !reduce) pulse = 0.55 + 0.45 * (0.5 + 0.5 * Math.cos(beatPhase));
    c.globalCompositeOperation = 'lighter';
    c.imageSmoothingEnabled = true;
    c.globalAlpha = 0.85 * pulse;
    drawWaterfall(c, W, hy);
    gx.clearRect(0, 0, glow.width, glow.height);
    drawWaterfall(gx, glow.width, glow.height);
    c.globalAlpha = 0.55 * pulse;
    c.drawImage(glow, 0, -hy * 0.04, W, hy * 1.1);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    c.fillStyle = fadeGrad; c.fillRect(0, 0, W, hy * 0.55);

    // harmonic cursor families as starlight beams
    c.globalCompositeOperation = 'lighter';
    if (f && info.mode === 'single' && f.harmonics) beams(f.harmonics, f.string ? STR_COL[f.string.index] : '225,240,255', 1);
    else if (f && info.mode === 'beat') {
      if (f.harmonics) beams(f.harmonics, '200,160,255', 0.8);
      if (f.pair) for (const p of f.pair) beams([p.hz], '255,220,150', 0.9);
    } else if (f && info.mode === 'strum') {
      for (const p of f.pitches || []) if (p.string) beams([1, 2, 3, 4].map((k) => p.hz * k), STR_COL[p.string.index], 0.7);
    } else if (f && info.mode === 'chord' && f.chord) {
      const ps = (f.pitches || []).filter((p) => p.string);
      if (ps.length) for (const p of ps) beams([p.hz, p.hz * 2, p.hz * 3], STR_COL[p.string.index], 0.9);
      else for (const h of f.chord.notes) beams([h, h * 2], '255,215,130', 0.9);
    }

    // beat: envelope spectrum as a glowing curve across the sky
    if (f && info.mode === 'beat' && f.envelope) drawEnvelope(f);

    // live spectrum along the horizon
    c.globalCompositeOperation = 'lighter';
    const amp = (gy - hy) * 0.9;
    c.beginPath();
    for (let i = 0; i < COLS; i++) {
      const x = ((i + 0.5) / COLS) * W, y = hy - lineV[i] * amp;
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(92,242,176,0.18)'; c.lineWidth = 6; c.stroke();
    c.strokeStyle = 'rgba(190,255,230,0.85)'; c.lineWidth = 1.2; c.stroke();

    // horizon line + target stars for the six strings
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = 'rgba(200,225,255,0.12)'; c.fillRect(0, hy, W, 1);
    c.font = '600 10px -apple-system, system-ui, sans-serif'; c.textAlign = 'center';
    for (const s of G) {
      const x = xOf(s.hz);
      const on = s.index === info.active || (f && (info.mode === 'strum' || info.mode === 'chord') && (f.pitches || []).some((p) => p.string && p.string.index === s.index));
      const ok = (on && info.tuned) || (!on && tunedSet.has(s.index));
      star(x, hy, on ? 6 : 3.5, ok ? '#ffd98a' : on ? '#ffffff' : 'rgba(205,225,255,0.7)', on);
      c.fillStyle = ok ? 'rgba(255,217,138,0.9)' : 'rgba(215,230,255,0.6)';
      c.fillText(s.name, x, hy + 18);
    }

    c.drawImage(forest, 0, 0, W, H);

    // gentle snowfall
    c.fillStyle = '#f2f7ff';
    for (let i = 0; i < 46; i++) {
      const sp = 10 + 22 * hash(i * 3.3);
      const tt = reduce ? 0 : t;
      const y = ((hash(i * 6.1) * (H + 20) + tt * sp) % (H + 20)) - 10;
      const x = hash(i * 8.9) * W + Math.sin(tt * 0.5 + i) * 12;
      const r = 0.6 + 1.4 * hash(i * 2.2);
      c.globalAlpha = 0.25 + 0.45 * hash(i * 9.4);
      c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill();
    }
    c.globalAlpha = 1;

    // shooting star when a string is tuned
    if (shot) {
      const p = (performance.now() - shot.t0) / 1100;
      if (p >= 1) shot = null;
      else if (reduce) {
        c.globalAlpha = 1 - p;
        star(shot.x0 + shot.dx * 0.5, shot.y0 + shot.dy * 0.5, 9, '#fff3cf', true);
        c.globalAlpha = 1;
      } else {
        const e = 1 - Math.pow(1 - p, 2);
        const hx = shot.x0 + shot.dx * e, hyy = shot.y0 + shot.dy * e;
        const len = 140 * (1 - p * 0.5);
        const ux = shot.dx / Math.hypot(shot.dx, shot.dy), uy = shot.dy / Math.hypot(shot.dx, shot.dy);
        const g = c.createLinearGradient(hx, hyy, hx - ux * len, hyy - uy * len);
        g.addColorStop(0, `rgba(255,245,215,${1 - p})`); g.addColorStop(1, 'rgba(255,245,215,0)');
        c.strokeStyle = g; c.lineWidth = 2.2; c.lineCap = 'round';
        c.beginPath(); c.moveTo(hx, hyy); c.lineTo(hx - ux * len, hyy - uy * len); c.stroke();
        c.globalAlpha = 1 - p;
        star(hx, hyy, 7, '#fffbe8', true);
        c.globalAlpha = 1;
      }
    }

    function beams(list, rgb, strength) {
      c.fillStyle = beamGrad(rgb);
      for (let k = 0; k < list.length; k++) {
        const x = xOf(list[k]);
        if (x < 0 || x > W) continue;
        const a = strength / (1 + k * 0.55);
        c.globalAlpha = a * 0.22; c.fillRect(x - 7, 0, 14, hy);
        c.globalAlpha = a * 0.8; c.fillRect(x - 0.75, 0, 1.5, hy);
      }
      c.globalAlpha = 1;
    }
  }

  function star(x, y, r, col, glowOn) {
    const c = sx;
    if (glowOn) {
      const g = c.createRadialGradient(x, y, 0, x, y, r * 3);
      g.addColorStop(0, col.startsWith('#ffd') ? 'rgba(255,217,138,0.55)' : 'rgba(220,240,255,0.5)');
      g.addColorStop(1, 'rgba(220,240,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 3, 0, 6.2832); c.fill();
    }
    c.fillStyle = col;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2, rr = i % 2 ? r * 0.28 : r;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i) c.lineTo(px, py); else c.moveTo(px, py);
    }
    c.closePath(); c.fill();
  }

  function drawEnvelope(f) {
    const c = sx, env = f.envelope, db = env.db;
    const maxHz = 12, n = Math.min(db.length, Math.floor(maxHz / env.binHz));
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < n; i++) { if (db[i] < lo) lo = db[i]; if (db[i] > hi) hi = db[i]; }
    if (!(hi > lo)) return;
    hi = Math.max(hi, lo + 20);
    const x0 = W * 0.08, x1 = W * 0.92, base = hy * 0.92, h = hy * 0.28;
    c.globalCompositeOperation = 'lighter';
    c.beginPath();
    for (let i = 1; i < n; i++) {
      const x = x0 + ((i * env.binHz) / maxHz) * (x1 - x0), y = base - ((db[i] - lo) / (hi - lo)) * h;
      if (i > 1) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.strokeStyle = 'rgba(184,140,255,0.25)'; c.lineWidth = 7; c.stroke();
    c.strokeStyle = 'rgba(225,205,255,0.95)'; c.lineWidth = 1.5; c.stroke();
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = 'rgba(220,210,255,0.55)'; c.font = '10px -apple-system, system-ui, sans-serif'; c.textAlign = 'center';
    for (let hz = 0; hz <= maxHz; hz += 2) c.fillText(`${hz}`, x0 + (hz / maxHz) * (x1 - x0), base + 13);
    c.textAlign = 'left'; c.fillText('verhokäyrän spektri, Hz', x0, base - h - 6);
    if (f.beatHz > 0.05) {
      const bx = x0 + (Math.min(f.beatHz, maxHz) / maxHz) * (x1 - x0);
      c.fillStyle = 'rgba(255,217,138,0.9)'; c.fillRect(bx - 0.5, base - h, 1, h);
    }
  }

  // ---------- Zoom band (±60 cents around the current string) ----------
  function drawZoom(f, info) {
    const c = zx;
    c.setTransform(zdpr, 0, 0, zdpr, 0, 0);
    c.clearRect(0, 0, zw, zh);
    let target = null, hz = null;
    if (f && (info.mode === 'single' || info.mode === 'beat') && f.string) { target = f.string; hz = f.hz; }
    else if (f && info.mode === 'strum' && f.pitches && f.pitches.length) {
      let w = null; for (const p of f.pitches) if (p.string && (!w || Math.abs(p.cents) > Math.abs(w.cents))) w = p;
      if (w) { target = w.string; hz = w.hz; }
    }
    const RANGE = 60, mid = zw / 2, toX = (ct) => mid + (ct / RANGE) * (zw / 2 - 8);
    c.fillStyle = 'rgba(255,217,138,0.12)'; c.fillRect(toX(-5), 0, toX(5) - toX(-5), zh);
    c.fillStyle = 'rgba(255,217,138,0.85)'; c.fillRect(mid - 0.5, 0, 1, zh);
    c.font = '9px -apple-system, system-ui, sans-serif'; c.fillStyle = 'rgba(215,230,255,0.45)';
    c.textAlign = 'center';
    for (const ct of [-50, -25, 25, 50]) { c.fillRect(toX(ct) - 0.5, zh - 5, 1, 5); c.fillText(fmtC(ct), toX(ct), zh - 7); }
    if (!target || !f.spectrum) {
      c.textAlign = 'left'; c.fillStyle = 'rgba(215,230,255,0.5)'; c.font = '11px -apple-system, system-ui, sans-serif';
      c.fillText('Tarkka kaista ± 60 snt', 10, 16);
      return;
    }
    const spec = f.spectrum;
    c.beginPath(); c.moveTo(0, zh);
    for (let x = 0; x <= zw; x += 1.5) {
      const ct = ((x - mid) / (zw / 2 - 8)) * RANGE;
      const v = R.norm(spec, R.dbAt(spec, target.hz * Math.pow(2, ct / 1200)));
      c.lineTo(x, zh - 4 - v * (zh - 10));
    }
    c.lineTo(zw, zh); c.closePath();
    const g = c.createLinearGradient(0, 0, 0, zh);
    g.addColorStop(0, 'rgba(92,242,176,0.75)'); g.addColorStop(1, 'rgba(71,214,232,0.05)');
    c.fillStyle = g; c.fill();
    if (hz) {
      const ct = clamp(1200 * Math.log2(hz / target.hz), -RANGE, RANGE);
      c.fillStyle = info.tuned ? '#ffd98a' : '#ffffff'; c.fillRect(toX(ct) - 1, 0, 2, zh);
    }
    c.textAlign = 'left'; c.fillStyle = 'rgba(230,240,255,0.8)'; c.font = '600 11px -apple-system, system-ui, sans-serif';
    c.fillText(`${target.label}. ${target.name}  ${target.hz.toFixed(2)} Hz`, 10, 15);
  }

  // ---------- Main loop ----------
  function loop(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    const t = now / 1000;
    const f = started ? frame : null;
    document.body.classList.toggle('held', !!(f && f.held));
    const info = updateDom(f, dt, now);
    if (f && f.beatHz) beatPhase += 2 * Math.PI * f.beatHz * dt;
    tintList = [];
    if (f && f.mode === 'single' && f.string && f.hz) tintList.push({ hz: f.hz, rgb: STR_COL[f.string.index] });
    else if (f && f.mode === 'beat' && f.pair) f.pair.forEach((p, i) => tintList.push({ hz: p.hz, rgb: STR_COL[i ? 0 : 1] }));
    else if (f && (f.mode === 'strum' || f.mode === 'chord')) for (const p of f.pitches || []) if (p.string) tintList.push({ hz: p.hz, rgb: STR_COL[p.string.index] });
    buildTint();
    if (f && f.spectrum && f.mode !== 'silent') pushRow(f.spectrum, f.mode === 'beat' ? 1 : 0.95);
    else fadeRow();
    drawSky(f, t, info);
    drawZoom(f, info);
    requestAnimationFrame(loop);
  }

  // ---------- Start ----------
  async function begin(demo) {
    $('err').textContent = '';
    try {
      await (demo ? R.startDemo() : R.start());
      started = true;
      $('start').classList.add('gone');
      document.body.classList.add('started');
    } catch (e) {
      $('err').textContent = 'Mikrofoni ei auennut. Kokeile demoa.';
    }
  }
  $('go').addEventListener('click', () => begin(false));
  $('demo').addEventListener('click', (e) => { e.preventDefault(); begin(true); });

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();
  requestAnimationFrame(loop);
})();
