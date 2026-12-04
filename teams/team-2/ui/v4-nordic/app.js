// v4-nordic: Scandinavian minimal tuner UI. Talks only to window.RotoUI.
(function () {
  'use strict';
  const CHORD_INK = '#1f5a3d';
  const R = window.RotoUI;
  const G = R.GUITAR;
  const $ = id => document.getElementById(id);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const C = { ink: '#1b1a17', red: '#b3122e', pine: '#1f5a3d', mute: '#8b857a', line: '#d9d2c3', paper: '#fbf8f1' };
  const MODE_FI = { single: 'Yksi kieli', beat: 'Huojunta', strum: 'Kaikki kielet', chord: 'Sointu', silent: 'Kuuntelee' };

  // ---------- strings row ----------
  const strEls = G.map(s => {
    const d = document.createElement('div');
    d.className = 'str';
    d.innerHTML = `<span class="l">${s.name}</span><span class="n">${s.label}</span><span class="c"></span>`;
    $('strings').appendChild(d);
    return d;
  });

  const rowEls = G.map(s => {
    const el = document.createElement('div'); el.className = 'row';
    el.innerHTML = `<span class="rn">${s.label} ${s.name}</span><span class="track"><i class="cdot"></i><b class="bar"></b></span><span class="rv"></span>`;
    $('rows').appendChild(el);
    return { el, bar: el.querySelector('.bar'), val: el.querySelector('.rv') };
  });

  // ---------- canvases (devicePixelRatio aware) ----------
  function fit(cv) {
    const r = cv.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: r.width, h: r.height };
  }

  // Log frequency axis for the main spectrum.
  const FMIN = 65, FMAX = 1400;
  const xOf = (hz, w) => (Math.log(hz / FMIN) / Math.log(FMAX / FMIN)) * w;
  const hzOf = (x, w) => FMIN * Math.pow(FMAX / FMIN, x / w);

  function specPath(ctx, spec, w, h, f0, f1, toX) {
    ctx.beginPath();
    const step = 1;
    for (let x = 0; x <= w; x += step) {
      const a = f0(x), b = f0(x + step);
      let i0 = Math.floor(a / spec.binHz), i1 = Math.max(i0, Math.floor(b / spec.binHz));
      let m = -200;
      for (let i = i0; i <= i1 && i < spec.db.length; i++) if (spec.db[i] > m) m = spec.db[i];
      if (i1 === i0) m = R.dbAt(spec, a);
      const y = h - 4 - R.norm(spec, m) * (h - 30);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }

  function tick(ctx, x, y0, y1, color, width) {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
  }

  function drawSpectrum(f, sm) {
    const { ctx, w, h } = fit($('spectrum'));
    ctx.clearRect(0, 0, w, h);
    // baseline
    ctx.strokeStyle = C.line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h - 3.5); ctx.lineTo(w, h - 3.5); ctx.stroke();

    // green target markers for all six strings
    ctx.font = '600 10px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    G.forEach(s => {
      const x = xOf(s.hz, w);
      const active = f.string && f.string.index === s.index;
      tick(ctx, x, h - 4, active ? 10 : 22, C.pine, active ? 1.6 : 1);
      ctx.fillStyle = C.pine; ctx.fillText(s.name, x, active ? 8 : 18);
    });

    // chord: highlight member notes as soft bands
    if (f.mode === 'chord' && f.chord) {
      ctx.fillStyle = 'rgba(31,90,61,0.10)';
      f.chord.notes.forEach(hz => { const x = xOf(hz, w); ctx.fillRect(x - 5, 0, 10, h - 4); });
    }

    // spectrum line art
    if (f.spectrum) {
      ctx.lineJoin = 'round';
      specPath(ctx, f.spectrum, w, h, x => hzOf(x, w));
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1.1; ctx.stroke();
    }

    // red harmonic cursor families
    const fam = (base, color, alpha, labels = true) => {
      ctx.globalAlpha = alpha;
      for (let k = 1; k <= 8; k++) {
        const hz = base * k; if (hz > FMAX) break;
        const x = xOf(hz, w);
        tick(ctx, x, h - 4, h - (k === 1 ? 40 : 26), color, k === 1 ? 2 : 1.2);
        if (labels && k <= 4) { ctx.fillStyle = color; ctx.fillText(k + '×', x, h - (k === 1 ? 44 : 30)); }
      }
      ctx.globalAlpha = 1;
    };
    if ((f.mode === 'single' || f.mode === 'beat') && f.hz) fam(f.hz, C.red, 1);
    if (f.mode === 'beat' && f.pair) fam(f.pair[1].hz, C.pine, 0.8);
    if ((f.mode === 'strum' || f.mode === 'chord') && f.pitches) {
      f.pitches.forEach(p => fam(p.hz, p.inTune ? C.pine : C.red, 0.75, false));
    }
  }

  // Inset: zoom band (single), envelope spectrum (beat), cents bars (strum/chord).
  function drawInset(f, sm) {
    const { ctx, w, h } = fit($('inset'));
    ctx.clearRect(0, 0, w, h);
    ctx.font = '600 9px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center';
    const label = $('insetLabel');
    if (f.mode === 'beat' && f.envelope) {
      label.textContent = 'Verhokäyrä 0–5 Hz';
      const env = f.envelope, fmax = 5;
      const spec = { binHz: env.binHz, db: env.db, minDb: -75, maxDb: -10 };
      specPath(ctx, spec, w, h, x => (x / w) * fmax);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.stroke();
      if (f.beatHz) { const x = (f.beatHz / fmax) * w; tick(ctx, x, 4, h - 4, C.red, 1.5); }
      return;
    }
    if (f.mode === 'single' && f.string && f.spectrum) {
      label.textContent = 'Lähikuva ±50 snt';
      const tgt = f.string.hz;
      const toHz = x => tgt * Math.pow(2, ((x / w) * 100 - 50) / 1200);
      tick(ctx, w / 2, 0, h, C.pine, 1.5);
      tick(ctx, w * 0.45, h - 8, h, C.line, 1); tick(ctx, w * 0.55, h - 8, h, C.line, 1);
      specPath(ctx, f.spectrum, w, h, toHz);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 1.1; ctx.stroke();
      if (sm.cents != null) {
        const x = ((Math.max(-50, Math.min(50, sm.cents)) + 50) / 100) * w;
        tick(ctx, x, 4, h - 4, f.inTune ? C.pine : C.red, 2);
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
      const n = f.pitches.length, bw = w / n;
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
      f.pitches.forEach((p, i) => {
        const c = Math.max(-40, Math.min(40, p.cents));
        const y = h / 2 - (c / 40) * (h / 2 - 12);
        ctx.fillStyle = p.inTune ? C.pine : C.red;
        ctx.beginPath(); ctx.arc(bw * (i + 0.5), y, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = C.mute; ctx.fillText(p.string.name, bw * (i + 0.5), h - 2);
      });
      return;
    }
    label.textContent = 'Lähikuva';
  }

  // ---------- smoothing state ----------
  const sm = { cents: null, beat: null, strum: new Array(6).fill(null), last: performance.now() };
  const TAU = 0.12; // seconds, light smoothing only
  const lerpTo = (cur, tgt, a) => (cur == null || tgt == null ? tgt : cur + (tgt - cur) * a);
  let dotX = 0.5;

  const fmtCents = c => { const r = Math.round(c); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r); };

  function render(f) {
    const now = performance.now(), dt = Math.min(0.1, (now - sm.last) / 1000); sm.last = now;
    const a = 1 - Math.exp(-dt / TAU);
    R.fillJuryFields(f);

    sm.cents = lerpTo(sm.cents, f.cents, a);
    sm.beat = lerpTo(sm.beat, f.beatHz, a);

    $('mode').textContent = MODE_FI[f.mode] || '';
    const body = document.body;
    const tuned = !!f.inTune && (f.mode === 'single' || f.mode === 'beat');
    const allTuned = (f.mode === 'strum') && f.pitches.length > 0 && f.pitches.every(p => p.inTune);
    body.classList.toggle('tuned', tuned || allTuned);
    body.classList.toggle('multi', f.mode === 'strum' || f.mode === 'chord');

    // strings row
    const perString = new Array(6).fill(null);
    if (f.pitches) f.pitches.forEach(p => { if (p.string) perString[p.string.index] = p; });
    strEls.forEach((el, i) => {
      let on = false, ok = false, txt = '';
      if ((f.mode === 'single' || f.mode === 'beat') && f.string) {
        on = f.string.index === i; ok = on && f.inTune;
      } else if (f.mode === 'strum' || f.mode === 'chord') {
        const p = perString[i];
        if (p) {
          sm.strum[i] = lerpTo(sm.strum[i], p.cents, a);
          on = true; ok = f.mode === 'chord' || p.inTune; txt = f.mode === 'chord' ? '•' : fmtCents(sm.strum[i]);
        } else sm.strum[i] = null;
      }
      el.classList.toggle('on', on); el.classList.toggle('ok', ok);
      const c = el.lastChild; if (c.textContent !== txt) c.textContent = txt;
    });

    // hero number
    let big = '–', unit = '', sub = 'Soita kieltä', flat = false, sharp = false, railC = null;
    if (f.mode === 'single' && sm.cents != null) {
      big = fmtCents(sm.cents); unit = 'snt'; railC = sm.cents;
      if (f.inTune) sub = `Vireessä · ${f.string.name} (${f.string.label})`;
      else if (sm.cents < 0) { sub = `− matala · kiristä ${f.string.name}`; flat = true; }
      else { sub = `+ korkea · löysää ${f.string.name}`; sharp = true; }
    } else if (f.mode === 'beat') {
      big = sm.beat != null ? sm.beat.toFixed(1) : '0.0'; unit = 'Hz';
      railC = sm.cents;
      sub = f.inTune ? 'Vireessä · ei huojuntaa'
        : `Huojunta · ${f.pair ? f.pair.map(p => p.label).join(' ja ') : ''}`;
    } else if (f.mode === 'strum') {
      const off = f.pitches.filter(p => !p.inTune).length;
      big = String(6 - off); unit = '/ 6';
      sub = off ? `${off} kieltä pois vireestä` : 'Kaikki kielet vireessä';
    } else if (f.mode === 'chord' && f.chord) {
      big = f.chord.name; unit = '';
      sub = `Sointu · ${f.chord.notes.length} säveltä`;
    } else if (f.mode === 'silent') {
      sub = 'Kuuntelee…';
    }
    $('big').textContent = big; $('unit').textContent = unit;
    if ($('sub').textContent !== sub) $('sub').textContent = sub;
    body.classList.toggle('flat', flat); body.classList.toggle('sharp', sharp);

    // rail dot
    const dot = $('dot');
    if (railC != null) {
      const tgt = (Math.max(-50, Math.min(50, railC)) + 50) / 100;
      dotX = reduce ? tgt : dotX + (tgt - dotX) * Math.min(1, a * 1.5);
      dot.style.opacity = 1;
      dot.style.transform = `translateX(${dotX * dot.parentNode.clientWidth}px)`;
    } else dot.style.opacity = 0;

    // strum rows: deviation bar anchored on a centre dot
    const rowsEl = $('rows');
    rowsEl.hidden = f.mode !== 'strum';
    if (f.mode === 'strum') rowEls.forEach((r, i) => {
      const c = sm.strum[i], p = perString[i];
      if (c == null) { r.bar.style.width = '0'; r.val.textContent = ''; return; }
      const frac = Math.min(1, Math.abs(c) / 50) * 50;
      r.bar.style.width = frac + '%';
      r.bar.style.left = c >= 0 ? '50%' : (50 - frac) + '%';
      r.el.classList.toggle('ok', p.inTune); r.el.classList.toggle('neg', c < 0);
      r.val.textContent = fmtCents(c) + ' c';
    });

    drawSpectrum(f, sm);
    drawInset(f, sm);
  }

  R.subscribe(render);

  // ---------- start ----------
  async function go(demo) {
    try {
      await (demo ? R.startDemo() : R.start());
      $('intro').classList.add('gone');
    } catch (e) {
      $('err').textContent = 'Mikrofoni ei auennut. Kokeile demoa.';
    }
  }
  $('startBtn').addEventListener('click', () => go(false));
  $('demoBtn').addEventListener('click', e => { e.preventDefault(); go(true); });
})();
