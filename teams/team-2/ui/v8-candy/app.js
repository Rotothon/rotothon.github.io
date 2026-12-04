// v8-candy: playful candy-cane neon guitar tuner UI. Data only via window.RotoUI.
(function () {
  'use strict';
  const R = window.RotoUI;
  const $ = id => document.getElementById(id);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DPR = () => Math.min(3, window.devicePixelRatio || 1);
  const hash = n => { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const C = { red: '#ff2d55', red2: '#ff5c7a', white: '#fff6fb', mint: '#3dffb0', gold: '#ffd166', muted: '#b48fc4', plum: '#3b1650' };
  const STR_COLORS = ['#ff2d55', '#ff9f1c', '#ffd166', '#3dffb0', '#4cc9f0', '#c77dff'];
  const MODE_LABEL = { single: 'Yksi kieli', beat: 'Huojunta', strum: 'Kaikki kielet', chord: 'Sointu', silent: 'Kuuntelen…' };
  const FMIN = 65, FMAX = 1400;

  // ---------- canvas helpers ----------
  const canvases = {};
  function fit(id) {
    const cv = $(id), d = DPR();
    const w = Math.max(1, cv.clientWidth), h = Math.max(1, cv.clientHeight);
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const ctx = canvases[id] || (canvases[id] = cv.getContext('2d'));
    ctx.setTransform(d, 0, 0, d, 0, 0);
    return { ctx, w, h };
  }
  const xOfHz = (hz, w) => w * Math.log(hz / FMIN) / Math.log(FMAX / FMIN);
  const hzOfX = (x, w) => FMIN * Math.pow(FMAX / FMIN, x / w);

  // ---------- string pills ----------
  const pills = R.GUITAR.map(s => {
    const el = document.createElement('div');
    el.className = 'str';
    el.innerHTML = `<div class="n">${s.label}</div><div class="l">${s.name}</div>`;
    $('strings').appendChild(el);
    return el;
  });
  function bounce(el) { if (reduced || !el) return; el.classList.remove('bounce'); void el.offsetWidth; el.classList.add('bounce'); }

  // ---------- state ----------
  let frame = null, last = performance.now();
  let centsS = 0, centsHave = false, lastStr = -1, lastMode = '';
  let tunedHold = 0, celebrated = false;
  const done = new Set();
  let streak = 0;
  let specPrev = null;
  const particles = [];
  let burstN = 0;
  let beatPhase = 0;

  R.subscribe(f => { frame = f; R.fillJuryFields(f); });

  // ---------- start ----------
  async function begin(demo) {
    try {
      $('err').textContent = '';
      await (demo ? R.startDemo() : R.start());
      $('start').classList.add('hide');
    } catch (e) {
      $('err').textContent = 'Mikrofoni ei auennut: ' + (e && e.message ? e.message : e) + '. Kokeile demoa.';
    }
  }
  $('go').addEventListener('click', () => begin(false));
  $('demo').addEventListener('click', () => begin(true));
  if (location.hash === '#demo') begin(true); // autostart for screenshots/kiosk

  // ---------- confetti (peppermints) ----------
  function burst(x, y) {
    if (reduced) return;
    for (let i = 0; i < 34; i++) {
      const k = burstN * 97 + i;
      const a = hash(k) * Math.PI * 2, sp = 180 + hash(k + 3.1) * 420;
      particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 260, r: 5 + hash(k + 7.7) * 6, rot: hash(k + 1.3) * 6, vr: (hash(k + 2.9) - 0.5) * 12, life: 1.6 + hash(k + 5.5) });
    }
    burstN++;
  }
  function drawMint(ctx, x, y, r, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.red;
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r * 0.9, i * Math.PI / 3, i * Math.PI / 3 + Math.PI / 6); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }

  // ---------- background sparkles ----------
  function drawBg(t) {
    const { ctx, w, h } = fit('bg');
    ctx.clearRect(0, 0, w, h);
    const n = 46;
    for (let i = 0; i < n; i++) {
      const sx = hash(i + 0.5), sp = 8 + hash(i + 9.1) * 18;
      const x = (sx * w + Math.sin(t * 0.4 + i) * 12) % w;
      const y = reduced ? hash(i + 4.2) * h : ((hash(i + 4.2) * h + t * sp) % (h + 20)) - 10;
      const tw = 0.35 + 0.35 * Math.sin(t * 2 + i * 1.7);
      const r = 1 + hash(i + 2.2) * 2;
      ctx.fillStyle = `rgba(255,${i % 3 ? 246 : 170},${i % 3 ? 251 : 190},${tw})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // confetti lives on the bg canvas (full screen)
    const dt = 1 / 60;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += 900 * dt; p.vx *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
      if (p.life <= 0 || p.y > h + 30) { particles.splice(i, 1); continue; }
      ctx.globalAlpha = clamp(p.life, 0, 1);
      drawMint(ctx, p.x, p.y, p.r, p.rot);
      ctx.globalAlpha = 1;
    }
  }

  // ---------- candy cane ----------
  function caneStroke(ctx, pathFn, width) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = width; ctx.strokeStyle = '#fff'; ctx.setLineDash([]); pathFn(); ctx.stroke();
    ctx.lineCap = 'butt'; ctx.strokeStyle = C.red; ctx.setLineDash([width * 0.9, width * 0.9]); pathFn(); ctx.stroke();
    ctx.setLineDash([]); ctx.lineCap = 'round';
  }

  // ---------- dial (single) ----------
  function drawDial(ctx, w, h, t, cents, tuned, f) {
    const cx = w / 2, cy = h * 0.5, R0 = Math.min(w * 0.46, h * 0.46);
    // bullseye rings
    const rings = 5;
    for (let i = rings; i >= 1; i--) {
      ctx.beginPath(); ctx.arc(cx, cy, R0 * i / rings, 0, Math.PI * 2);
      ctx.fillStyle = tuned ? (i % 2 ? '#14523d' : '#0d3a2b') : (i % 2 ? '#3b1650' : '#2a0f3a');
      ctx.fill();
    }
    ctx.lineWidth = 3; ctx.strokeStyle = tuned ? C.mint : 'rgba(255,255,255,.12)';
    ctx.shadowColor = tuned ? C.mint : 'transparent'; ctx.shadowBlur = tuned ? 24 : 0;
    ctx.beginPath(); ctx.arc(cx, cy, R0, 0, Math.PI * 2); ctx.stroke(); ctx.shadowBlur = 0;
    // ticks -50..+50 on upper arc (±70°)
    const span = 70 * Math.PI / 180;
    for (let c = -50; c <= 50; c += 5) {
      const a = -Math.PI / 2 + (c / 50) * span;
      const major = c % 25 === 0;
      const r1 = R0 * 0.98, r2 = R0 * (major ? 0.84 : 0.9);
      ctx.strokeStyle = Math.abs(c) <= 5 ? C.mint : (major ? '#fff' : 'rgba(255,255,255,.4)');
      ctx.lineWidth = major ? 4 : 2;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
    }
    ctx.fillStyle = C.muted; ctx.font = '800 12px ui-rounded, -apple-system, system-ui'; ctx.textAlign = 'center';
    const lab = (c, txt) => { const a = -Math.PI / 2 + (c / 50) * span; ctx.fillText(txt, cx + Math.cos(a) * R0 * 0.72, cy + Math.sin(a) * R0 * 0.72 + 4); };
    lab(-50, 'matala'); lab(50, 'korkea');
    // green zone glow
    ctx.strokeStyle = C.mint; ctx.lineWidth = 8; ctx.globalAlpha = tuned ? 1 : 0.45;
    ctx.beginPath(); ctx.arc(cx, cy, R0 * 1.03, -Math.PI / 2 - span / 10, -Math.PI / 2 + span / 10); ctx.stroke(); ctx.globalAlpha = 1;
    if (cents == null) return;
    // candy cane needle, pivot at center bottom of dial
    const a = (clamp(cents, -50, 50) / 50) * span;
    const wob = reduced ? 0 : Math.sin(t * 18) * 0.004 * Math.min(1, Math.abs(cents) / 10);
    ctx.save(); ctx.translate(cx, cy + R0 * 0.55); ctx.rotate(a + wob);
    const L = R0 * 1.28, hk = R0 * 0.12;
    ctx.shadowColor = tuned ? C.mint : C.red; ctx.shadowBlur = 18;
    caneStroke(ctx, () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L); ctx.arc(hk, -L, hk, Math.PI, 0, false); ctx.lineTo(hk * 2, -L + hk * 0.9); }, 10);
    ctx.shadowBlur = 0;
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy + R0 * 0.55, 9, 0, Math.PI * 2); ctx.fill();
  }

  // ---------- beat view ----------
  function drawBeat(ctx, w, h, t, f) {
    const cx = w / 2, cy = h * 0.42, R0 = Math.min(w * 0.36, h * 0.36);
    const b = f.beatHz || 0;
    beatPhase += (1 / 60) * b;
    const pulse = b > 0.05 && !reduced ? 0.5 + 0.5 * Math.cos(2 * Math.PI * beatPhase) : 1;
    const ok = b < 0.1;
    ctx.beginPath(); ctx.arc(cx, cy, R0 * (0.82 + 0.18 * pulse), 0, Math.PI * 2);
    ctx.fillStyle = ok ? 'rgba(61,255,176,.16)' : `rgba(255,45,85,${0.12 + 0.2 * pulse})`; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = ok ? C.mint : C.red; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 20; ctx.stroke(); ctx.shadowBlur = 0;
    // envelope spectrum at the bottom
    const env = f.envelope; const y0 = h * 0.8, eh = h * 0.16, ex0 = 16, ew = w - 32, EMAX = 6;
    ctx.fillStyle = C.muted; ctx.font = '700 11px ui-rounded, -apple-system, system-ui'; ctx.textAlign = 'left';
    ctx.fillText('Verhokäyrän spektri 0–6 Hz', ex0, y0 - eh - 4);
    if (env && env.db) {
      ctx.beginPath();
      const n = Math.min(env.db.length, Math.floor(EMAX / env.binHz));
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < n; i++) { mn = Math.min(mn, env.db[i]); mx = Math.max(mx, env.db[i]); }
      const rng = Math.max(20, mx - mn);
      for (let i = 0; i < n; i++) {
        const x = ex0 + ew * (i * env.binHz) / EMAX, y = y0 - eh * clamp((env.db[i] - mn) / rng, 0, 1);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.lineWidth = 2.5; ctx.strokeStyle = C.gold; ctx.shadowColor = C.gold; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
    }
    ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ex0, y0); ctx.lineTo(ex0 + ew, y0); ctx.stroke();
    ctx.fillStyle = C.muted; for (let k = 0; k <= EMAX; k++) ctx.fillText(k + '', ex0 + ew * k / EMAX - 3, y0 + 12);
    if (b > 0.05) {
      const x = ex0 + ew * clamp(b / EMAX, 0, 1);
      caneStroke(ctx, () => { ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 - eh - 2); }, 4);
    }
  }

  // ---------- strum view: six rows, deviation bar anchored on a centre dot ----------
  function drawStrum(ctx, w, h, t, f) {
    const pit = new Array(6).fill(null);
    for (const p of f.pitches || []) if (p.string) pit[p.string.index] = p;
    const top = 8, rowH = (h - 56) / 6, lx = 44, rx = w - 64, cx = (lx + rx) / 2, half = (rx - lx) / 2;
    for (let i = 0; i < 6; i++) {
      const s = R.GUITAR[i], p = pit[i], y = top + rowH * (i + 0.5);
      ctx.fillStyle = 'rgba(42,15,58,.9)'; roundRect(ctx, 4, y - rowH * 0.42, w - 8, rowH * 0.84, rowH * 0.42); ctx.fill();
      ctx.textAlign = 'left'; ctx.font = '900 18px ui-rounded, -apple-system, system-ui'; ctx.fillStyle = '#fff';
      ctx.fillText(s.name, 14, y + 6);
      ctx.font = '800 10px ui-rounded, -apple-system, system-ui'; ctx.fillStyle = C.muted; ctx.fillText(s.label, 30, y + 6);
      ctx.fillStyle = 'rgba(61,255,176,.16)'; ctx.fillRect(cx - half * 5 / 50, y - 7, half * 10 / 50, 14);
      if (p) {
        const c = clamp(p.cents, -50, 50), len = half * c / 50;
        const col = p.inTune ? C.mint : (c >= 0 ? '#3dffb0' : '#ffb703');
        ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
        roundRect(ctx, Math.min(cx, cx + len), y - 5, Math.max(4, Math.abs(len)), 10, 5); ctx.fill(); ctx.shadowBlur = 0;
        ctx.textAlign = 'right'; ctx.font = '900 15px ui-rounded, -apple-system, system-ui'; ctx.fillStyle = p.inTune ? C.mint : '#fff';
        ctx.fillText(p.inTune ? 'OK' : fmtC(p.cents) + ' c', w - 12, y + 5);
      } else {
        ctx.textAlign = 'right'; ctx.font = '800 13px ui-rounded, -apple-system, system-ui'; ctx.fillStyle = C.muted; ctx.fillText('–', w - 12, y + 5);
      }
      if (p && p.inTune) drawMint(ctx, cx, y, 8, reduced ? 0 : t * 1.5);
      else { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, y, 5, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  // ---------- chord view ----------
  function drawChord(ctx, w, h, t, f) {
    const cx = w / 2, cy = h * 0.46, R0 = Math.min(w, h) * 0.38;
    const lit = new Array(6).fill(null);
    for (const p of f.pitches || []) if (p.string) lit[p.string.index] = p;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.beginPath(); ctx.arc(cx, cy, R0, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i - 2.5) * 0.42 + Math.PI;
      const x = cx + Math.cos(a - Math.PI) * R0, y = cy + Math.sin(a - Math.PI) * R0;
      const p = lit[i];
      ctx.beginPath(); ctx.arc(x, y, 17, 0, Math.PI * 2);
      ctx.fillStyle = p ? STR_COLORS[i] : '#2a0f3a'; ctx.shadowColor = STR_COLORS[i]; ctx.shadowBlur = p ? 18 : 0; ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = p ? '#1a0b22' : C.muted; ctx.font = '900 15px ui-rounded, -apple-system, system-ui'; ctx.textAlign = 'center';
      ctx.fillText(R.GUITAR[i].name, x, y + 5);
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  const fmtC = c => { const r = Math.round(c); return r === 0 ? '0' : (r > 0 ? '+' + r : '−' + Math.abs(r)); };

  // ---------- spectrum ----------
  function drawSpectrum(f, t, cents) {
    const { ctx, w, h } = fit('spectrum');
    ctx.clearRect(0, 0, w, h);
    const base = h - 22, top = 12, H = base - top;
    // grid: target markers for all six strings
    ctx.font = '800 11px ui-rounded, -apple-system, system-ui'; ctx.textAlign = 'center';
    for (const s of R.GUITAR) {
      const x = xOfHz(s.hz, w);
      const active = f && f.string && f.string.index === s.index && (f.mode === 'single' || f.mode === 'beat');
      ctx.strokeStyle = active ? 'rgba(255,209,102,.6)' : 'rgba(255,255,255,.1)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, base); ctx.stroke();
      ctx.fillStyle = active ? C.gold : C.muted;
      ctx.beginPath(); ctx.moveTo(x, base + 2); ctx.lineTo(x - 4, base + 8); ctx.lineTo(x + 4, base + 8); ctx.fill();
      ctx.fillText(s.name + s.label, x, base + 19);
    }
    if (!f || !f.spectrum) return;
    const spec = f.spectrum;
    const n = Math.ceil(w);
    if (!specPrev || specPrev.length !== n) specPrev = new Float32Array(n);
    for (let x = 0; x < n; x++) {
      const h0 = hzOfX(x, w), h1 = hzOfX(x + 1, w);
      let i0 = Math.floor(h0 / spec.binHz), i1 = Math.max(i0, Math.floor(h1 / spec.binHz));
      let m = -200;
      for (let i = i0; i <= i1 && i < spec.db.length; i++) if (spec.db[i] > m) m = spec.db[i];
      const v = R.norm(spec, m);
      specPrev[x] = specPrev[x] * 0.35 + v * 0.65;
    }
    // fill + neon line
    const grad = ctx.createLinearGradient(0, top, 0, base);
    grad.addColorStop(0, 'rgba(255,45,85,.45)'); grad.addColorStop(1, 'rgba(255,45,85,0)');
    ctx.beginPath(); ctx.moveTo(0, base);
    for (let x = 0; x < n; x++) ctx.lineTo(x, base - H * specPrev[x]);
    ctx.lineTo(w, base); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath();
    for (let x = 0; x < n; x++) { const y = base - H * specPrev[x]; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.lineWidth = 2; ctx.strokeStyle = C.red2; ctx.shadowColor = C.red; ctx.shadowBlur = 12; ctx.stroke(); ctx.shadowBlur = 0;

    const stick = (hz, label, color, hgt, wid) => {
      if (hz < FMIN || hz > FMAX) return;
      const x = xOfHz(hz, w);
      ctx.lineCap = 'butt'; ctx.lineWidth = wid; ctx.strokeStyle = '#fff'; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, base - hgt); ctx.stroke();
      ctx.setLineDash([wid * 1.2, wid * 1.2]); ctx.strokeStyle = color; ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      if (label) { ctx.fillStyle = color; ctx.font = '900 10px ui-rounded, -apple-system, system-ui'; ctx.textAlign = 'center'; ctx.fillText(label, x, base - hgt - 4); }
    };
    if (f.mode === 'single' || f.mode === 'beat') {
      (f.harmonics || []).forEach((hz, k) => stick(hz, (k + 1) + '×', f.inTune ? C.mint : C.red, H * (k === 0 ? 0.9 : 0.75), k === 0 ? 4 : 3));
      if (f.mode === 'beat' && f.pair) f.pair.forEach((p, i) => stick(p.hz, null, i ? C.gold : C.mint, H * 0.5, 2));
    } else if (f.mode === 'strum') {
      for (const p of f.pitches || []) {
        const i = p.string ? p.string.index : 0;
        for (let k = 1; k <= 4; k++) stick(p.hz * k, k === 1 ? p.string.name : null, STR_COLORS[i], H * (k === 1 ? 0.85 : 0.55), k === 1 ? 3 : 2);
      }
    } else if (f.mode === 'chord' && f.chord) {
      for (const hz of f.chord.notes || []) {
        if (hz < FMIN || hz > FMAX) continue;
        const x = xOfHz(hz, w);
        const g = ctx.createLinearGradient(x - 10, 0, x + 10, 0);
        g.addColorStop(0, 'rgba(255,209,102,0)'); g.addColorStop(0.5, 'rgba(255,209,102,.35)'); g.addColorStop(1, 'rgba(255,209,102,0)');
        ctx.fillStyle = g; ctx.fillRect(x - 10, top, 20, H);
        stick(hz, null, C.gold, H * 0.9, 3);
      }
    }
  }

  // ---------- zoom lens ----------
  function drawZoom(f, t) {
    const cv = $('zoom');
    const show = f && f.spectrum && f.string && (f.mode === 'single' || f.mode === 'beat');
    cv.style.opacity = show ? '1' : '0';
    if (!show) return;
    const { ctx, w, h } = fit('zoom');
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    roundRect(ctx, 1, 1, w - 2, h - 2, h / 2 - 1); ctx.clip();
    const lg = ctx.createRadialGradient(w * 0.4, h * 0.3, 2, w / 2, h / 2, w * 0.7);
    lg.addColorStop(0, 'rgba(90,40,120,.95)'); lg.addColorStop(1, 'rgba(30,8,44,.95)'); ctx.fillStyle = lg; ctx.fillRect(0, 0, w, h);
    const target = f.string.hz, SPAN = 50;
    const hzAt = x => target * Math.pow(2, ((x / w) * 2 - 1) * SPAN / 1200);
    const spec = f.spectrum, base = h - 10, H = h - 22;
    // local normalisation so a decaying note still fills the lens
    let mx = -200; const vals = new Float32Array(Math.ceil(w));
    for (let x = 0; x < vals.length; x++) { vals[x] = R.dbAt(spec, hzAt(x)); if (vals[x] > mx) mx = vals[x]; }
    ctx.fillStyle = 'rgba(61,255,176,.18)'; ctx.fillRect(w / 2 - w * 5 / 100, 0, w * 10 / 100, h);
    ctx.beginPath();
    for (let x = 0; x < vals.length; x++) { const y = base - H * clamp((vals[x] - (mx - 30)) / 30, 0, 1); x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.shadowColor = C.red; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
    ctx.strokeStyle = C.mint; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke(); ctx.setLineDash([]);
    if (f.hz) {
      const c = 1200 * Math.log2(f.hz / target), x = w / 2 + (clamp(c, -SPAN, SPAN) / SPAN) * w / 2;
      ctx.lineCap = 'butt'; ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x, 8); ctx.stroke();
      ctx.setLineDash([5, 5]); ctx.strokeStyle = f.inTune ? C.mint : C.red; ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = C.muted; ctx.font = '800 9px ui-rounded, -apple-system, system-ui'; ctx.textAlign = 'left';
    ctx.fillText('−50', 12, 12); ctx.textAlign = 'right'; ctx.fillText('+50', w - 12, 12);
    ctx.textAlign = 'center'; ctx.fillStyle = C.gold; ctx.fillText('LINSSI ' + f.string.name + f.string.label, w / 2, 12);
    // glass highlight
    const hl = ctx.createLinearGradient(0, 0, 0, h); hl.addColorStop(0, 'rgba(255,255,255,.16)'); hl.addColorStop(0.45, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl; ctx.fillRect(0, 0, w, h);
    ctx.restore();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)'; roundRect(ctx, 1.5, 1.5, w - 3, h - 3, h / 2 - 1.5); ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = C.red; ctx.setLineDash([8, 8]); ctx.stroke(); ctx.setLineDash([]);
  }

  // ---------- main loop ----------
  function setText(id, v) { const el = $(id); if (el.textContent !== v) el.textContent = v; }

  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const t = now / 1000;
    drawBg(t);
    const f = frame;
    const { ctx, w, h } = fit('dial');
    ctx.clearRect(0, 0, w, h);
    const stage = $('stage');
    document.body.classList.toggle('held', !!(f && f.held));
    const mode = f ? f.mode : 'silent';

    if (mode !== lastMode) { bounce($('center')); setText('mode-label', f ? MODE_LABEL[mode] || mode : 'Valmiina'); lastMode = mode; }

    // active string pill
    const si = f && f.string && (mode === 'single' || mode === 'beat') ? f.string.index : -1;
    const strumMap = new Array(6).fill(null);
    if (f && (mode === 'strum' || mode === 'chord')) for (const p of f.pitches || []) if (p.string) strumMap[p.string.index] = p;
    pills.forEach((el, i) => {
      const on = i === si || !!strumMap[i];
      const ok = (i === si && f.inTune) || (strumMap[i] && strumMap[i].inTune);
      el.classList.toggle('on', on && !ok); el.classList.toggle('ok', !!(on && ok)); el.classList.toggle('done', done.has(i));
    });
    if (si !== lastStr && si >= 0) { bounce(pills[si]); centsHave = false; celebrated = false; tunedHold = 0; }
    lastStr = si;

    // smoothing (time constant ~0.12 s)
    if (f && f.cents != null) {
      const k = 1 - Math.exp(-dt / 0.12);
      centsS = centsHave ? centsS + (f.cents - centsS) * k : f.cents; centsHave = true;
    }
    const tuned = !!(f && f.inTune && (mode === 'single' || mode === 'beat'));
    stage.classList.toggle('tuned', tuned || (mode === 'strum' && f.pitches.length > 0 && f.pitches.every(p => p.inTune)));

    // celebration after a short hold
    tunedHold = tuned ? tunedHold + dt : 0;
    if (tunedHold > 0.35 && !celebrated && si >= 0) {
      celebrated = true;
      const rc = stage.getBoundingClientRect(); burst(rc.left + rc.width / 2, rc.top + rc.height * 0.45);
      if (!done.has(si)) { done.add(si); streak = done.size; setText('streak-num', String(streak)); bounce($('streak')); }
    }
    if (mode === 'strum' && f) for (const p of f.pitches) if (p.inTune && p.string && !done.has(p.string.index)) { done.add(p.string.index); setText('streak-num', String(done.size)); bounce($('streak')); }

    if (mode === 'single') {
      drawDial(ctx, w, h, t, centsS, tuned, f);
      setText('big', fmtC(centsS)); setText('unit', 'snt · ' + f.string.name + ' ' + f.string.label + '. kieli');
      setText('status', tuned ? 'Vireessä!' : centsS < 0 ? 'Liian matala – kiristä' : 'Liian korkea – löysää');
      $('center').style.transform = 'translateY(-10%)';
    } else if (mode === 'beat') {
      drawBeat(ctx, w, h, t, f);
      const b = f.beatHz || 0;
      setText('big', b.toFixed(1)); setText('unit', 'Hz huojunta');
      setText('status', b < 0.1 ? 'Vireessä – ei huojuntaa' : (f.pair ? f.pair[0].label + ' × ' + f.pair[1].label : 'Huojuntaa'));
      $('center').style.transform = 'translateY(-95%)';
    } else if (mode === 'strum') {
      drawStrum(ctx, w, h, t, f);
      const ok = f.pitches.filter(p => p.inTune).length;
      setText('big', ''); setText('unit', '');
      setText('status', ok === 6 ? 'Kaikki vireessä!' : ok + '/6 vireessä');
    } else if (mode === 'chord') {
      drawChord(ctx, w, h, t, f);
      setText('big', f.chord ? f.chord.name : '?'); setText('unit', 'sointu · ' + (f.pitches || []).length + ' säveltä');
      setText('status', f.chord ? 'Sointu: ' + f.chord.name : 'Tunnistan sointua…');
      $('center').style.transform = 'translateY(-60%)';
    } else {
      // silent / not started: gentle listening rings
      const cx = w / 2, cy = h * 0.46, R0 = Math.min(w, h) * 0.3;
      for (let i = 0; i < 3; i++) {
        const p = reduced ? 0.5 : ((t * 0.5 + i / 3) % 1);
        ctx.beginPath(); ctx.arc(cx, cy, R0 * (0.5 + p), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,92,122,${0.5 * (1 - p)})`; ctx.lineWidth = 4; ctx.stroke();
      }
      drawMint(ctx, cx, cy, R0 * 0.4, reduced ? 0 : t * 0.6);
      setText('big', ''); setText('unit', '');
      setText('status', f ? 'Kuuntelen… soita kieltä' : 'Napauta Aloita');
    }
    drawSpectrum(f, t, centsS);
    drawZoom(f, t);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
