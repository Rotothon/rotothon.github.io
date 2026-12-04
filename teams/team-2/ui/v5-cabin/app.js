// v5-cabin: cozy log-cabin tuner UI. Talks only to window.RotoUI.
(function () {
  'use strict';
  const CHORD_INK = '#ffd27a';
  const R = window.RotoUI;
  const G = R.GUITAR;
  const $ = id => document.getElementById(id);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const MODE_FI = { single: 'Yksi kieli', beat: 'Huojunta', strum: 'Kaikki kielet', chord: 'Sointu', silent: 'Kuuntelee' };
  const HUES = ['#ffb347', '#ff7a2a', '#ffd27a', '#f06a4a', '#ffe9a8', '#e8932f'];

  // Deterministic pseudo-random (sin hash) only.
  const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  // ---------- gingerbread string cookies ----------
  const COOKIE = 'M50 8 a16 16 0 1 1 -0.1 0 Z M34 34 Q20 36 10 46 Q4 54 12 58 Q22 60 32 52 L32 72 Q22 92 26 98 Q34 104 42 94 L50 82 L58 94 Q66 104 74 98 Q78 92 68 72 L68 52 Q78 60 88 58 Q96 54 90 46 Q80 36 66 34 Z';
  const strEls = G.map(s => {
    const d = document.createElement('div');
    d.className = 'cookie';
    d.innerHTML = `<svg viewBox="0 0 100 108" aria-hidden="true"><path class="body" d="${COOKIE}"/></svg>` +
      `<span class="n">${s.label}</span><span class="l">${s.name}</span><span class="c"></span>`;
    $('strings').appendChild(d);
    return d;
  });

  function fit(cv) {
    const r = cv.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: r.width, h: r.height };
  }

  const FMIN = 65, FMAX = 1400;
  const xOf = (hz, w) => (Math.log(hz / FMIN) / Math.log(FMAX / FMIN)) * w;
  const hzOf = (x, w) => FMIN * Math.pow(FMAX / FMIN, x / w);

  function specPath(ctx, spec, w, h, toHz) {
    ctx.beginPath();
    for (let x = 0; x <= w; x++) {
      const a = toHz(x), b = toHz(x + 1);
      const i0 = Math.floor(a / spec.binHz), i1 = Math.max(i0, Math.floor(b / spec.binHz));
      let m = -200;
      for (let i = i0; i <= i1 && i < spec.db.length; i++) if (spec.db[i] > m) m = spec.db[i];
      if (i1 === i0) m = R.dbAt(spec, a);
      const y = h - 4 - R.norm(spec, m) * (h - 26);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }

  // Small candle-flame shape used as harmonic cursor head.
  function flame(ctx, x, y, s, color, t) {
    const sway = reduce ? 0 : Math.sin(t * 9 + x) * s * 0.15;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - s * 0.55, y - s * 0.6, x + sway, y - s * 1.5);
    ctx.quadraticCurveTo(x + s * 0.55, y - s * 0.6, x, y);
    ctx.fill();
  }

  function drawSpectrum(f, t) {
    const { ctx, w, h } = fit($('spectrum'));
    ctx.clearRect(0, 0, w, h);
    ctx.font = '600 10px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    // target markers for all six strings (pine green notches)
    G.forEach(s => {
      const x = xOf(s.hz, w);
      const active = f.string && f.string.index === s.index;
      ctx.strokeStyle = active ? 'rgba(127,194,139,.9)' : 'rgba(127,194,139,.35)';
      ctx.lineWidth = active ? 1.5 : 1;
      ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x, 14); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#7fc28b'; ctx.fillText(s.name, x, 10);
    });
    if (f.mode === 'chord' && f.chord) {
      f.chord.notes.forEach(hz => {
        const x = xOf(hz, w);
        const g = ctx.createLinearGradient(0, h, 0, 0);
        g.addColorStop(0, 'rgba(255,180,70,.35)'); g.addColorStop(1, 'rgba(255,180,70,0)');
        ctx.fillStyle = g; ctx.fillRect(x - 6, 14, 12, h - 14);
      });
    }
    if (f.spectrum) {
      specPath(ctx, f.spectrum, w, h, x => hzOf(x, w));
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
      const g = ctx.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, 'rgba(255,90,20,.35)'); g.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = g; ctx.fill();
      specPath(ctx, f.spectrum, w, h, x => hzOf(x, w));
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(255,140,40,.9)'; ctx.shadowBlur = 8;
      ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.shadowBlur = 0;
    }
    const fam = (base, color, alpha, labels = true) => {
      ctx.globalAlpha = alpha;
      for (let k = 1; k <= 8; k++) {
        const hz = base * k; if (hz > FMAX) break;
        const x = xOf(hz, w), top = k === 1 ? 32 : 46;
        ctx.strokeStyle = color; ctx.lineWidth = k === 1 ? 1.6 : 1;
        ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x, top); ctx.stroke();
        flame(ctx, x, top, k === 1 ? 11 : 7, color, t + k);
        if (labels && k <= 3) { ctx.fillStyle = color; ctx.fillText(k + '×', x + 10, top + 2); }
      }
      ctx.globalAlpha = 1;
    };
    if ((f.mode === 'single' || f.mode === 'beat') && f.hz) fam(f.hz, '#ffd27a', 1);
    if (f.mode === 'beat' && f.pair) fam(f.pair[1].hz, '#ff7a2a', 0.8);
    if ((f.mode === 'strum' || f.mode === 'chord') && f.pitches) {
      f.pitches.forEach((p, i) => fam(p.hz, p.inTune ? '#9fe0a0' : HUES[(p.string ? p.string.index : i) % 6], 0.8, false));
    }
  }

  function drawInset(f, sm) {
    const { ctx, w, h } = fit($('inset'));
    ctx.clearRect(0, 0, w, h);
    const label = $('insetLabel');
    ctx.font = '600 9px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    const glowLine = () => { ctx.shadowColor = 'rgba(255,140,40,.9)'; ctx.shadowBlur = 6; ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 1.3; ctx.stroke(); ctx.shadowBlur = 0; };
    if (f.mode === 'beat' && f.envelope) {
      label.textContent = 'Verhokäyrä 0–5 Hz';
      specPath(ctx, { binHz: f.envelope.binHz, db: f.envelope.db, minDb: -75, maxDb: -10 }, w, h, x => (x / w) * 5);
      glowLine();
      if (f.beatHz) { const x = (f.beatHz / 5) * w; ctx.strokeStyle = '#ffe9a8'; ctx.beginPath(); ctx.moveTo(x, 18); ctx.lineTo(x, h); ctx.stroke(); }
      return;
    }
    if (f.mode === 'single' && f.string && f.spectrum) {
      label.textContent = 'Lähikuva ±50 snt';
      const tgt = f.string.hz;
      ctx.strokeStyle = 'rgba(127,194,139,.9)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(w / 2, 14); ctx.lineTo(w / 2, h); ctx.stroke();
      specPath(ctx, f.spectrum, w, h, x => tgt * Math.pow(2, ((x / w) * 100 - 50) / 1200));
      glowLine();
      if (sm.cents != null) {
        const x = ((Math.max(-50, Math.min(50, sm.cents)) + 50) / 100) * w;
        flame(ctx, x, 30, 10, f.inTune ? '#9fe0a0' : '#ffd27a', performance.now() / 1000);
      }
      return;
    }
    if (f.mode === 'chord' && f.chord) {
      label.textContent = 'Soinnun sävelet (Hz)';
      const n = f.chord.notes.length, bw = w / n;
      ctx.font = '600 13px -apple-system, system-ui, sans-serif';
      f.chord.notes.forEach((hz, i) => { ctx.fillStyle = CHORD_INK; ctx.fillText(hz.toFixed(1), bw * (i + 0.5), h / 2 + 8); });
      return;
    }
    if (f.mode === 'strum' && f.pitches && f.pitches.length) {
      label.textContent = 'Sentit kielittäin';
      const n = f.pitches.length, bw = w / n, mid = h / 2 + 6;
      ctx.strokeStyle = 'rgba(255,200,140,.25)'; ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke();
      f.pitches.forEach((p, i) => {
        const c = Math.max(-40, Math.min(40, p.cents)), y = mid - (c / 40) * (h / 2 - 14);
        ctx.fillStyle = p.inTune ? '#9fe0a0' : '#ff9a4a';
        ctx.fillRect(bw * (i + 0.5) - 3, Math.min(mid, y), 6, Math.abs(y - mid) + 1);
        ctx.fillStyle = '#b08d68'; ctx.fillText(p.string.name, bw * (i + 0.5), h - 2);
      });
      return;
    }
    label.textContent = 'Lähikuva';
  }

  // Candle that flickers at the beat rate in beat mode.
  function drawCandle(f, t) {
    const { ctx, w, h } = fit($('candle'));
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2, base = h - 26;
    ctx.fillStyle = '#efe2c8'; ctx.fillRect(cx - 9, base, 18, 26);
    ctx.fillStyle = '#c8b898'; ctx.fillRect(cx - 9, base, 18, 3);
    let amp = 0.85 + (reduce ? 0 : 0.08 * Math.sin(t * 11) * Math.sin(t * 7.3));
    if (f.mode === 'beat' && f.beatHz) amp = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(2 * Math.PI * f.beatHz * t));
    const fh = 40 * amp, sway = reduce ? 0 : Math.sin(t * 5) * 2;
    const g = ctx.createRadialGradient(cx, base - fh * 0.35, 1, cx, base - fh * 0.4, fh);
    g.addColorStop(0, 'rgba(255,200,100,.5)'); g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const fg = ctx.createLinearGradient(0, base, 0, base - fh);
    fg.addColorStop(0, '#ff6a1a'); fg.addColorStop(0.4, '#ffb347'); fg.addColorStop(1, '#fff3c4');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.moveTo(cx, base);
    ctx.quadraticCurveTo(cx - 11, base - fh * 0.4, cx + sway, base - fh);
    ctx.quadraticCurveTo(cx + 11, base - fh * 0.4, cx, base); ctx.fill();
    ctx.strokeStyle = '#2b1a0f'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx, base - 5); ctx.stroke();
  }

  // ---------- analog brass VU gauge with spring physics ----------
  const needle = { pos: 0, vel: 0 };
  let glow = 0;
  function drawGauge(target, active, tuned, dt) {
    const { ctx, w, h } = fit($('gauge'));
    ctx.clearRect(0, 0, w, h);
    // spring: slightly underdamped
    const k = 140, c = 2 * Math.sqrt(k) * 0.55;
    if (reduce) { needle.pos = target; needle.vel = 0; }
    else {
      const steps = 4, sdt = dt / steps;
      for (let i = 0; i < steps; i++) { needle.vel += (k * (target - needle.pos) - c * needle.vel) * sdt; needle.pos += needle.vel * sdt; }
    }
    glow += ((tuned ? 1 : 0) - glow) * Math.min(1, dt * 4);

    const cx = w / 2, cy = h - 10, r = Math.min(w * 0.46, h - 24);
    const A = Math.PI * 0.3; // half sweep
    // face
    const face = ctx.createRadialGradient(cx, cy - r * 0.4, 10, cx, cy, r * 1.2);
    face.addColorStop(0, `rgb(${250},${236 + glow * 6},${200 - glow * 30})`);
    face.addColorStop(1, `rgb(${214 + glow * 30},${180 + glow * 30},${120})`);
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r + 8, -Math.PI / 2 - A - 0.12, -Math.PI / 2 + A + 0.12); ctx.closePath(); ctx.fill();
    if (glow > 0.01) { ctx.save(); ctx.globalAlpha = glow; ctx.shadowColor = '#ffb347'; ctx.shadowBlur = 30; ctx.fill(); ctx.restore(); }
    // in-tune zone (±5 c)
    const ang = cents => -Math.PI / 2 + (Math.max(-50, Math.min(50, cents)) / 50) * A;
    ctx.strokeStyle = 'rgba(60,140,70,.75)'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(cx, cy, r - 6, ang(-5), ang(5)); ctx.stroke();
    ctx.strokeStyle = 'rgba(200,60,40,.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, r - 6, ang(-50), ang(-25)); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r - 6, ang(25), ang(50)); ctx.stroke();
    // ticks
    ctx.strokeStyle = '#3a2414'; ctx.fillStyle = '#3a2414';
    ctx.font = '12px Georgia, serif'; ctx.textAlign = 'center';
    for (let cc = -50; cc <= 50; cc += 5) {
      const a = ang(cc), major = cc % 25 === 0;
      const r0 = r - (major ? 22 : 14), r1 = r - 10;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
      if (major) ctx.fillText(cc === 0 ? '0' : (cc > 0 ? '+' : '−') + Math.abs(cc), cx + Math.cos(a) * (r - 34), cy + Math.sin(a) * (r - 34) + 4);
    }
    ctx.font = 'italic 12px Georgia, serif';
    ctx.fillText('matala', cx - r * 0.5, cy - r * 0.16); ctx.fillText('korkea', cx + r * 0.5, cy - r * 0.16);
    ctx.fillText('snt', cx, cy - r * 0.42);
    // needle
    const a = ang(needle.pos);
    ctx.globalAlpha = active ? 1 : 0.35;
    ctx.strokeStyle = '#7a1a10'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4)); ctx.stroke();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; ctx.globalAlpha = 1;
    // brass hub
    const hub = ctx.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 12);
    hub.addColorStop(0, '#fff1c4'); hub.addColorStop(1, '#a07428');
    ctx.fillStyle = hub; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
  }

  // ---------- floating embers (celebration, visual only) ----------
  const embers = []; let emberSeed = 1;
  function drawEmbers(spawn, dt) {
    const { ctx, w, h } = fit($('embers'));
    ctx.clearRect(0, 0, w, h);
    if (spawn && !reduce && embers.length < 90) {
      for (let i = 0; i < 1; i++) {
        const s = emberSeed++;
        embers.push({ x: w * (0.15 + 0.7 * hash(s)), y: h + 6, vy: 40 + 60 * hash(s + 0.5), ph: hash(s + 0.9) * 6.28, r: 0.8 + 1.4 * hash(s + 0.3), life: 0 });
      }
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.life += dt; e.y -= e.vy * dt; e.x += Math.sin(e.life * 2 + e.ph) * 18 * dt;
      const al = Math.max(0, 1 - e.life / 4);
      if (al <= 0 || e.y < -10) { embers.splice(i, 1); continue; }
      const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 4);
      g.addColorStop(0, `rgba(255,220,140,${al})`); g.addColorStop(1, 'rgba(255,100,20,0)');
      ctx.fillStyle = g; ctx.fillRect(e.x - e.r * 4, e.y - e.r * 4, e.r * 8, e.r * 8);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------- render ----------
  const sm = { cents: null, beat: null, strum: new Array(6).fill(null), last: performance.now() };
  const TAU = 0.12;
  const lerpTo = (cur, tgt, a) => (cur == null || tgt == null ? tgt : cur + (tgt - cur) * a);
  const fmtCents = c => { const r = Math.round(c); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r); };

  function render(f) {
    const now = performance.now(), dt = Math.min(0.1, (now - sm.last) / 1000); sm.last = now;
    const t = now / 1000, a = 1 - Math.exp(-dt / TAU);
    R.fillJuryFields(f);
    sm.cents = lerpTo(sm.cents, f.cents, a);
    sm.beat = lerpTo(sm.beat, f.beatHz, a);
    $('mode').textContent = MODE_FI[f.mode] || '';

    const perString = new Array(6).fill(null);
    if (f.pitches) f.pitches.forEach(p => { if (p.string) perString[p.string.index] = p; });
    const allTuned = f.mode === 'strum' && f.pitches.length > 0 && f.pitches.every(p => p.inTune);
    const tuned = (!!f.inTune && (f.mode === 'single' || f.mode === 'beat')) || allTuned;
    document.body.classList.toggle('tuned', tuned);

    strEls.forEach((el, i) => {
      let on = false, ok = false, txt = '';
      if ((f.mode === 'single' || f.mode === 'beat') && f.string) { on = f.string.index === i; ok = on && f.inTune; }
      else if (f.mode === 'strum' || f.mode === 'chord') {
        const p = perString[i];
        if (p) { sm.strum[i] = lerpTo(sm.strum[i], p.cents, a); on = true; ok = f.mode === 'chord' || p.inTune; txt = f.mode === 'chord' ? '•' : fmtCents(sm.strum[i]); }
        else sm.strum[i] = null;
      }
      el.classList.toggle('on', on); el.classList.toggle('ok', ok);
      const c = el.lastChild; if (c.textContent !== txt) c.textContent = txt;
    });

    let big = '–', sub = 'Soita kieltä', needleC = 0, active = false;
    if (f.mode === 'single' && sm.cents != null) {
      big = fmtCents(sm.cents) + ' snt'; needleC = sm.cents; active = true;
      sub = f.inTune ? `Vireessä · ${f.string.name} (${f.string.label}. kieli)`
        : sm.cents < 0 ? `− matala · kiristä ${f.string.name}` : `+ korkea · löysää ${f.string.name}`;
    } else if (f.mode === 'beat') {
      big = (sm.beat != null ? sm.beat.toFixed(1) : '0.0') + ' Hz'; needleC = sm.cents || 0; active = true;
      sub = f.inTune ? 'Vireessä · huojunta loppui' : 'Huojunta · ' + (f.pair ? f.pair.map(p => p.label).join(' ja ') : '');
    } else if (f.mode === 'strum') {
      let worst = null; f.pitches.forEach(p => { if (!worst || Math.abs(p.cents) > Math.abs(worst.cents)) worst = p; });
      const off = f.pitches.filter(p => !p.inTune).length;
      big = (6 - off) + ' / 6';
      if (worst) { needleC = sm.strum[worst.string.index] ?? worst.cents; active = true; }
      sub = off ? `${off} kieltä pois vireestä · eniten ${worst.string.name} ${fmtCents(worst.cents)}` : 'Kaikki kielet vireessä';
    } else if (f.mode === 'chord' && f.chord) {
      big = f.chord.name;
      sub = `Sointu · ${f.chord.notes.length} säveltä soi`;
    } else if (f.mode === 'silent') sub = 'Kuuntelee takkatulen ääressä…';
    $('big').textContent = big;
    if ($('sub').textContent !== sub) $('sub').textContent = sub;

    drawGauge(needleC, active, tuned, dt);
    drawSpectrum(f, t);
    drawInset(f, sm);
    drawCandle(f, t);
    drawEmbers(tuned, dt);
  }
  R.subscribe(render);

  async function go(demo) {
    try { await (demo ? R.startDemo() : R.start()); $('intro').classList.add('gone'); }
    catch (e) { $('err').textContent = 'Mikrofoni ei auennut. Kokeile demoa.'; }
  }
  $('startBtn').addEventListener('click', () => go(false));
  $('demoBtn').addEventListener('click', e => { e.preventDefault(); go(true); });
})();
