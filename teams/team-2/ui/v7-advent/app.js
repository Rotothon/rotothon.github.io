// v7-advent: advent-calendar tuner. Six doors (strings 6..1) open when their string sounds;
// tuned strings stay open with a gold check. Data comes only from window.RotoUI.
(() => {
  'use strict';
  const R = window.RotoUI;
  const G = R.GUITAR;
  const $ = (id) => document.getElementById(id);
  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  let reduce = mq.matches;
  if (mq.addEventListener) mq.addEventListener('change', (e) => { reduce = e.matches; });

  const FMIN = 60, FMAX = 1400, LR = Math.log(FMAX / FMIN);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // Deterministic pseudo-random (sin hash) for the snow.
  function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function fmtC(c) { const r = Math.round(c); if (!r) return '0'; return (r > 0 ? '+' : '−') + Math.abs(r); }
  const setT = (n, v) => { if (n.textContent !== v) n.textContent = v; };
  const setC = (n, v) => { if (n.className !== v) n.className = v; };
  const FAM = ['#8b2232', '#b5651d', '#7a6a1a', '#2f7d4f', '#2a5d8a', '#6a3d8a'];

  // ---------- Doors ----------
  const CHECK = '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#d9b45a"/><path d="M5.5 10.4l3 3 6-6.4" fill="none" stroke="#fff8e6" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const GIFT = '<svg viewBox="0 0 20 20"><rect x="3" y="8" width="14" height="10" rx="1.5" fill="#8b2232"/><rect x="2" y="5.5" width="16" height="3.5" rx="1" fill="#a52a3c"/><rect x="9" y="5.5" width="2" height="12.5" fill="#d9b45a"/><path d="M10 5.5C8 2 5 2.5 6 4.6 6.6 5.6 10 5.5 10 5.5zM10 5.5c2-3.5 5-3 4-.9-.6 1-4 .9-4 .9z" fill="none" stroke="#d9b45a" stroke-width="1.4"/></svg>';
  const doors = G.map((s) => {
    const d = document.createElement('div');
    d.className = 'door';
    d.innerHTML =
      `<div class="inside"><div class="in-top"><span class="in-name">${s.name}</span><span class="in-num">${s.label}. kieli</span></div>` +
      `<div class="badge">${CHECK}${GIFT}</div>` +
      `<div class="in-c">–</div><div class="gauge"><i class="zone"></i><i class="mid"></i><b></b></div></div>` +
      `<div class="leaf"><div class="f"><span class="num">${s.label}</span><span class="nm">${s.name}</span></div><div class="b"></div></div>`;
    $('doors').appendChild(d);
    return { root: d, c: d.querySelector('.in-c'), needle: d.querySelector('.gauge b'), cls: '', celebrateT: 0 };
  });

  // ---------- Strum rows ----------
  const srows = G.map((s) => {
    const d = document.createElement('div');
    d.className = 'srow';
    d.innerHTML = `<div class="nm">${s.label}<b>${s.name}</b></div><div class="bar"><i></i><u></u></div><div class="cv">–</div>`;
    $('s-rows').appendChild(d);
    return { root: d, bar: d.querySelector('i'), cv: d.querySelector('.cv') };
  });

  // ---------- Canvases ----------
  const cv = {};
  function fitCanvas(id) {
    const c = $(id), dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cv[id] = { c, ctx, w, h };
  }
  let colW = -1, colBin = -1, colN = -1, colLo = null, colHi = null, colV = null;
  const snowC = $('snow'), snowX = snowC.getContext('2d');
  let SW = 0, SH = 0;
  function resize() {
    ['spectrum', 'zoom', 'env'].forEach(fitCanvas);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    SW = window.innerWidth; SH = window.innerHeight;
    snowC.width = Math.round(SW * dpr); snowC.height = Math.round(SH * dpr);
    snowX.setTransform(dpr, 0, 0, dpr, 0, 0);
    colW = -1;
  }

  // ---------- State ----------
  let frame = null, started = false, lastT = performance.now();
  const sm = new Float64Array(6), smOk = new Uint8Array(6);
  const tuned = new Uint8Array(6);
  let curStr = -1, tuneSince = 0, offSince = 0;
  R.subscribe((f) => { frame = f; R.fillJuryFields(f); });

  function smooth(i, c, dt) {
    if (!smOk[i]) { sm[i] = c; smOk[i] = 1; return c; }
    sm[i] += (c - sm[i]) * (1 - Math.exp(-dt / 0.15));
    return sm[i];
  }
  function markTuned(i, now) {
    if (tuned[i]) return;
    tuned[i] = 1; doors[i].celebrateT = now;
  }

  // ---------- Mode carousel ----------
  const MODES = ['single', 'beat', 'strum', 'chord'];
  const cards = $('cards'), cardEls = Array.from(cards.children), tabs = Array.from($('tabs').children);
  let userUntil = 0, liveMode = '', pendingMode = '', pendingSince = 0, shownK = 0;
  const touch = () => { userUntil = performance.now() + 4000; };
  cards.addEventListener('touchstart', touch, { passive: true });
  cards.addEventListener('pointerdown', touch);
  cards.addEventListener('wheel', touch, { passive: true });
  function scrollToCard(k, smoothScroll) {
    cards.scrollTo({ left: cardEls[k].offsetLeft - cards.offsetLeft - 14, behavior: smoothScroll && !reduce ? 'smooth' : 'auto' });
  }
  tabs.forEach((b) => b.addEventListener('click', () => { touch(); scrollToCard(+b.dataset.k, true); }));
  cards.addEventListener('scroll', () => {
    const k = clamp(Math.round(cards.scrollLeft / (cardEls[0].offsetWidth + 12)), 0, 3);
    if (k !== shownK) { shownK = k; tabs.forEach((b, i) => b.classList.toggle('seen', i === k)); }
  }, { passive: true });
  tabs[0].classList.add('seen');

  function followMode(mode, now) {
    const k = MODES.indexOf(mode);
    if (k < 0) return;
    if (mode !== pendingMode) { pendingMode = mode; pendingSince = now; }
    if (mode !== liveMode && now - pendingSince > 250) {
      liveMode = mode;
      tabs.forEach((b, i) => b.classList.toggle('live', i === k));
      if (now > userUntil) scrollToCard(k, true);
    }
  }

  // ---------- Per-frame DOM ----------
  function updateDom(f, dt, now) {
    const mode = f ? f.mode || 'silent' : 'silent';
    if (started) followMode(mode, now);
    const sounding = new Uint8Array(6);
    const cents = new Array(6).fill(null);
    let singleOk = false;

    if (f && (mode === 'single' || mode === 'beat') && f.string && f.cents != null) {
      const s = f.string, i = s.index;
      if (curStr !== i) { smOk[i] = 0; curStr = i; tuneSince = now; offSince = now; }
      const c = smooth(i, f.cents, dt);
      sounding[i] = 1; cents[i] = c;
      singleOk = !!f.inTune;
      if (singleOk) { offSince = now; if (now - tuneSince > 400) markTuned(i, now); }
      else { tuneSince = now; if (Math.abs(c) > 10 && now - offSince > 600) tuned[i] = 0; }

      if (mode === 'single') {
        setT($('v-name'), s.name);
        setT($('v-num'), `${s.label}. kieli · ${s.hz.toFixed(2)} Hz`);
        setT($('v-hz'), f.hz != null ? `${f.hz.toFixed(2)} Hz` : '');
        setT($('v-c'), fmtC(c));
        $('v-needle').style.left = `${50 + clamp(c, -50, 50)}%`;
        setC($('v-needle').parentNode, singleOk ? 'gauge big ok' : 'gauge big');
        setT($('v-state'), singleOk ? 'Vireessä' : c < 0 ? 'Matala – kiristä hieman' : 'Korkea – löysää hieman');
        setC($('v-state'), singleOk ? 'state ok' : 'state');
      }
    }
    if (f && mode === 'beat') {
      const b = f.beatHz != null ? f.beatHz : 0;
      const p = f.pair || [];
      setT($('b-hz'), b.toFixed(1));
      setT($('b-pair'), p.length === 2 ? `${p[0].label} ${p[0].hz.toFixed(1)} ↔ ${p[1].label} ${p[1].hz.toFixed(1)} Hz` : '');
      const ok = b < 0.1;
      setT($('b-state'), ok ? 'Vireessä – ei huojuntaa' : b < 1 ? 'Hidas huojunta – melkein' : 'Huojuu – säädä hitaasti');
      setC($('b-state'), ok ? 'state ok' : 'state');
      drawEnv(f);
    }
    if (f && (mode === 'strum' || mode === 'chord')) {
      const ps = f.pitches || [];
      let ok = 0;
      for (const p of ps) {
        if (!p.string) continue;
        const i = p.string.index;
        const c = smooth(i, p.cents, dt);
        if (p.inTune) ok++;
        if (mode === 'strum') {
          sounding[i] = 1; cents[i] = c;
          if (p.inTune) markTuned(i, now); else if (Math.abs(c) > 10) tuned[i] = 0;
        }
      }
      if (mode === 'strum') {
        setT($('s-count'), `${ok}/${ps.length} vireessä`);
        for (let i = 0; i < 6; i++) {
          const r = srows[i], c = cents[i];
          if (c == null) { setT(r.cv, '–'); r.bar.style.width = '0'; continue; }
          const w = (clamp(Math.abs(c), 0, 50) / 50) * 50;
          setC(r.bar, c >= 0 ? 'plus' : 'minus');
          r.bar.style.left = c >= 0 ? '50%' : `${50 - w}%`;
          r.bar.style.width = `${w}%`;
          setT(r.cv, `${fmtC(c)} c`);
          setC(r.root, tuned[i] ? 'srow ok' : 'srow');
        }
      } else {
        setT($('c-name'), f.chord ? f.chord.name : '–');
        setT($('c-count'), f.chord ? `${f.chord.notes.length} säveltä` : '');
        const html = f.chord ? f.chord.notes.map((h) => `<span>${h.toFixed(1)} Hz</span>`).join('') : '';
        const cn = $('c-notes'); if (cn.__h !== html) { cn.__h = html; cn.innerHTML = html; }
        setT($('c-state'), f.chord ? 'Sointuun kuuluvat sävelet näkyvät kultaisina spektrissä' : 'Tunnistan soinnun…');
      }
    }
    if (!f || mode === 'silent') {
      setT($('v-state'), started ? 'Kuuntelen… soita yksi kieli' : 'Paina Aloita');
      setC($('v-state'), 'state');
    }

    // doors
    let nTuned = 0;
    for (let i = 0; i < 6; i++) {
      const d = doors[i];
      if (tuned[i]) nTuned++;
      const open = tuned[i] || sounding[i];
      const cel = now - d.celebrateT < 1300;
      setC(d.root, 'door' + (open ? ' open' : '') + (sounding[i] ? ' sounding' : '') + (tuned[i] ? ' tuned' : '') + (cel ? ' celebrate' : ''));
      if (cents[i] != null) {
        setT(d.c, `${fmtC(cents[i])} snt`);
        d.needle.style.left = `${50 + clamp(cents[i], -50, 50)}%`;
      } else if (tuned[i]) {
        setT(d.c, 'Vireessä');
        d.needle.style.left = '50%';
      }
    }
    setT($('prog-text'), `${nTuned}/6 viritetty`);
    $('prog-fill').style.width = `${(nTuned / 6) * 100}%`;
    return { mode, singleOk };
  }

  // ---------- Spectrum ----------
  const xOf = (hz, w) => (w * Math.log(hz / FMIN)) / LR;
  function columns(spec, w) {
    const n = spec.db.length, cols = Math.max(1, Math.floor(w / 1.5));
    if (cols !== colW || spec.binHz !== colBin || n !== colN) {
      colW = cols; colBin = spec.binHz; colN = n;
      colLo = new Int32Array(cols); colHi = new Int32Array(cols); colV = new Float32Array(cols);
      for (let c = 0; c < cols; c++) {
        const lo = Math.floor((FMIN * Math.exp((c / cols) * LR)) / colBin);
        const hi = Math.floor((FMIN * Math.exp(((c + 1) / cols) * LR)) / colBin);
        colLo[c] = clamp(lo, 0, n - 1); colHi[c] = clamp(Math.max(lo, hi), 0, n - 1);
      }
    }
    for (let c = 0; c < cols; c++) {
      let m = -300;
      for (let b = colLo[c]; b <= colHi[c]; b++) if (spec.db[b] > m) m = spec.db[b];
      const v = R.norm(spec, m);
      colV[c] += (v - colV[c]) * 0.6;
    }
    return cols;
  }

  function drawSpectrum(f, info) {
    const { ctx: c, w, h } = cv.spectrum;
    c.clearRect(0, 0, w, h);
    const base = h - 18, top = 12;
    // axis
    c.font = '9px -apple-system, system-ui, sans-serif'; c.textAlign = 'center';
    c.fillStyle = 'rgba(138,106,90,0.7)';
    for (const hz of [100, 200, 500, 1000]) { const x = xOf(hz, w); c.fillRect(x, top, 0.5, base - top); c.fillText(hz >= 1000 ? '1 kHz' : `${hz}`, x, top - 3); }
    c.fillStyle = 'rgba(58,26,20,0.25)'; c.fillRect(0, base, w, 1);

    const mode = info.mode;
    // chord highlight bands
    if (f && mode === 'chord' && f.chord) {
      for (const hz of f.chord.notes) {
        const x = xOf(hz, w);
        const g = c.createLinearGradient(x - 9, 0, x + 9, 0);
        g.addColorStop(0, 'rgba(217,180,90,0)'); g.addColorStop(0.5, 'rgba(217,180,90,0.45)'); g.addColorStop(1, 'rgba(217,180,90,0)');
        c.fillStyle = g; c.fillRect(x - 9, top, 18, base - top);
      }
    }
    // spectrum
    let cols = 0;
    if (f && f.spectrum) {
      cols = columns(f.spectrum, w);
      c.beginPath(); c.moveTo(0, base);
      for (let i = 0; i < cols; i++) c.lineTo(((i + 0.5) / cols) * w, base - colV[i] * (base - top));
      c.lineTo(w, base); c.closePath();
      const g = c.createLinearGradient(0, top, 0, base);
      g.addColorStop(0, 'rgba(139,34,50,0.55)'); g.addColorStop(1, 'rgba(217,180,90,0.12)');
      c.fillStyle = g; c.fill();
      c.beginPath();
      for (let i = 0; i < cols; i++) { const x = ((i + 0.5) / cols) * w, y = base - colV[i] * (base - top); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      c.strokeStyle = '#7a1626'; c.lineWidth = 1.2; c.lineJoin = 'round'; c.stroke();
    }
    // harmonic cursor families
    c.setLineDash([3, 3]); c.lineWidth = 1;
    const fam = (list, col) => {
      c.strokeStyle = col; c.fillStyle = col;
      list.forEach((hz, k) => {
        const x = xOf(hz, w); if (x < 0 || x > w) return;
        c.globalAlpha = 1 / (1 + k * 0.35);
        c.beginPath(); c.moveTo(x, top); c.lineTo(x, base); c.stroke();
      });
      c.globalAlpha = 1;
    };
    if (f && (mode === 'single' || mode === 'beat') && f.harmonics && f.harmonics.length) {
      fam(f.harmonics, '#b8892e');
      c.setLineDash([]); c.fillStyle = '#9a6c2a'; c.font = '600 9px -apple-system, system-ui, sans-serif';
      f.harmonics.forEach((hz, k) => { const x = xOf(hz, w); if (x > 6 && x < w - 6) c.fillText(`${k + 1}×`, x, base - 4 - (k % 2) * 10); });
    } else if (f && mode === 'strum') {
      for (const p of f.pitches || []) if (p.string) fam([1, 2, 3].map((k) => p.hz * k), FAM[p.string.index]);
    }
    c.setLineDash([]);
    if (f && mode === 'beat' && f.pair) {
      c.fillStyle = 'rgba(122,22,38,0.9)';
      for (const p of f.pair) { const x = xOf(p.hz, w); c.fillRect(x - 0.75, top, 1.5, base - top); }
    }
    // target markers for all six strings
    c.font = '600 10px -apple-system, system-ui, sans-serif'; c.textAlign = 'center';
    for (const s of G) {
      const x = xOf(s.hz, w);
      const on = (f && f.string && f.string.index === s.index && (mode === 'single' || mode === 'beat'));
      c.fillStyle = tuned[s.index] ? '#2f7d4f' : on ? '#7a1626' : '#b8892e';
      c.beginPath(); c.moveTo(x, base - 6); c.lineTo(x - 4, base + 1); c.lineTo(x + 4, base + 1); c.closePath(); c.fill();
      c.fillText(s.name, x, base + 13);
    }
  }

  function drawZoom(f, info) {
    const { ctx: c, w, h } = cv.zoom;
    c.clearRect(0, 0, w, h);
    let target = null, hz = null;
    if (f && (info.mode === 'single' || info.mode === 'beat') && f.string) { target = f.string; hz = f.hz; }
    else if (f && info.mode === 'strum') {
      let wst = null; for (const p of f.pitches || []) if (p.string && (!wst || Math.abs(p.cents) > Math.abs(wst.cents))) wst = p;
      if (wst) { target = wst.string; hz = wst.hz; }
    }
    const RANGE = 50, mid = w / 2, half = w / 2 - 8, toX = (ct) => mid + (ct / RANGE) * half;
    c.fillStyle = 'rgba(47,125,79,0.13)'; c.fillRect(toX(-5), 0, toX(5) - toX(-5), h);
    c.fillStyle = '#b8892e'; c.fillRect(mid - 0.5, 0, 1, h);
    c.font = '9px -apple-system, system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = 'rgba(138,106,90,0.8)';
    for (const ct of [-50, -25, 25, 50]) { c.fillRect(toX(ct) - 0.5, h - 4, 1, 4); c.fillText(fmtC(ct), toX(ct), h - 6); }
    const note = $('spec-note');
    if (!target || !f.spectrum) { setT(note, 'tarkka kaista ± 50 snt'); return; }
    setT(note, `zoom: ${target.label}. kieli ${target.name} ± 50 snt`);
    const spec = f.spectrum;
    c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w; x += 1.5) {
      const ct = ((x - mid) / half) * RANGE;
      c.lineTo(x, h - 3 - R.norm(spec, R.dbAt(spec, target.hz * Math.pow(2, ct / 1200))) * (h - 8));
    }
    c.lineTo(w, h); c.closePath();
    c.fillStyle = 'rgba(139,34,50,0.35)'; c.fill();
    if (hz) {
      const ct = clamp(1200 * Math.log2(hz / target.hz), -RANGE, RANGE);
      c.fillStyle = info.singleOk ? '#2f7d4f' : '#7a1626'; c.fillRect(toX(ct) - 1, 0, 2, h);
    }
    c.textAlign = 'left'; c.fillStyle = '#7a1626'; c.font = '600 10px -apple-system, system-ui, sans-serif';
    c.fillText(`${target.name} ${target.hz.toFixed(2)} Hz`, 6, 11);
  }

  function drawEnv(f) {
    const { ctx: c, w, h } = cv.env;
    c.clearRect(0, 0, w, h);
    const env = f.envelope; if (!env) return;
    const maxHz = 10, n = Math.min(env.db.length, Math.floor(maxHz / env.binHz));
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < n; i++) { const v = env.db[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (!(hi > lo)) return;
    hi = Math.max(hi, lo + 20);
    const base = h - 14;
    c.beginPath();
    for (let i = 1; i < n; i++) {
      const x = ((i * env.binHz) / maxHz) * w, y = base - ((env.db[i] - lo) / (hi - lo)) * (base - 4);
      if (i > 1) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.strokeStyle = '#7a1626'; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = 'rgba(138,106,90,0.8)'; c.font = '9px -apple-system, system-ui, sans-serif'; c.textAlign = 'center';
    for (let hz = 0; hz <= maxHz; hz += 2) c.fillText(`${hz} Hz`, clamp((hz / maxHz) * w, 14, w - 14), h - 2);
    if (f.beatHz > 0.05) { c.fillStyle = '#b8892e'; c.fillRect((Math.min(f.beatHz, maxHz) / maxHz) * w - 0.75, 0, 1.5, base); }
  }

  // ---------- Snow ----------
  function drawSnow(t) {
    const c = snowX;
    c.clearRect(0, 0, SW, SH);
    c.fillStyle = '#fff6e6';
    const tt = reduce ? 0 : t;
    for (let i = 0; i < 38; i++) {
      const sp = 8 + 18 * hash(i * 3.3);
      const y = ((hash(i * 6.1) * (SH + 20) + tt * sp) % (SH + 20)) - 10;
      const x = hash(i * 8.9) * SW + Math.sin(tt * 0.4 + i) * 10;
      c.globalAlpha = 0.12 + 0.3 * hash(i * 9.4);
      c.beginPath(); c.arc(x, y, 0.7 + 1.5 * hash(i * 2.2), 0, 6.2832); c.fill();
    }
    c.globalAlpha = 1;
  }

  // ---------- Loop ----------
  function loop(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    const f = started ? frame : null;
    document.body.classList.toggle('held', !!(f && f.held));
    const info = updateDom(f, dt, now);
    drawSpectrum(f, info);
    drawZoom(f, info);
    drawSnow(now / 1000);
    requestAnimationFrame(loop);
  }

  async function begin(demo) {
    $('err').textContent = '';
    try {
      await (demo ? R.startDemo() : R.start());
      started = true;
      $('start').classList.add('gone');
    } catch (e) {
      $('err').textContent = 'Mikrofoni ei auennut. Kokeile demoa.';
    }
  }
  $('go').addEventListener('click', () => begin(false));
  $('demo').addEventListener('click', (e) => { e.preventDefault(); begin(true); });
  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(loop);
})();
