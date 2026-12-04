// v9-himmeli: Finnish paper-craft guitar tuner UI. Data only via window.RotoUI.
(function () {
  'use strict';
  const R = window.RotoUI;
  const $ = id => document.getElementById(id);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DPR = () => Math.min(3, window.devicePixelRatio || 1);
  const hash = n => { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const C = { ink: '#3b2a1c', straw: '#c99a2e', straw2: '#e0b84e', berry: '#a3263a', spruce: '#24453a', kraft: '#b98c5a', cream: '#f4ead6', muted: '#7d6650', amber: '#c8771b' };
  const MODE_LABEL = { single: 'Yksi kieli', beat: 'Huojunta', strum: 'Kaikki kielet', chord: 'Sointu', silent: 'Kuuntelen…' };
  const FMIN = 65, FMAX = 1400;
  const SERIF = 'ui-serif, "New York", Georgia, serif';
  const SANS = '-apple-system, system-ui, sans-serif';

  const ctxs = {};
  function fit(id) {
    const cv = $(id), d = DPR();
    const w = Math.max(1, cv.clientWidth), h = Math.max(1, cv.clientHeight);
    if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
    const ctx = ctxs[id] || (ctxs[id] = cv.getContext('2d'));
    ctx.setTransform(d, 0, 0, d, 0, 0);
    return { ctx, w, h };
  }
  const xOfHz = (hz, w) => w * Math.log(hz / FMIN) / Math.log(FMAX / FMIN);
  const hzOfX = (x, w) => FMIN * Math.pow(FMAX / FMIN, x / w);
  const fmtC = c => { const r = Math.round(c); return r === 0 ? '0' : (r > 0 ? '+' + r : '−' + Math.abs(r)); };
  const setText = (id, v) => { const el = $(id); if (el.textContent !== v) el.textContent = v; };

  const pills = R.GUITAR.map(s => {
    const el = document.createElement('div'); el.className = 'str';
    el.innerHTML = `<div class="n">${s.label}</div><div class="l">${s.name}</div>`;
    $('strings').appendChild(el); return el;
  });

  // ---------- state ----------
  let frame = null, last = performance.now();
  let centsS = 0, centsHave = false, lastStr = -1, lastMode = '';
  let tilt = 0, tiltV = 0, yaw = 0, spinSpeed = 0.5, beatPhase = 0;
  let tunedHold = 0, celebrated = false, celebrateT = 0, burstN = 0;
  let specPrev = null;
  const stars = [];

  R.subscribe(f => { frame = f; R.fillJuryFields(f); });

  async function begin(demo) {
    try {
      $('err').textContent = '';
      const src = await (demo ? R.startDemo() : R.start());
      setText('src', src === 'mic' ? 'Mikrofoni' : 'Demo');
      $('start').classList.add('hide');
    } catch (e) {
      $('err').textContent = 'Mikrofoni ei auennut: ' + (e && e.message ? e.message : e) + '. Kokeile demoa.';
    }
  }
  $('go').addEventListener('click', () => begin(false));
  $('demo').addEventListener('click', () => begin(true));
  if (location.hash === '#demo') begin(true); // autostart for screenshots/kiosk

  // ---------- himmeli (two nested octahedra + hanging thread) ----------
  const OCT_V = [[0, -1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0]];
  const OCT_E = [[0, 1], [0, 2], [0, 3], [0, 4], [5, 1], [5, 2], [5, 3], [5, 4], [1, 2], [2, 3], [3, 4], [4, 1]];
  function drawHimmeli(ctx, cx, topY, size, tiltA, yawA, tuned, glow) {
    // thread from the top
    const hangY = cx === null ? 0 : topY;
    const cy = hangY + size * 1.25;
    ctx.save();
    ctx.translate(cx, hangY);
    ctx.rotate(tiltA);
    ctx.strokeStyle = 'rgba(59,42,28,.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -hangY - 2); ctx.lineTo(0, size * 0.25); ctx.stroke();
    ctx.translate(0, cy - hangY);
    const cyw = Math.cos(yawA), syw = Math.sin(yawA);
    const proj = (v, s) => {
      const x = v[0] * cyw - v[2] * syw, z = v[0] * syw + v[2] * cyw, y = v[1] * 1.0;
      const p = 3.2 / (3.2 + z * 0.9);
      return [x * s * p, y * s * p * 1.0, z];
    };
    const layers = [[size, 2.2], [size * 0.5, 1.4]];
    // shadow on paper
    ctx.save(); ctx.translate(6, 8); ctx.globalAlpha = 0.13;
    for (const [s, lw] of layers) {
      const P = OCT_V.map(v => proj(v, s));
      ctx.strokeStyle = '#3b2a1c'; ctx.lineWidth = lw + 1;
      ctx.beginPath(); for (const [a, b] of OCT_E) { ctx.moveTo(P[a][0], P[a][1]); ctx.lineTo(P[b][0], P[b][1]); } ctx.stroke();
    }
    ctx.restore();
    for (const [s, lw] of layers) {
      const P = OCT_V.map(v => proj(v, s));
      const edges = OCT_E.map(e => ({ e, z: (P[e[0]][2] + P[e[1]][2]) / 2 })).sort((a, b) => b.z - a.z);
      for (const { e, z } of edges) {
        const a = P[e[0]], b = P[e[1]];
        const near = clamp(0.5 - z * 0.5, 0, 1);
        ctx.lineCap = 'round';
        ctx.strokeStyle = tuned ? `rgba(36,69,58,${0.55 + 0.45 * near})` : `rgba(${150 + 50 * near},${110 + 50 * near},${30 + 20 * near},1)`;
        ctx.lineWidth = lw * (0.7 + 0.6 * near);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        // straw highlight
        ctx.strokeStyle = `rgba(255,240,200,${0.35 * near})`; ctx.lineWidth = Math.max(0.6, lw * 0.3);
        ctx.beginPath(); ctx.moveTo(a[0], a[1] - 0.6); ctx.lineTo(b[0], b[1] - 0.6); ctx.stroke();
      }
      ctx.fillStyle = tuned ? C.spruce : C.berry;
      for (const p of P) { ctx.beginPath(); ctx.arc(p[0], p[1], lw * 0.9, 0, Math.PI * 2); ctx.fill(); }
    }
    // little tassel / bead at the bottom
    ctx.strokeStyle = 'rgba(59,42,28,.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, size); ctx.lineTo(0, size * 1.22); ctx.stroke();
    ctx.fillStyle = tuned ? C.spruce : C.berry; ctx.beginPath(); ctx.arc(0, size * 1.25, 4.5, 0, Math.PI * 2); ctx.fill();
    if (glow > 0) {
      ctx.globalAlpha = glow; ctx.strokeStyle = C.straw2; ctx.lineWidth = 1.5;
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + yawA * 0.2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * size * 1.15, Math.sin(a) * size * 1.15); ctx.lineTo(Math.cos(a) * size * 1.35, Math.sin(a) * size * 1.35); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------- paper bits ----------
  function paperStar(ctx, x, y, r, rot, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.closePath();
    ctx.shadowColor = 'rgba(60,35,15,.3)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }
  function tagLabel(ctx, x, y, txt, color) {
    ctx.font = `600 10px ${SANS}`;
    const tw = ctx.measureText(txt).width + 8;
    ctx.save(); ctx.translate(x, y); ctx.rotate(-0.06);
    ctx.shadowColor = 'rgba(60,35,15,.25)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1;
    ctx.fillStyle = '#fbf5ea'; ctx.beginPath(); ctx.moveTo(-tw / 2, -7); ctx.lineTo(tw / 2, -7); ctx.lineTo(tw / 2, 7); ctx.lineTo(-tw / 2, 7); ctx.closePath(); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(txt, 0, 3.5);
    ctx.restore();
  }
  function burst(x, y) {
    if (reduced) return;
    for (let i = 0; i < 22; i++) {
      const k = burstN * 53 + i, a = hash(k) * Math.PI * 2, sp = 60 + hash(k + 1.7) * 160;
      stars.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, r: 5 + hash(k + 3.3) * 7, rot: hash(k + 4.4) * 6, vr: (hash(k + 5.5) - 0.5) * 5, life: 2.2, col: [C.berry, C.straw, C.spruce, C.cream][i % 4] });
    }
    burstN++;
  }
  function drawSnow(t, dt) {
    const { ctx, w, h } = fit('snow');
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 28; i++) {
      const sp = 10 + hash(i + 1.1) * 16;
      const x = hash(i + 0.3) * w + Math.sin(t * 0.5 + i) * 14;
      const y = reduced ? hash(i + 2.7) * h : ((hash(i + 2.7) * h + t * sp) % (h + 20)) - 10;
      const r = 2 + hash(i + 6.6) * 3;
      ctx.save(); ctx.translate(x, y); ctx.rotate(t * 0.3 + i);
      ctx.fillStyle = 'rgba(255,252,244,.85)'; ctx.shadowColor = 'rgba(60,35,15,.18)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1;
      ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    for (let i = stars.length - 1; i >= 0; i--) {
      const s = stars[i];
      s.vy += 260 * dt; s.vx *= 0.98; s.vy *= 0.985; s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt; s.life -= dt;
      if (s.life <= 0) { stars.splice(i, 1); continue; }
      ctx.globalAlpha = clamp(s.life, 0, 1); paperStar(ctx, s.x, s.y, s.r, s.rot, s.col); ctx.globalAlpha = 1;
    }
  }

  // ---------- spectrum (straw-gold ink on paper) ----------
  function drawSpectrum(f) {
    const { ctx, w, h } = fit('spectrum');
    ctx.clearRect(0, 0, w, h);
    const base = h - 22, top = 14, H = base - top;
    ctx.font = `700 11px ${SERIF}`; ctx.textAlign = 'center';
    const active = f && f.string && (f.mode === 'single' || f.mode === 'beat') ? f.string.index : -1;
    for (const s of R.GUITAR) {
      const x = xOfHz(s.hz, w);
      ctx.strokeStyle = s.index === active ? 'rgba(163,38,58,.45)' : 'rgba(59,42,28,.12)'; ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, base); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = s.index === active ? C.berry : C.muted;
      ctx.fillText(s.name + s.label, x, base + 16);
    }
    ctx.strokeStyle = 'rgba(59,42,28,.3)'; ctx.beginPath(); ctx.moveTo(0, base); ctx.lineTo(w, base); ctx.stroke();
    if (!f || !f.spectrum) return;
    const spec = f.spectrum, n = Math.ceil(w);
    if (!specPrev || specPrev.length !== n) specPrev = new Float32Array(n);
    for (let x = 0; x < n; x++) {
      const i0 = Math.floor(hzOfX(x, w) / spec.binHz), i1 = Math.max(i0, Math.floor(hzOfX(x + 1, w) / spec.binHz));
      let m = -200; for (let i = i0; i <= i1 && i < spec.db.length; i++) if (spec.db[i] > m) m = spec.db[i];
      specPrev[x] = specPrev[x] * 0.35 + R.norm(spec, m) * 0.65;
    }
    ctx.beginPath(); ctx.moveTo(0, base);
    for (let x = 0; x < n; x++) ctx.lineTo(x, base - H * specPrev[x]);
    ctx.lineTo(w, base); ctx.closePath(); ctx.fillStyle = 'rgba(201,154,46,.16)'; ctx.fill();
    ctx.beginPath();
    for (let x = 0; x < n; x++) { const y = base - H * specPrev[x]; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.lineJoin = 'round'; ctx.lineWidth = 1.8; ctx.strokeStyle = '#a77c1c'; ctx.stroke();

    const thread = (hz, label, color, hgt) => {
      if (hz < FMIN || hz > FMAX) return;
      const x = xOfHz(hz, w);
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.globalAlpha = 0.8;
      ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x, base - hgt); ctx.stroke(); ctx.globalAlpha = 1;
      if (label) tagLabel(ctx, x, base - hgt - 6, label, color);
    };
    const STR_COL = ['#a3263a', '#c8771b', '#a77c1c', '#24453a', '#3d6b8a', '#6b3d6e'];
    if (f.mode === 'single' || f.mode === 'beat') {
      const col = f.inTune ? C.spruce : C.berry;
      (f.harmonics || []).forEach((hz, k) => thread(hz, (k + 1) + '×', col, H * (k % 2 ? 0.62 : 0.8)));
      if (f.mode === 'beat' && f.pair) f.pair.forEach((p, i) => thread(p.hz, null, i ? C.amber : C.spruce, H * 0.45));
    } else if (f.mode === 'strum') {
      for (const p of f.pitches || []) {
        const i = p.string ? p.string.index : 0;
        for (let k = 1; k <= 4; k++) thread(p.hz * k, k === 1 ? p.string.name + p.string.label : null, STR_COL[i], H * (k === 1 ? 0.85 - (i % 2) * 0.15 : 0.5));
      }
    } else if (f.mode === 'chord' && f.chord) {
      for (const hz of f.chord.notes || []) {
        if (hz < FMIN || hz > FMAX) continue;
        const x = xOfHz(hz, w);
        ctx.fillStyle = 'rgba(163,38,58,.1)'; ctx.fillRect(x - 6, top, 12, H);
        thread(hz, null, C.berry, H * 0.92);
        paperStar(ctx, x, top + 4, 5, 0, C.berry);
      }
    }
  }

  // ---------- zoom band (±50 c around the current string) ----------
  function drawZoom(f) {
    const cv = $('zoom');
    const show = !!(f && f.spectrum && f.string && (f.mode === 'single' || f.mode === 'beat'));
    cv.style.opacity = show ? '1' : '0';
    if (!show) return;
    const { ctx, w, h } = fit('zoom');
    ctx.clearRect(0, 0, w, h);
    const target = f.string.hz, SPAN = 50, base = h - 8, H = h - 24;
    const hzAt = x => target * Math.pow(2, ((x / w) * 2 - 1) * SPAN / 1200);
    ctx.fillStyle = 'rgba(36,69,58,.12)'; ctx.fillRect(w / 2 - w * 0.05, 0, w * 0.1, h);
    const n = Math.ceil(w), vals = new Float32Array(n); let mx = -200;
    for (let x = 0; x < n; x++) { vals[x] = R.dbAt(f.spectrum, hzAt(x)); if (vals[x] > mx) mx = vals[x]; }
    ctx.beginPath();
    for (let x = 0; x < n; x++) { const y = base - H * clamp((vals[x] - (mx - 30)) / 30, 0, 1); x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.lineWidth = 1.8; ctx.strokeStyle = '#a77c1c'; ctx.stroke();
    ctx.strokeStyle = C.spruce; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(w / 2, 14); ctx.lineTo(w / 2, h); ctx.stroke(); ctx.setLineDash([]);
    if (f.hz) {
      const c = 1200 * Math.log2(f.hz / target), x = w / 2 + clamp(c, -SPAN, SPAN) / SPAN * w / 2;
      ctx.strokeStyle = f.inTune ? C.spruce : C.berry; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x, 16); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(x, 16, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = `600 9px ${SANS}`; ctx.fillStyle = C.muted;
    ctx.textAlign = 'left'; ctx.fillText('−50 c', 4, 10); ctx.textAlign = 'right'; ctx.fillText('+50 c', w - 4, 10);
    ctx.textAlign = 'center'; ctx.fillStyle = C.berry; ctx.font = `700 10px ${SERIF}`; ctx.fillText('Lähikuva ' + f.string.name + f.string.label, w / 2, 10);
  }

  // ---------- strum rows ----------
  function drawStrum(ctx, w, h, t, f) {
    const pit = new Array(6).fill(null);
    for (const p of f.pitches || []) if (p.string) pit[p.string.index] = p;
    const top = 6, rowH = (h - 60) / 6, lx = 44, rx = w - 66, cx = (lx + rx) / 2, half = (rx - lx) / 2;
    for (let i = 0; i < 6; i++) {
      const s = R.GUITAR[i], p = pit[i], y = top + rowH * (i + 0.5);
      ctx.save(); ctx.translate(0, y); ctx.rotate((i % 2 ? 1 : -1) * 0.004);
      ctx.shadowColor = 'rgba(60,35,15,.2)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1.5;
      ctx.fillStyle = '#f7efdf'; ctx.fillRect(4, -rowH * 0.42, w - 8, rowH * 0.84); ctx.restore();
      ctx.textAlign = 'left'; ctx.font = `700 18px ${SERIF}`; ctx.fillStyle = C.ink; ctx.fillText(s.name, 14, y + 6);
      ctx.font = `600 10px ${SANS}`; ctx.fillStyle = C.muted; ctx.fillText(s.label, 30, y + 6);
      ctx.fillStyle = 'rgba(36,69,58,.12)'; ctx.fillRect(cx - half * 0.1, y - 6, half * 0.2, 12);
      ctx.strokeStyle = 'rgba(59,42,28,.2)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(rx, y); ctx.stroke();
      ctx.textAlign = 'right';
      if (p) {
        const c = clamp(p.cents, -50, 50), len = half * c / 50;
        ctx.fillStyle = p.inTune ? C.spruce : (c >= 0 ? '#3f7d5c' : C.amber);
        ctx.fillRect(Math.min(cx, cx + len), y - 4, Math.max(3, Math.abs(len)), 8);
        ctx.font = `700 15px ${SERIF}`; ctx.fillStyle = p.inTune ? C.spruce : C.ink;
        ctx.fillText(p.inTune ? 'Vireessä' : fmtC(p.cents) + ' c', w - 12, y + 5);
      } else { ctx.font = `600 13px ${SANS}`; ctx.fillStyle = C.muted; ctx.fillText('–', w - 12, y + 5); }
      if (p && p.inTune) paperStar(ctx, cx, y, 8, 0, C.straw);
      else { ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(cx, y, 4, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  // ---------- chord: six hanging paper ornaments ----------
  function drawChord(ctx, w, h, t, f) {
    const lit = new Array(6).fill(null);
    for (const p of f.pitches || []) if (p.string) lit[p.string.index] = p;
    ctx.strokeStyle = 'rgba(59,42,28,.4)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(10, 10); ctx.quadraticCurveTo(w / 2, 40, w - 10, 10); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const x = w * (i + 0.5) / 6, yTop = 10 + 30 * (1 - Math.pow((x - w / 2) / (w / 2), 2)) * 0.95;
      const len = 40 + (i % 2) * 22, sw = reduced ? 0 : Math.sin(t * 1.3 + i) * 0.05;
      ctx.save(); ctx.translate(x, yTop); ctx.rotate(sw);
      ctx.strokeStyle = 'rgba(59,42,28,.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, len); ctx.stroke();
      paperStar(ctx, 0, len + 14, 17, 0, lit[i] ? C.berry : '#e6d7bb');
      ctx.fillStyle = lit[i] ? C.cream : C.muted; ctx.font = `700 13px ${SERIF}`; ctx.textAlign = 'center'; ctx.fillText(R.GUITAR[i].name, 0, len + 19);
      ctx.restore();
    }
  }

  // ---------- envelope spectrum (beat mode) ----------
  function drawEnvelope(ctx, x0, y0, ew, eh, f) {
    const env = f.envelope, EMAX = 6;
    ctx.font = `600 10px ${SANS}`; ctx.fillStyle = C.muted; ctx.textAlign = 'left';
    ctx.fillText('Verhokäyrän spektri, Hz', x0, y0 - eh - 4);
    ctx.strokeStyle = 'rgba(59,42,28,.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + ew, y0); ctx.stroke();
    for (let k = 0; k <= EMAX; k++) ctx.fillText(String(k), x0 + ew * k / EMAX - 3, y0 + 11);
    if (env && env.db) {
      const n = Math.min(env.db.length, Math.floor(EMAX / env.binHz));
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < n; i++) { mn = Math.min(mn, env.db[i]); mx = Math.max(mx, env.db[i]); }
      const rng = Math.max(20, mx - mn);
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const x = x0 + ew * i * env.binHz / EMAX, y = y0 - eh * clamp((env.db[i] - mn) / rng, 0, 1); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.lineWidth = 1.6; ctx.strokeStyle = C.berry; ctx.stroke();
    }
    const b = f.beatHz || 0;
    if (b > 0.05) { const x = x0 + ew * clamp(b / EMAX, 0, 1); ctx.strokeStyle = C.ink; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 - eh); ctx.stroke(); tagLabel(ctx, x, y0 - eh - 2, b.toFixed(1) + ' Hz', C.berry); }
  }

  // ---------- start-screen mini himmeli ----------
  function drawMini(t) {
    const st = $('start'); if (st.classList.contains('hide')) return;
    const cv = $('mini'), d = DPR();
    if (cv.width !== 120 * d) { cv.width = 120 * d; cv.height = 120 * d; }
    const ctx = cv.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, 120, 120);
    drawHimmeli(ctx, 60, 8, 38, reduced ? 0 : Math.sin(t * 0.8) * 0.08, reduced ? 0.5 : t * 0.5, false, 0);
  }

  // ---------- main loop ----------
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const t = now / 1000;
    drawSnow(t, dt);
    drawMini(t);
    const f = frame, mode = f ? f.mode : 'silent';
    const { ctx, w, h } = fit('himmeli');
    ctx.clearRect(0, 0, w, h);
    const stage = $('stage');
    document.body.classList.toggle('held', !!(f && f.held));
    if (mode !== lastMode) { setText('mode-label', f ? MODE_LABEL[mode] || mode : 'Paperinen jouluviritin'); lastMode = mode; }

    const si = f && f.string && (mode === 'single' || mode === 'beat') ? f.string.index : -1;
    const map = new Array(6).fill(null);
    if (f && (mode === 'strum' || mode === 'chord')) for (const p of f.pitches || []) if (p.string) map[p.string.index] = p;
    pills.forEach((el, i) => {
      const on = i === si || !!map[i], ok = (i === si && f.inTune) || (map[i] && map[i].inTune);
      el.classList.toggle('on', on && !ok); el.classList.toggle('ok', !!(on && ok));
    });
    if (si !== lastStr) { centsHave = false; celebrated = false; tunedHold = 0; lastStr = si; }

    if (f && f.cents != null) {
      const k = 1 - Math.exp(-dt / 0.12);
      centsS = centsHave ? centsS + (f.cents - centsS) * k : f.cents; centsHave = true;
    }
    const tuned = !!(f && f.inTune && (mode === 'single' || mode === 'beat'));
    stage.classList.toggle('tuned', tuned);
    tunedHold = tuned ? tunedHold + dt : 0;
    if (tunedHold > 0.35 && !celebrated) {
      celebrated = true; celebrateT = 1.6;
      const rc = stage.getBoundingClientRect(); burst(rc.left + rc.width / 2, rc.top + rc.height * 0.3);
    }
    celebrateT = Math.max(0, celebrateT - dt);

    // himmeli physics: target tilt from cents, spring-damped so it sways like a real mobile
    let targetTilt = 0, targetSpin = 0.5;
    if (mode === 'single') { targetTilt = clamp(centsS, -50, 50) / 50 * 0.5; targetSpin = tuned ? 0 : 0.25 + Math.min(1, Math.abs(centsS) / 30) * 0.9; }
    else if (mode === 'beat') {
      const b = f.beatHz || 0; beatPhase += dt * b;
      targetTilt = b > 0.05 ? Math.sin(2 * Math.PI * beatPhase) * Math.min(0.35, 0.08 + b * 0.15) : 0; targetSpin = b > 0.05 ? 0.6 : 0;
    } else if (mode === 'silent') targetSpin = 0.35;
    if (reduced) { tilt = targetTilt; tiltV = 0; }
    else { tiltV += ((targetTilt - tilt) * 60 - tiltV * 9) * dt; tilt += tiltV * dt; }
    spinSpeed += (targetSpin - spinSpeed) * (1 - Math.exp(-dt / 0.6));
    if (!reduced) yaw += spinSpeed * dt;
    else if (tuned) yaw = 0.6;

    if (mode === 'single') {
      const size = Math.min(w * 0.26, h * 0.24);
      drawHimmeli(ctx, w / 2, 0, size, tilt, yaw, tuned, celebrateT > 0 ? Math.min(1, celebrateT) : (tuned ? 0.5 : 0));
      // balance scale under the himmeli: matala / korkea
      const by = size * 2.75, bw = w * 0.36;
      ctx.strokeStyle = 'rgba(59,42,28,.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(w / 2 - bw, by); ctx.lineTo(w / 2 + bw, by); ctx.stroke();
      ctx.font = `600 11px ${SANS}`; ctx.fillStyle = C.muted; ctx.textAlign = 'left'; ctx.fillText('◀ matala', w / 2 - bw, by - 5);
      ctx.textAlign = 'right'; ctx.fillText('korkea ▶', w / 2 + bw, by - 5);
      ctx.fillStyle = 'rgba(36,69,58,.2)'; ctx.fillRect(w / 2 - bw * 0.1, by - 3, bw * 0.2, 6);
      const mx = w / 2 + clamp(centsS, -50, 50) / 50 * bw;
      ctx.fillStyle = tuned ? C.spruce : C.berry; ctx.beginPath(); ctx.moveTo(mx, by - 6); ctx.lineTo(mx - 5, by + 4); ctx.lineTo(mx + 5, by + 4); ctx.closePath(); ctx.fill();
      setText('big', fmtC(centsS)); setText('unit', 'senttiä · ' + f.string.name + ' · ' + f.string.label + '. kieli');
      setText('status', tuned ? 'Vireessä' : centsS < 0 ? 'Matala – kiristä' : 'Korkea – löysää');
      $('center').style.display = '';
    } else if (mode === 'beat') {
      const size = Math.min(w * 0.17, h * 0.15);
      drawHimmeli(ctx, w / 2, 0, size, tilt, yaw, tuned, 0);
      drawEnvelope(ctx, 18, h * 0.66, w - 36, h * 0.13, f);
      const b = f.beatHz || 0;
      setText('big', b.toFixed(1) + ' Hz'); setText('unit', f.pair ? f.pair[0].label + ' × ' + f.pair[1].label : 'huojunta');
      setText('status', b < 0.1 ? 'Vireessä – ei huojuntaa' : 'Huojuu – säädä hitaasti');
      $('center').style.display = '';
    } else if (mode === 'strum') {
      drawStrum(ctx, w, h, t, f);
      const ok = f.pitches.filter(p => p.inTune).length;
      $('center').style.display = 'none';
      setText('status', ok === 6 ? 'Kaikki vireessä' : ok + '/6 vireessä');
    } else if (mode === 'chord') {
      drawChord(ctx, w, h, t, f);
      setText('big', f.chord ? f.chord.name : '?'); setText('unit', 'sointu · ' + (f.pitches || []).length + ' säveltä');
      setText('status', f.chord ? 'Sointu ' + f.chord.name : 'Tunnistan sointua…');
      $('center').style.display = '';
    } else {
      const size = Math.min(w * 0.22, h * 0.22);
      drawHimmeli(ctx, w / 2, 0, size, tilt, yaw, false, 0);
      setText('big', ''); setText('unit', '');
      setText('status', f ? 'Kuuntelen… soita kieltä' : 'Napauta Aloita');
      $('center').style.display = '';
    }
    drawSpectrum(f);
    drawZoom(f);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
