// v10-glass-pro: dark pro analyzer glass UI. Data comes only from window.RotoUI.
(function () {
  'use strict';
  const R = window.RotoUI, G = R.GUITAR;
  const $ = id => document.getElementById(id);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MODES = ['single', 'beat', 'strum', 'chord'];
  const LABEL = { single: 'Vire', beat: 'Huojunta', strum: 'Rämpytys', chord: 'Sointu', silent: 'Kuunnellaan' };
  const FULL = [55, 1600];
  const hash = (i, s = 0) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
  const fmtC = c => (c > 0 ? '+' : c < 0 ? '−' : '±') + Math.abs(Math.round(c));
  const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

  function fit(c) {
    const dpr = Math.min(3, window.devicePixelRatio || 1), r = c.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    const resized = c.width !== w || c.height !== h;
    if (resized) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: r.width, h: r.height, dpr, resized };
  }

  // ---------- view range (log axis), animated; pinch + double-tap ----------
  let vLo = FULL[0], vHi = FULL[1], tLo = FULL[0], tHi = FULL[1], zoomed = false;
  const xOf = (hz, w) => Math.log(hz / vLo) / Math.log(vHi / vLo) * w;
  const hzOf = (x, w) => vLo * Math.pow(vHi / vLo, x / w);
  function setView(lo, hi) {
    lo = Math.max(FULL[0], lo); hi = Math.min(FULL[1], hi);
    if (hi / lo < 1.03) { const m = Math.sqrt(lo * hi); lo = m / 1.015; hi = m * 1.015; }
    tLo = lo; tHi = hi;
    zoomed = hi / lo < 20;
    setText($('zoom-info'), zoomed ? `${lo.toFixed(0)}–${hi.toFixed(0)} Hz · kaksoisnapautus: koko kaista` : 'kaksoisnapautus: zoomaa · nipistä');
  }
  let curF0 = null;
  const spec = $('spectrum');
  let lastTap = 0, pinch = null;
  function zoomToggle() {
    if (zoomed) setView(FULL[0], FULL[1]);
    else { const f0 = curF0 || 110; setView(f0 / Math.pow(2, 100 / 1200), f0 * Math.pow(2, 100 / 1200)); }
  }
  spec.addEventListener('dblclick', zoomToggle);
  spec.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      e.preventDefault();
      const r = spec.getBoundingClientRect();
      const a = e.touches[0].clientX - r.left, b = e.touches[1].clientX - r.left;
      pinch = { d: Math.abs(a - b) || 1, mid: hzOf((a + b) / 2, r.width), lo: tLo, hi: tHi };
    } else if (e.touches.length === 1) {
      const now = performance.now();
      if (now - lastTap < 320) { e.preventDefault(); zoomToggle(); lastTap = 0; } else lastTap = now;
    }
  }, { passive: false });
  spec.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const r = spec.getBoundingClientRect();
    const d = Math.abs(e.touches[0].clientX - e.touches[1].clientX) || 1;
    const k = pinch.d / d;
    const lspan = Math.log(pinch.hi / pinch.lo) * k, lm = Math.log(pinch.mid);
    const fr = Math.log(pinch.mid / pinch.lo) / Math.log(pinch.hi / pinch.lo);
    setView(Math.exp(lm - lspan * fr), Math.exp(lm + lspan * (1 - fr)));
  }, { passive: false });
  spec.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  spec.addEventListener('wheel', e => {
    e.preventDefault();
    const r = spec.getBoundingClientRect(), mid = hzOf(e.clientX - r.left, r.width), k = Math.exp(e.deltaY * 0.002);
    setView(mid * Math.pow(tLo / mid, k), mid * Math.pow(tHi / mid, k));
  }, { passive: false });

  // ---------- background glow + snow ----------
  const SNOW = Array.from({ length: 45 }, (_, i) => ({ x: hash(i, 1), y: hash(i, 2), r: 0.5 + hash(i, 3) * 1.4, v: 6 + hash(i, 4) * 16, p: hash(i, 5) * 6.28 }));
  function drawBg(t) {
    const { ctx, w, h } = fit($('bg'));
    ctx.fillStyle = '#040506'; ctx.fillRect(0, 0, w, h);
    const glows = [[0.15, 0.08, '255,60,70', 0.16], [0.9, 0.3, '40,200,120', 0.12], [0.5, 1.0, '245,170,80', 0.12]];
    glows.forEach(([gx, gy, c, a], i) => {
      const x = (gx + Math.sin(t * 0.05 + i * 2) * 0.05) * w, y = (gy + Math.cos(t * 0.04 + i) * 0.04) * h, r = Math.max(w, h) * 0.6;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });
    ctx.fillStyle = '#fff';
    for (const s of SNOW) {
      const y = ((s.y * h + t * s.v) % (h + 6)) - 3, x = (s.x * w + Math.sin(t * 0.5 + s.p) * 10 + w) % w;
      ctx.globalAlpha = 0.15 + s.r * 0.2; ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- celebration: gold sparkle burst from hero ----------
  let parts = [], seed = 0;
  function burst(cx, cy) {
    if (reduced) return;
    seed++;
    for (let i = 0; i < 36; i++) {
      const a = hash(i, seed) * 6.283, sp = 90 + hash(i, seed + 40) * 240;
      parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 1 + hash(i, seed + 8) * 0.8, s: 2 + hash(i, seed + 3) * 4, g: i % 2 });
    }
  }
  function drawFx(dt) {
    const { ctx, w, h } = fit($('fx'));
    ctx.clearRect(0, 0, w, h);
    if (!parts.length) return;
    parts = parts.filter(p => (p.life += dt) < p.max);
    for (const p of parts) {
      p.vx *= Math.pow(0.2, dt); p.vy = p.vy * Math.pow(0.3, dt) + 50 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      const k = p.life / p.max, s = p.s * (1 - k * 0.5);
      ctx.globalAlpha = 1 - k; ctx.fillStyle = p.g ? '#f5c76a' : '#e8fff4';
      ctx.beginPath(); // four-point sparkle
      ctx.moveTo(p.x, p.y - s * 2); ctx.lineTo(p.x + s * 0.5, p.y - s * 0.5); ctx.lineTo(p.x + s * 2, p.y); ctx.lineTo(p.x + s * 0.5, p.y + s * 0.5);
      ctx.lineTo(p.x, p.y + s * 2); ctx.lineTo(p.x - s * 0.5, p.y + s * 0.5); ctx.lineTo(p.x - s * 2, p.y); ctx.lineTo(p.x - s * 0.5, p.y - s * 0.5);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- build ----------
  G.forEach(s => {
    const d = document.createElement('div'); d.className = 'chip';
    d.innerHTML = `<b>${s.name}</b><small>${s.label}.</small>`; $('chips').appendChild(d);
    const r = document.createElement('div'); r.className = 'row off';
    r.innerHTML = `<b>${s.name}<small>${s.label}.</small></b><div class="bar"><u></u><i></i></div><span class="c">–</span>`;
    $('rows').appendChild(r);
  });
  const chipEls = [...$('chips').children], rowEls = [...$('rows').children];

  let pinned = null, shown = null;
  const tabs = $('tabs'), tabBtns = [...tabs.querySelectorAll('button')], panes = [...document.querySelectorAll('.pane')];
  function show(m) {
    if (m === shown || !MODES.includes(m)) return;
    shown = m;
    $('tab-thumb').style.transform = `translateX(${MODES.indexOf(m) * 100}%)`;
    tabBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    panes.forEach(p => p.classList.toggle('on', p.dataset.pane === m));
  }
  tabBtns.forEach(b => b.addEventListener('click', () => {
    pinned = pinned === b.dataset.mode ? null : b.dataset.mode;
    tabs.classList.toggle('pinned', !!pinned);
    if (pinned) show(pinned);
  }));
  show('single');

  // ---------- state ----------
  let frame = null;
  R.subscribe(f => { frame = f; R.fillJuryFields(f); });
  let sc = 0, dot = 0, dotV = 0, lastIdx = -1, tunedHold = 0, tunedShown = false, beatS = 0;
  const strumC = new Float32Array(6);
  let sm = null;

  // ---------- spectrum + waterfall ----------
  function sample(sp, x0, x1, w) {
    const lo = hzOf(x0, w) / sp.binHz, hi = hzOf(x1, w) / sp.binHz;
    if (hi - lo < 1) return R.norm(sp, R.dbAt(sp, hzOf((x0 + x1) / 2, w)));
    let m = -200;
    for (let b = Math.floor(lo); b <= Math.ceil(hi); b++) { const v = sp.db[b]; if (v !== undefined && v > m) m = v; }
    return R.norm(sp, m);
  }
  function drawSpectrum(f) {
    const { ctx, w, h } = fit(spec);
    ctx.clearRect(0, 0, w, h);
    const H = h - 16, n = Math.max(2, Math.round(w));
    if (!sm || sm.length !== n) sm = new Float32Array(n);
    const sp = f && f.spectrum;
    for (let x = 0; x < n; x++) {
      const v = sp ? sample(sp, x * w / n, (x + 1) * w / n, w) : 0;
      sm[x] += (v - sm[x]) * (v > sm[x] ? 0.65 : 0.2);
    }
    ctx.font = '600 10px -apple-system,system-ui,sans-serif'; ctx.textAlign = 'center';
    // frequency grid
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    [60, 100, 200, 300, 500, 1000, 1500].forEach(hz => {
      if (hz < vLo || hz > vHi) return;
      const x = xOf(hz, w); ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    });
    // targets (ornament dots), with +-5 cent band when zoomed
    const cur = f && f.string ? f.string.index : -1;
    G.forEach((s, i) => {
      if (s.hz < vLo || s.hz > vHi) return;
      const x = xOf(s.hz, w);
      if (zoomed) {
        const a = xOf(s.hz * Math.pow(2, -5 / 1200), w), b = xOf(s.hz * Math.pow(2, 5 / 1200), w);
        ctx.fillStyle = 'rgba(109,255,173,.1)'; ctx.fillRect(a, 0, b - a, H);
        ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      ctx.fillStyle = i === cur ? '#ff4d5a' : 'rgba(255,77,90,.5)';
      ctx.beginPath(); ctx.arc(x, H + 1, i === cur ? 4 : 3, 0, 6.283); ctx.fill();
      ctx.fillStyle = i === cur ? '#fff' : 'rgba(255,255,255,.5)'; ctx.fillText(`${s.name}${s.label}`, x, h - 1);
    });
    // cursor families
    const fams = [];
    if (f) {
      if ((f.mode === 'strum' || f.mode === 'chord') && f.pitches) f.pitches.forEach((p, i) => fams.push({ f0: p.hz, col: f.mode === 'chord' ? '255,110,120' : p.inTune ? '109,255,173' : '245,199,106' }));
      else if (f.harmonics && f.harmonics.length) fams.push({ list: f.harmonics, col: f.inTune ? '109,255,173' : '245,199,106', lab: true });
      if (f.mode === 'beat' && f.pair) fams.push({ f0: f.pair[1].hz, col: '120,190,255' });
    }
    fams.forEach(fm => {
      const list = fm.list || [1, 2, 3, 4, 5, 6].map(k => fm.f0 * k);
      list.forEach((hz, k) => {
        if (hz < vLo || hz > vHi) return;
        const x = xOf(hz, w);
        ctx.strokeStyle = `rgba(${fm.col},${k ? 0.5 - k * 0.05 : 0.9})`; ctx.lineWidth = k ? 1 : 1.5; ctx.setLineDash(k ? [3, 4] : []);
        ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x, H); ctx.stroke();
        if (fm.lab) { ctx.fillStyle = `rgb(${fm.col})`; ctx.fillText(`${k + 1}×`, x, 10); }
      });
    });
    ctx.setLineDash([]); ctx.lineWidth = 1;
    // line + fill
    ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x < n; x++) ctx.lineTo(x * w / n, H - sm[x] * (H - 14));
    ctx.lineTo(w, H); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(245,199,106,.35)'); g.addColorStop(1, 'rgba(245,199,106,0)');
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath();
    for (let x = 0; x < n; x++) { const y = H - sm[x] * (H - 14); x ? ctx.lineTo(x * w / n, y) : ctx.moveTo(0, y); }
    ctx.strokeStyle = '#f5c76a'; ctx.lineWidth = 1.6; ctx.shadowColor = '#f5c76a'; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
  }

  // Waterfall: scroll the existing image down 1 device px per frame, paint the newest row on top.
  const wf = $('waterfall');
  let wfRow = null;
  function color(v) {  // black -> deep red -> gold -> white
    const r = Math.min(255, v * 3 * 255), g = Math.min(255, Math.max(0, v * 2.2 - 0.6) * 255), b = Math.min(255, Math.max(0, v * 3 - 2) * 255);
    return [r * 0.95, g * 0.8, b * 0.7];
  }
  function drawWaterfall() {
    const dpr = Math.min(3, window.devicePixelRatio || 1), r = wf.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    const ctx = wf.getContext('2d');
    if (wf.width !== W || wf.height !== H) { wf.width = W; wf.height = H; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); wfRow = null; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const step = Math.max(1, Math.round(dpr));
    ctx.drawImage(wf, 0, 0, W, H - step, 0, step, W, H - step);
    if (!wfRow || wfRow.width !== W) wfRow = ctx.createImageData(W, 1);
    const d = wfRow.data, n = sm ? sm.length : 0;
    for (let x = 0; x < W; x++) {
      const v = n ? sm[Math.min(n - 1, Math.floor(x / W * n))] : 0;
      const [rr, gg, bb] = color(v * v * 1.3);
      d[x * 4] = rr; d[x * 4 + 1] = gg; d[x * 4 + 2] = bb; d[x * 4 + 3] = 255;
    }
    for (let k = 0; k < step; k++) ctx.putImageData(wfRow, 0, k);
  }

  function drawEnvelope(f) {
    const { ctx, w, h } = fit($('envelope'));
    ctx.clearRect(0, 0, w, h);
    const MAXF = 10, H = h - 14;
    ctx.font = '500 10px -apple-system,system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,.35)';
    for (let k = 0; k <= MAXF; k += 2) ctx.fillText(k + ' Hz', Math.min(w - 14, Math.max(14, k / MAXF * w)), h - 2);
    const env = f && f.envelope; if (!env) return;
    let lo = Infinity, hi = -Infinity;
    for (const v of env.db) { if (v < lo) lo = v; if (v > hi) hi = v; }
    hi = Math.max(hi, lo + 20);
    ctx.beginPath();
    for (let x = 0; x <= w; x++) { const v = env.db[Math.floor(x / w * MAXF / env.binHz)] ?? lo; const y = H - (v - lo) / (hi - lo) * (H - 6); x ? ctx.lineTo(x, y) : ctx.moveTo(0, y); }
    ctx.strokeStyle = '#f5c76a'; ctx.lineWidth = 1.6; ctx.shadowColor = '#f5c76a'; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
  }

  // ---------- per frame ----------
  function update(f, dt) {
    const s = f && f.string, has = !!(s && f.cents != null && (f.mode === 'single' || f.mode === 'beat'));
    if (has) { if (s.index !== lastIdx) { sc = f.cents; lastIdx = s.index; } sc += (f.cents - sc) * ease(dt, 0.12); }
    curF0 = has ? s.hz : (f && f.pitches && f.pitches[0] ? f.pitches[0].hz : curF0);
    // follow current string while zoomed
    if (zoomed && has && !pinch) {
      const span = Math.sqrt(tHi / tLo), m = Math.sqrt(tLo * tHi);
      if (Math.abs(Math.log(m / s.hz)) > 0.001) setView(s.hz / span, s.hz * span);
    }
    const target = has ? Math.max(-50, Math.min(50, sc)) : 0, k = 180, dmp = 2 * Math.sqrt(k) * 0.72;
    dotV += (k * (target - dot) - dmp * dotV) * dt; dot += dotV * dt;
    if (reduced) { dot = target; dotV = 0; }
    $('h-dot').style.transform = `translateX(${dot / 50 * ($('h-dot').parentNode.clientWidth / 2)}px)`;

    const now = !!(has && f.inTune && Math.abs(sc) <= R.IN_TUNE_CENTS);
    tunedHold = now ? tunedHold + dt : Math.max(0, tunedHold - dt * 2);
    const tuned = tunedHold > 0.25;
    if (tuned && !tunedShown) { const r = $('h-str').getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); }
    tunedShown = tuned;
    document.body.classList.toggle('tuned', tuned);

    const mode = f ? f.mode : 'silent';
    setText($('mode-label'), LABEL[mode] || '');
    setText($('src'), f ? (f.source === 'mic' ? '● Mikrofoni' : '◌ Demo') : '–');
    if (mode === 'strum' || mode === 'chord') {
      const ok = f.pitches ? f.pitches.filter(p => p.inTune).length : 0;
      setText($('h-str'), mode === 'chord' && f.chord ? f.chord.name : `${ok}/6`);
      setText($('h-num'), mode === 'chord' ? 'sointu' : 'kieltä vireessä');
      setText($('h-c'), '––'); setText($('h-state'), mode === 'chord' ? 'Sointu tunnistettu' : 'Rämpytys');
    } else {
      setText($('h-str'), s ? s.name : '–');
      setText($('h-num'), s ? `${s.label}. kieli` : '');
      setText($('h-c'), has ? fmtC(sc) : '––');
      setText($('h-state'), !has ? 'Soita kieltä' : tuned ? 'Vireessä ✓' : sc < 0 ? 'Kiristä' : 'Löysää');
    }
    chipEls.forEach((el, i) => { el.classList.toggle('on', has && s.index === i && !tuned); el.classList.toggle('ok', has && s.index === i && tuned); });
    setText($('target'), s ? `${s.name} ${s.hz.toFixed(2)} Hz` : '–');

    // beat
    if (mode === 'beat' && f.beatHz != null) beatS += (f.beatHz - beatS) * ease(dt, 0.15);
    setText($('b-big'), mode === 'beat' && f.beatHz != null ? beatS.toFixed(1) : '–');
    const pair = mode === 'beat' && f.pair ? f.pair.map(p => `<span>${p.label} <i>${p.hz.toFixed(2)} Hz</i></span>`).join('') : '<span>Soita kaksi kieltä</span>';
    if ($('pair').dataset.v !== pair) { $('pair').innerHTML = pair; $('pair').dataset.v = pair; }

    // strum rows: deviation bar from centre (green +, amber -)
    const got = new Array(6).fill(null);
    if (mode === 'strum' && f.pitches) f.pitches.forEach(p => { if (p.string) got[p.string.index] = p; });
    rowEls.forEach((el, i) => {
      const p = got[i];
      if (p) strumC[i] += (p.cents - strumC[i]) * ease(dt, 0.12);
      el.classList.toggle('off', !p); el.classList.toggle('ok', !!(p && p.inTune));
      const x = Math.max(-50, Math.min(50, strumC[i])), pct = Math.abs(x);
      const u = el.querySelector('u');
      u.style.left = (x < 0 ? 50 - pct : 50) + '%'; u.style.width = pct + '%';
      u.style.background = p && p.inTune ? '#6dffad' : x >= 0 ? '#2fd58a' : '#f6a93b';
      setText(el.querySelector('.c'), p ? fmtC(strumC[i]) + ' c' : '–');
    });

    // chord
    setText($('c-name'), f && f.chord ? f.chord.name : '–');
    const cn = f && f.chord ? f.chord.notes.map(hz => `<span>${hz.toFixed(1)} Hz</span>`).join('') : '<span>Soita sointu</span>';
    if ($('c-notes').dataset.v !== cn) { $('c-notes').innerHTML = cn; $('c-notes').dataset.v = cn; }

    if (!pinned && f && mode !== 'silent') show(mode);
  }

  let last = performance.now();
  function tick(nowMs) {
    const dt = Math.min(0.05, (nowMs - last) / 1000); last = nowMs;
    const a = ease(dt, 0.09);
    vLo = Math.exp(Math.log(vLo) + (Math.log(tLo) - Math.log(vLo)) * a);
    vHi = Math.exp(Math.log(vHi) + (Math.log(tHi) - Math.log(vHi)) * a);
    drawBg(reduced ? 0 : nowMs / 1000);
    update(frame, dt);
    drawSpectrum(frame);
    drawWaterfall();
    if (shown === 'beat') drawEnvelope(frame);
    drawFx(dt);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  async function begin(demo) {
    try { await (demo ? R.startDemo() : R.start()); $('start').classList.add('hide'); }
    catch (e) { $('err').textContent = 'Mikrofonia ei saatu käyttöön. Kokeile demoa.'; }
  }
  $('go').addEventListener('click', () => begin(false));
  $('demo').addEventListener('click', () => begin(true));
})();
