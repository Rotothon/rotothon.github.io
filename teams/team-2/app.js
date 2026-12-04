// Plain working page on top of window.TunerEngine: spectrum with string targets and harmonic cursor families,
// zoomable frequency band, nearest string + cents + in-tune state, waterfall, envelope spectrum for beats,
// per-string chips for strum and chord. All drawing reads engine frames.

(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const specCanvas = $('spectrum'), fallCanvas = $('waterfall');
  const sctx = specCanvas.getContext('2d'), wctx = fallCanvas.getContext('2d');

  const FULL = { min: 65, max: 1400 };
  const LIMIT = { min: 30, max: 5000 };
  const MIN_SPAN_CENTS = 20;
  const DB_RANGE = 70;
  const view = { min: FULL.min, max: FULL.max };
  let zoomMode = 'full';       // 'full' | 'string' (follows the sounding string) | 'manual'
  let lastFrame = null, topDb = -30, viewChanged = true;

  // ---------- frequency axis (logarithmic: equal cents are equal pixels) ----------
  const xOf = (hz, w) => (Math.log(hz / view.min) / Math.log(view.max / view.min)) * w;
  const hzAt = (x, w) => view.min * Math.pow(view.max / view.min, x / w);
  const spanCents = () => 1200 * Math.log2(view.max / view.min);

  function setView(min, max) {
    let span = Math.log(max / min);
    const minSpan = (MIN_SPAN_CENTS / 1200) * Math.LN2, maxSpan = Math.log(LIMIT.max / LIMIT.min);
    const centre = Math.log(min) + span / 2;
    span = Math.min(maxSpan, Math.max(minSpan, span));
    let lo = centre - span / 2;
    lo = Math.min(Math.log(LIMIT.max) - span, Math.max(Math.log(LIMIT.min), lo));
    const nMin = Math.exp(lo), nMax = Math.exp(lo + span);
    if (Math.abs(nMin - view.min) > 1e-6 || Math.abs(nMax - view.max) > 1e-6) viewChanged = true;
    view.min = nMin; view.max = nMax;
  }

  function zoomAt(frac, factor) {
    const span = Math.log(view.max / view.min), c = Math.log(view.min) + frac * span;
    const n = span / factor;
    setView(Math.exp(c - frac * n), Math.exp(c + (1 - frac) * n));
  }

  function setMode(m) {
    zoomMode = m;
    $('zoom-full').classList.toggle('on', m === 'full');
    $('zoom-string').classList.toggle('on', m === 'string');
    if (m === 'full') setView(FULL.min, FULL.max);
  }

  // In string mode the band is centred on the target of the sounding string, as narrow as the offset allows.
  let followed = null, followHalf = 50;
  function followString(frame) {
    if (zoomMode !== 'string' || !frame.string) return;
    const need = Math.abs(frame.cents) * 1.25;
    let half = 50;
    for (const h of [50, 100, 200, 400]) { half = h; if (h >= need) break; }
    if (frame.string !== followed || half > followHalf || half < followHalf / 2) {
      followed = frame.string; followHalf = half;
    }
    const r = Math.pow(2, followHalf / 1200);
    setView(followed.hz / r, followed.hz * r);
  }

  // ---------- gestures: drag pans, pinch and wheel zoom ----------
  const pointers = new Map();
  let pinchDist = 0;
  function attachGestures(canvas) {
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, e.clientX);
      pinchDist = 0;
    });
    canvas.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      const w = canvas.clientWidth, prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, e.clientX);
      if (pointers.size === 1) {
        const dx = e.clientX - prev;
        if (!dx) return;
        const r = Math.pow(view.max / view.min, -dx / w);
        setMode('manual');
        setView(view.min * r, view.max * r);
      } else if (pointers.size === 2) {
        const xs = [...pointers.values()];
        const dist = Math.abs(xs[0] - xs[1]);
        const rect = canvas.getBoundingClientRect();
        if (pinchDist > 10 && dist > 10) {
          setMode('manual');
          zoomAt(((xs[0] + xs[1]) / 2 - rect.left) / w, dist / pinchDist);
        }
        pinchDist = dist;
      }
    });
    const end = e => { pointers.delete(e.pointerId); pinchDist = 0; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      setMode('manual');
      zoomAt((e.clientX - rect.left) / rect.width, Math.exp(-e.deltaY * 0.003));
    }, { passive: false });
  }
  attachGestures(specCanvas);
  attachGestures(fallCanvas);
  $('zoom-full').addEventListener('click', () => setMode('full'));
  $('zoom-string').addEventListener('click', () => { followed = null; setMode('string'); if (lastFrame) followString(lastFrame); });
  $('zoom-in').addEventListener('click', () => { setMode('manual'); zoomAt(focusFrac(), 2); });
  $('zoom-out').addEventListener('click', () => { setMode('manual'); zoomAt(focusFrac(), 0.5); });
  // + and - zoom around the sounding note when it is on screen, otherwise around the middle.
  function focusFrac() {
    if (lastFrame && lastFrame.hz) {
      const f = xOf(lastFrame.hz, 1);
      if (f > 0.05 && f < 0.95) return f;
    }
    return 0.5;
  }

  // ---------- canvas sizing ----------
  function fit(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; viewChanged = true; }
    return dpr;
  }

  // Spectrum level for one pixel column: the maximum over the bins it covers, interpolated when it covers less than one.
  function columnDb(spec, f0, f1) {
    const b0 = f0 / spec.binHz, b1 = f1 / spec.binHz, n = spec.db.length;
    if (b1 >= n - 1) return -120;
    if (b1 - b0 < 1) {
      const c = (b0 + b1) / 2, i = Math.floor(c), fr = c - i;
      return spec.db[i] + (spec.db[i + 1] - spec.db[i]) * fr;
    }
    let m = -200;
    for (let i = Math.ceil(b0); i <= b1; i++) if (spec.db[i] > m) m = spec.db[i];
    return m;
  }

  // Zoomed in, a spectral peak is far wider than the band (a 0.34 s window cannot resolve 1 Hz). The engine also
  // measures the instantaneous frequency of every bin; moving each bin's power to that frequency collapses a
  // partial's whole lobe into one sharp line at its true frequency. Returns dB per pixel column.
  const SHARP_BELOW_CENTS = 900;
  function sharpColumns(spec, w, out) {
    out.fill(0);
    const n = spec.db.length;
    const i0 = Math.max(1, Math.floor((view.min - 8) / spec.binHz)), i1 = Math.min(n - 1, Math.ceil((view.max + 8) / spec.binHz));
    for (let i = i0; i <= i1; i++) {
      const f = spec.instHz[i];
      if (f <= view.min || f >= view.max) continue;
      out[Math.floor(xOf(f, w))] += Math.pow(10, spec.db[i] / 10);
    }
    for (let x = 0; x < w; x++) out[x] = out[x] > 0 ? 10 * Math.log10(out[x]) - spec.lobeDb : -200;
    return out;
  }
  const isSharp = spec => !!spec.instHz && spanCents() <= SHARP_BELOW_CENTS;
  let sharpA = new Float32Array(1), sharpB = new Float32Array(1);

  const STRING_COLOR = '#6fb7ff', CURSOR_COLOR = '#ffb020', OK_COLOR = '#3cdc82';
  const FAMILY_COLORS = ['#ff6b6b', '#ffb020', '#ffe45c', '#5ee6a8', '#5cc8ff', '#c79bff']; // strings 6..1

  function drawSpectrum(frame) {
    const dpr = fit(specCanvas), w = specCanvas.width, h = specCanvas.height, c = sctx;
    const spec = frame.spectrum;
    c.clearRect(0, 0, w, h);
    const padTop = 30 * dpr, padBottom = 16 * dpr, plotH = h - padTop - padBottom;
    const yOf = db => padTop + (1 - (db - (topDb - DB_RANGE)) / DB_RANGE) * plotH;
    c.font = `${11 * dpr}px -apple-system, system-ui, sans-serif`;
    c.textBaseline = 'alphabetic';

    // grid: cents around the string when zoomed in, hertz otherwise
    const cSpan = spanCents();
    const ref = frame.string || nearestString(Math.sqrt(view.min * view.max));
    c.strokeStyle = '#16202b'; c.fillStyle = '#62738a'; c.lineWidth = dpr; c.textAlign = 'center';
    if (cSpan <= 900) {
      let step = 100;
      for (const s of [1, 2, 5, 10, 20, 50, 100]) { step = s; if ((s / cSpan) * w >= 44 * dpr) break; }
      const lo = Math.ceil((1200 * Math.log2(view.min / ref.hz)) / step), hi = Math.floor((1200 * Math.log2(view.max / ref.hz)) / step);
      for (let i = lo; i <= hi; i++) {
        const x = xOf(ref.hz * Math.pow(2, (i * step) / 1200), w);
        c.beginPath(); c.moveTo(x, padTop); c.lineTo(x, h - padBottom); c.stroke();
        const v = i * step;
        c.fillText((v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' c', x, h - 4 * dpr);
      }
    } else {
      for (const f of [50, 100, 200, 300, 500, 700, 1000, 1500, 2000, 3000, 4000]) {
        if (f <= view.min || f >= view.max) continue;
        const x = xOf(f, w);
        c.beginPath(); c.moveTo(x, padTop); c.lineTo(x, h - padBottom); c.stroke();
        c.fillText(f + ' Hz', x, h - 4 * dpr);
      }
    }

    // in-tune band of every string target
    const tol = Math.pow(2, IN_TUNE_CENTS / 1200);
    for (const s of STRINGS) {
      const x0 = xOf(s.hz / tol, w), x1 = xOf(s.hz * tol, w);
      if (x1 < 0 || x0 > w || x1 - x0 < 2) continue;
      c.fillStyle = 'rgba(60, 220, 130, 0.13)';
      c.fillRect(x0, padTop, x1 - x0, plotH);
    }

    // spectrum
    c.beginPath(); c.moveTo(0, h - padBottom);
    for (let x = 0; x < w; x++) c.lineTo(x, Math.min(h - padBottom, yOf(columnDb(spec, hzAt(x, w), hzAt(x + 1, w)))));
    c.lineTo(w, h - padBottom); c.closePath();
    const grad = c.createLinearGradient(0, padTop, 0, h - padBottom);
    grad.addColorStop(0, 'rgba(120, 200, 255, 0.95)'); grad.addColorStop(1, 'rgba(40, 90, 160, 0.25)');
    const sharp = isSharp(spec);
    c.globalAlpha = sharp ? 0.3 : 1;
    c.fillStyle = grad; c.fill();
    c.globalAlpha = 1;
    if (sharp) {
      if (sharpA.length !== w) sharpA = new Float32Array(w);
      sharpColumns(spec, w, sharpA);
      c.fillStyle = '#eaf6ff';
      const floorDb = topDb - DB_RANGE, half = 1.5 * dpr;
      for (let x = 0; x < w; x++) {
        if (sharpA[x] <= floorDb) continue;
        const y = yOf(sharpA[x]);
        c.fillRect(x - half, y, 2 * half, h - padBottom - y);
      }
    }

    // target markers: one per string, the nearest one highlighted
    for (const s of STRINGS) {
      const x = xOf(s.hz, w);
      if (x < -20 || x > w + 20) continue;
      const mine = frame.pitches && frame.pitches.find(q => q.string === s && frame.mode === 'strum');
      const active = frame.string === s || !!mine;
      c.strokeStyle = active ? ((mine ? mine.inTune : frame.inTune) ? OK_COLOR : '#ffffff') : STRING_COLOR;
      c.globalAlpha = active ? 1 : 0.7;
      c.lineWidth = (active ? 2 : 1) * dpr;
      c.setLineDash([5 * dpr, 4 * dpr]);
      c.beginPath(); c.moveTo(x, 15 * dpr); c.lineTo(x, h - padBottom); c.stroke();
      c.setLineDash([]);
      c.fillStyle = c.strokeStyle; c.textAlign = 'center';
      c.font = `${active ? 'bold ' : ''}${12 * dpr}px -apple-system, system-ui, sans-serif`;
      c.fillText(s.name, x, 12 * dpr);
      c.font = `${8 * dpr}px -apple-system, system-ui, sans-serif`;
      c.textAlign = 'left';
      c.fillText(s.label, x + 6 * dpr, 13 * dpr); // string number, small: "E6" would read as a note name
      c.globalAlpha = 1;
    }

    // harmonic cursor families: one for a single string, one per string in a strum, one per note in a chord
    const families = frame.pitches && frame.pitches.length
      ? frame.pitches.map((q, i) => ({
        harmonics: q.harmonics, ok: q.inTune, color: FAMILY_COLORS[(q.string ? q.string.index : i) % 6],
        label: frame.mode === 'chord' ? q.noteName || q.note : q.string.name,
      }))
      : [{ harmonics: frame.harmonics, ok: frame.inTune, color: CURSOR_COLOR, label: null }];
    c.font = `${10 * dpr}px -apple-system, system-ui, sans-serif`;
    for (const fam of families) {
      let lastLabelX = -1e9;
      fam.harmonics.forEach((f, i) => {
        const x = xOf(f, w);
        if (x < 0 || x > w) return;
        c.strokeStyle = c.fillStyle = fam.label ? fam.color : (fam.ok ? OK_COLOR : fam.color);
        c.globalAlpha = frame.held ? 0.4 : (i === 0 ? 1 : 0.6);
        c.lineWidth = (i === 0 ? 2 : 1) * dpr;
        if (fam.label && i > 0) c.setLineDash([2 * dpr, 3 * dpr]);
        c.beginPath(); c.moveTo(x, 28 * dpr); c.lineTo(x, h - padBottom); c.stroke();
        c.setLineDash([]);
        c.beginPath(); c.moveTo(x - 4 * dpr, 22 * dpr); c.lineTo(x + 4 * dpr, 22 * dpr); c.lineTo(x, 28 * dpr); c.closePath(); c.fill();
        c.textAlign = 'left';
        const text = fam.label ? (i === 0 ? fam.label : '') : (i + 1) + '×';
        if (text && x - lastLabelX > 26 * dpr) {
          if (fam.label) c.font = `bold ${12 * dpr}px -apple-system, system-ui, sans-serif`;
          c.fillText(text, x + 5 * dpr, (fam.label ? 40 : 27) * dpr);
          c.font = `${10 * dpr}px -apple-system, system-ui, sans-serif`;
          lastLabelX = x;
        }
        c.globalAlpha = 1;
      });
    }
  }

  // ---------- envelope spectrum: the beat between two strings shows as a peak at the beat frequency ----------
  const envCanvas = $('envelope'), ectx = envCanvas.getContext('2d');
  const ENV_MAX_HZ = 8;
  function drawEnvelope(frame) {
    const dpr = fit(envCanvas), w = envCanvas.width, h = envCanvas.height, c = ectx;
    c.clearRect(0, 0, w, h);
    const padB = 13 * dpr, plotH = h - padB - 3 * dpr;
    c.font = `${10 * dpr}px -apple-system, system-ui, sans-serif`;
    c.textAlign = 'center'; c.fillStyle = '#62738a'; c.strokeStyle = '#16202b'; c.lineWidth = dpr;
    for (let f = 0; f <= ENV_MAX_HZ; f++) {
      const x = (f / ENV_MAX_HZ) * w;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h - padB); c.stroke();
      if (f > 0 && f < ENV_MAX_HZ) c.fillText(f + ' Hz', x, h - 2 * dpr);
    }
    const env = frame.envelope, beatHz = frame.beatHz;
    c.textAlign = 'right';
    if (!env) {
      c.fillStyle = '#62738a';
      c.fillText('Verhokäyrän spektri: soita kahta kieltä samaan säveleen', w - 6 * dpr, 12 * dpr);
      return;
    }
    const top = -8, range = 46; // dB of the swing of the log envelope
    c.beginPath(); c.moveTo(0, h - padB);
    for (let x = 0; x < w; x++) {
      const i = ((x / w) * ENV_MAX_HZ) / env.binHz, i0 = Math.floor(i);
      const v = env.db[i0] + ((env.db[i0 + 1] || env.db[i0]) - env.db[i0]) * (i - i0);
      c.lineTo(x, 3 * dpr + Math.min(1, Math.max(0, (top - v) / range)) * plotH);
    }
    c.lineTo(w, h - padB); c.closePath();
    c.fillStyle = beatHz > 0 ? 'rgba(255, 176, 32, 0.8)' : 'rgba(90, 150, 210, 0.6)';
    c.fill();
    c.font = `bold ${12 * dpr}px -apple-system, system-ui, sans-serif`;
    if (beatHz > 0) {
      const x = (beatHz / ENV_MAX_HZ) * w;
      c.strokeStyle = '#ffffff'; c.lineWidth = 2 * dpr;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h - padB); c.stroke();
      c.fillStyle = '#ffb020';
      c.fillText('Huojunta ' + beatHz.toFixed(2) + ' Hz – kielet eri vireessä', w - 6 * dpr, 13 * dpr);
    } else {
      c.fillStyle = OK_COLOR;
      c.fillText('Ei huojuntaa', w - 6 * dpr, 13 * dpr);
    }
  }

  // ---------- strum and chord: one chip per string / note ----------
  let chipKey = '';
  function drawChips(frame) {
    const box = $('chips');
    const items = frame.mode === 'strum'
      ? STRINGS.map(s => ({ s, q: frame.pitches.find(q => q.string === s), name: s.name, sub: s.label }))
      : frame.pitches.map(q => ({ q, name: q.noteName || q.note, sub: q.string ? q.string.label : '' }));
    const key = frame.mode + items.map(it => it.name + it.sub).join();
    if (key !== chipKey) {
      chipKey = key;
      box.innerHTML = items.map(() => '<div class="chip"><b></b><span></span></div>').join('');
    }
    items.forEach((it, i) => {
      const el = box.children[i];
      el.className = 'chip' + (!it.q ? ' off' : it.q.inTune ? ' ok' : '');
      el.firstChild.innerHTML = it.name + '<small>' + it.sub + '</small>';
      const cts = it.q ? it.q.cents : null;
      el.lastChild.textContent = cts == null ? '–' : (Math.abs(cts) < 0.05 ? '0.0' : (cts > 0 ? '+' : '−') + Math.abs(cts).toFixed(1));
    });
  }

  // ---------- waterfall: newest row on top, same frequency axis as the spectrum ----------
  const LUT = new Uint8ClampedArray(256 * 3);
  (function buildLut() {
    const stops = [[0, 5, 8, 12], [0.3, 30, 20, 90], [0.55, 170, 40, 100], [0.8, 250, 150, 40], [1, 255, 255, 210]];
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let k = 1;
      while (k < stops.length - 1 && t > stops[k][0]) k++;
      const a = stops[k - 1], b = stops[k], u = (t - a[0]) / (b[0] - a[0]);
      for (let j = 0; j < 3; j++) LUT[i * 3 + j] = a[j + 1] + (b[j + 1] - a[j + 1]) * u;
    }
  })();
  let row = null;

  function drawWaterfall(frame) {
    const dpr = fit(fallCanvas), w = fallCanvas.width, h = fallCanvas.height, c = wctx;
    const rowH = Math.max(1, Math.round(1.5 * dpr));
    if (viewChanged) { c.fillStyle = '#05080c'; c.fillRect(0, 0, w, h); }
    else c.drawImage(fallCanvas, 0, 0, w, h - rowH, 0, rowH, w, h - rowH);
    if (!row || row.width !== w || row.height !== rowH) row = c.createImageData(w, rowH);
    const d = row.data, spec = frame.spectrum;
    const sharp = isSharp(spec);
    if (sharp) {
      if (sharpB.length !== w) sharpB = new Float32Array(w);
      sharpColumns(spec, w, sharpB);
    }
    const reach = Math.round(dpr); // lines are one column wide: widen them so they stay visible
    for (let x = 0; x < w; x++) {
      let v;
      if (sharp) {
        v = -200;
        for (let k = Math.max(0, x - reach); k <= Math.min(w - 1, x + reach); k++) if (sharpB[k] > v) v = sharpB[k];
      } else v = columnDb(spec, hzAt(x, w), hzAt(x + 1, w));
      const t = (v - (topDb - DB_RANGE)) / DB_RANGE;
      const i = Math.max(0, Math.min(255, Math.round(t * 255))) * 3;
      for (let y = 0; y < rowH; y++) {
        const p = (y * w + x) * 4;
        d[p] = LUT[i]; d[p + 1] = LUT[i + 1]; d[p + 2] = LUT[i + 2]; d[p + 3] = 255;
      }
    }
    c.putImageData(row, 0, 0);
    // the sounding fundamental and the string targets as ticks on the newest row
    for (const s of STRINGS) {
      const x = xOf(s.hz, w);
      if (x >= 0 && x <= w && Math.round(frame.t * 33) % 4 === 0) { c.fillStyle = STRING_COLOR; c.fillRect(x - dpr / 2, 0, dpr, rowH); } // dotted
    }
  }

  // ---------- readout ----------
  const METER_CENTS = 50;
  $('zone').style.left = (50 - (IN_TUNE_CENTS / METER_CENTS) * 50) + '%';
  $('zone').style.width = ((IN_TUNE_CENTS / METER_CENTS) * 100) + '%';
  function setText(id, text) { const el = $(id); if (el.textContent !== text) el.textContent = text; }

  function drawReadout(frame) {
    document.body.classList.toggle('note', !!frame.string);
    document.body.classList.toggle('intune', !!frame.inTune);
    document.body.classList.toggle('held', !!frame.held);
    setText('level', Math.round(frame.level * 100) + ' % taso');
    const poly = frame.mode === 'strum' || frame.mode === 'chord';
    document.body.classList.toggle('poly', poly);
    // jury fields: plain numbers
    if (frame.mode !== 'silent') {
      setText('beat', frame.beatHz != null ? frame.beatHz.toFixed(2) : '');
      setText('pitches', frame.pitches.map(q => q.hz.toFixed(1)).join(' '));
      setText('chord', frame.chord ? frame.chord.name : '');
    }
    if (poly) {
      const n = frame.pitches.length, ok = frame.pitches.filter(q => q.inTune).length;
      const worst = frame.pitches.reduce((a, b) => (Math.abs(b.cents) > Math.abs(a.cents) ? b : a));
      if (frame.mode === 'strum') {
        $('string').textContent = ok + '/' + n;
        setText('cents', 'Rämpytys');
        setText('hint', frame.inTune ? 'KAIKKI VIREESSÄ ✓' : `${worst.string.name}${worst.string.label}: ${worst.cents < 0 ? 'liian matala – kiristä ↑' : 'liian korkea – löysää ↓'}`);
      } else {
        $('string').textContent = frame.chord.name;
        setText('cents', 'Sointu: ' + frame.chord.tones.join(' – '));
        setText('hint', frame.inTune ? 'Sävelet vireessä ✓' : `${worst.noteName}${worst.string ? ' (kieli ' + worst.string.label + ')' : ''}: ${worst.cents < 0 ? 'matala' : 'korkea'} ${Math.abs(worst.cents).toFixed(0)} c`);
      }
      setText('hz', frame.pitches[0].hz.toFixed(2));
      drawChips(frame);
      return;
    }
    if (!frame.string) {
      $('string').textContent = '–';
      setText('cents', ' ');
      setText('hint', 'Soita kieli, rämpytys tai sointu.');
      return;
    }
    const s = frame.string, cts = frame.cents;
    $('string').innerHTML = s.name + '<small>' + s.label + '</small>';
    setText('hz', frame.hz.toFixed(2));
    const shown = Math.abs(cts) < 0.05 ? '0.0' : (cts > 0 ? '+' : '−') + Math.abs(cts).toFixed(1);
    setText('cents', shown + ' senttiä');
    setText('hint', frame.beatHz > 0 ? `Huojuu ${frame.beatHz.toFixed(2)} Hz – kaksi kieltä eri vireessä` : frame.inTune ? 'VIREESSÄ ✓' : cts < 0 ? 'Liian matala – kiristä ↑' : 'Liian korkea – löysää ↓');
    const pos = 50 + (Math.max(-METER_CENTS, Math.min(METER_CENTS, cts)) / METER_CENTS) * 50;
    $('needle').style.left = pos + '%';
  }

  function render(frame) {
    lastFrame = frame;
    followString(frame);
    // vertical scale follows the loudest thing on screen, quickly up and slowly down
    let peak = -200;
    const spec = frame.spectrum, i0 = Math.floor(view.min / spec.binHz), i1 = Math.min(spec.db.length - 1, Math.ceil(view.max / spec.binHz));
    for (let i = i0; i <= i1; i++) if (spec.db[i] > peak) peak = spec.db[i];
    const want = Math.max(peak + 6, -55);
    topDb = want > topDb ? want : topDb + (want - topDb) * 0.03;
    drawReadout(frame);
    drawSpectrum(frame);
    drawWaterfall(frame);
    drawEnvelope(frame);
    viewChanged = false;
  }

  // Before the microphone is on: draw the empty axis with the targets so the page explains itself.
  function idleFrame() {
    return { t: 0, mode: 'silent', pitches: [], chord: null, beatHz: null, envelope: null, string: null, cents: null, inTune: false, held: false, hz: null, level: 0, harmonics: [],
      spectrum: { binHz: 1, db: new Float32Array(6000).fill(-120) } };
  }
  function redrawIdle() { if (!TunerEngine.running) { viewChanged = true; drawSpectrum(lastFrame || idleFrame()); drawEnvelope(lastFrame || idleFrame()); } }
  window.addEventListener('resize', redrawIdle);
  requestAnimationFrame(redrawIdle);
  // gestures before start should still move the axis
  specCanvas.addEventListener('pointermove', () => { if (!TunerEngine.running) drawSpectrum(lastFrame || idleFrame()); });
  for (const id of ['zoom-full', 'zoom-in', 'zoom-out']) $(id).addEventListener('click', redrawIdle);

  $('start').addEventListener('click', async () => {
    const status = $('status');
    try {
      status.textContent = 'Avataan mikrofonia…';
      TunerEngine.onFrame(render);
      await TunerEngine.start();
      document.body.classList.add('running');
      status.textContent = `Mikrofoni päällä (${TunerEngine.sampleRate} Hz). Spektriä voi vetää ja nipistää.`;
    } catch (err) {
      status.textContent = `Mikrofonia ei saatu: ${err.message}`;
    }
  });
  // Development: ?demo=...&autostart starts without a tap (browsers allow that only with autoplay enabled).
  if (/[?&]autostart\b/.test(location.search)) $('start').click();
})();
