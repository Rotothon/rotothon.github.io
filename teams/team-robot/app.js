// Guitar tuner UI: microphone -> ring buffer -> analysis -> live spectrum, cursors, meters.
(function () {
  const $ = id => document.getElementById(id);
  const statusEl = $('status');
  const COLORS = ['#58a6ff', '#f778ba', '#e3b341', '#56d364', '#bc8cff', '#ff7b72'];
  const F_LO = 60;
  let F_HI = 1400, ZR = 50; // spectrum upper limit (tap to toggle) and zoom half-range in cents (tap to cycle)

  let ctx = null, an = null, running = false;
  let lockedMode = null, autoMode = 'single';
  const hist = [];          // recent f0 values for median smoothing
  let shownF = 0, lastGood = 0, lastString = null;
  let beatRes = null, lastBeatT = 0, beatHold = 0;
  let poly = [], strum = null, chord = null, polyHold = 0;
  let lastPolyT = 0, frame = 0, zoomRef = 1e-6, specRef = 2e-4, wfStrumShown = null;
  const stripRef = new Array(6).fill(3e-4);

  // ---------- start ----------
  $('start').addEventListener('click', start);
  async function start() {
    if (running) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();               // created inside the tap (iOS)
      ctx.resume();
      let stream = null, src;
      const wav = new URLSearchParams(location.search).get('wav');
      if (wav && /^[\w+-]+$/.test(wav)) {
        // offline demo/test: analyse a file from test-audio/ instead of the microphone (not played aloud)
        const el = new Audio('test-audio/' + wav + '.wav');
        el.loop = true;
        src = ctx.createMediaElementSource(el);
        el.play();
      } else {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        src = ctx.createMediaStreamSource(stream);
      }
      await ctx.resume();
      an = new DSP.Analyzer(ctx.sampleRate);
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      proc.onaudioprocess = e => an.push(e.inputBuffer.getChannelData(0));
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
      window._keep = { stream, src, proc, mute };
      running = true;
      $('startWrap').classList.add('hidden');
      $('app').classList.remove('hidden');
      statusEl.textContent = `Mikrofoni päällä (${ctx.sampleRate} Hz). Soita kieltä.`;
      setupCanvases();
      requestAnimationFrame(loop);
    } catch (err) {
      statusEl.textContent = `Mikrofonia ei saatu: ${err.message}`;
      $('startWrap').appendChild(statusEl);
    }
  }
  if (/[?&]wav=/.test(location.search) && /[?&]auto/.test(location.search)) setTimeout(start, 100);
  document.addEventListener('visibilitychange', () => { if (ctx && !document.hidden) ctx.resume(); });
  document.addEventListener('touchend', () => { if (ctx && ctx.state !== 'running') ctx.resume(); });

  // mode chips: tap to lock, tap again for automatic
  $('modes').addEventListener('click', e => {
    const m = e.target.dataset && e.target.dataset.m;
    if (!m) return;
    lockedMode = lockedMode === m ? null : m;
  });

  // ---------- settings: reference A and tuning ----------
  function applySettings(a, t) {
    setTuning(a, t);
    $('aRef').value = getARef();
    $('tuningSel').value = getTuning();
    try { localStorage.setItem('tunerSettings', JSON.stringify({ a: getARef(), t: getTuning() })); } catch (e) {}
    hist.length = 0; shownF = 0; lastString = null;
    if (running) setupCanvases(); // rebuild strum cells with the new string names
  }
  try {
    const sv = JSON.parse(localStorage.getItem('tunerSettings') || 'null');
    if (sv) applySettings(+sv.a, sv.t);
  } catch (e) {}
  $('tuningSel').addEventListener('change', e => applySettings(getARef(), e.target.value));
  $('aRef').addEventListener('change', e => {
    const v = Math.round(+e.target.value);
    applySettings(v >= 400 && v <= 480 ? v : getARef(), getTuning());
  });
  $('aDown').addEventListener('click', () => applySettings(getARef() - 1, getTuning()));
  $('aUp').addEventListener('click', () => applySettings(getARef() + 1, getTuning()));

  // ---------- canvases ----------
  const cv = {};
  function sizeCanvas(id) {
    const c = $(id);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = c.clientWidth, ch = c.clientHeight;
    if (cv[id] && (cv[id].cw === cw || !cw)) return;
    c.width = Math.max(1, Math.round(cw * dpr));
    c.height = Math.max(1, Math.round(ch * dpr));
    cv[id] = { c, g: c.getContext('2d'), w: c.width, h: c.height, dpr, cw };
  }
  function setupCanvases() {
    for (const id of ['meter', 'spectrum', 'zoom', 'waterfall', 'beatEnv', 'envTrace']) { if (cv[id]) cv[id].cw = -1; sizeCanvas(id); }
    // strum cells
    const list = $('strumList');
    list.innerHTML = '';
    for (const s of STRINGS) {
      const d = document.createElement('div');
      d.className = 'sc';
      d.innerHTML = `<div class="n">${s.fi}</div><div class="bar"><i></i></div><div class="c">–</div>`;
      list.appendChild(d);
    }
  }
  $('zoom').addEventListener('click', () => { ZR = ZR === 50 ? 20 : ZR === 20 ? 100 : 50; });
  $('spectrum').addEventListener('click', () => { F_HI = F_HI === 1400 ? 420 : 1400; });
  window.addEventListener('resize', () => { if (running) setupCanvases(); });

  const xOfHz = (f, w) => w * Math.log(f / F_LO) / Math.log(F_HI / F_LO);

  // ---------- main loop ----------
  function loop(t) {
    requestAnimationFrame(loop);
    if (!an || an.filled < 16384) return;
    const m = an.mpm();
    const now = performance.now();

    // polyphonic analysis (a few times per second)
    if (now - lastPolyT > 120) {
      lastPolyT = now;
      an.computeSpectrum('long');
      const p = an.polyNotes(6);
      const st = an.strumStrings();
      const loud = m.rms > 0.0015;
      const base = p.length ? p[0].hz : 0;
      const nonHarm = p.filter(n => { const r = n.hz / base; return Math.abs(r - Math.round(r)) > 0.03 * Math.round(r); }).length;
      if (loud && p.length >= 3 && (m.clarity < 0.7 || nonHarm >= 2 || (nonHarm >= 1 && m.clarity < 0.9))) {
        poly = p; strum = st; chord = DSP.Analyzer.chordOf(p); polyHold = now;
        const onString = p.filter(n => STRINGS.some(s => Math.abs(centsOff(n.hz, s.hz)) < 50)).length;
        autoMode = (onString / p.length >= 0.75 && st.strings.filter(r => r.ok).length >= 4) ? 'strum' : 'chord';
      } else if (loud && p.length >= 2 && (lockedMode === 'strum' || lockedMode === 'chord')) {
        poly = p; strum = st; chord = DSP.Analyzer.chordOf(p); polyHold = now;
      } else if (now - polyHold > 1500) {
        if (autoMode === 'strum' || autoMode === 'chord') autoMode = 'single';
      }
    }

    const mag = an.computeSpectrum('short');
    if ((frame & 7) === 0) {
      const db = 20 * Math.log10(m.rms + 1e-9);
      const bars = Math.max(0, Math.min(10, Math.round((db + 70) / 5)));
      statusEl.textContent = `Mikrofoni ${'▮'.repeat(bars)}${'▯'.repeat(10 - bars)} ${db.toFixed(0)} dB · ${ctx.sampleRate} Hz` +
        (lockedMode ? ' · tila lukittu (napauta uudelleen = auto)' : ' · tila: automaattinen');
    }

    // single pitch
    let f0 = 0;
    if (m.hz > 0 && m.clarity > 0.75 && m.rms > 0.0008 && m.hz > 65 && m.hz < 1000) {
      let fc = m.hz;
      // octave guard: a weak fundamental can make the period detector lock onto the 2nd partial
      if (fc / 2 >= 72) {
        const pf = an.peakNear(fc, 30), p1 = an.peakNear(fc / 2, 30), p3 = an.peakNear(fc * 1.5, 30);
        if (pf && p1 && p3 && p1.amp > 0.1 * pf.amp && p3.amp > 0.1 * pf.amp) fc /= 2;
      }
      f0 = an.refine(fc);
      hist.push(f0); if (hist.length > 5) hist.shift();
      const sorted = hist.slice().sort((a, b) => a - b);
      const med = sorted[sorted.length >> 1];
      if (!shownF || Math.abs(centsOff(med, shownF)) > 30) shownF = med;
      else shownF += 0.35 * (med - shownF);
      lastGood = now;
    } else if (now - lastGood > 300) {
      hist.length = 0;
    }
    const fresh = now - lastGood < 1500;

    // beat (every 250 ms)
    if (now - lastBeatT > 250) {
      lastBeatT = now;
      const fb = (autoMode === 'strum' || autoMode === 'chord') ? 0 : f0;
      const r = fb ? an.beat(fb, 4) : null;
      if (r) { beatRes = r; if (r.valid) { beatHold = now; if (autoMode === 'single') autoMode = 'beat'; } }
      if (now - beatHold > 2500 && autoMode === 'beat') autoMode = 'single';
    }

    const mode = lockedMode || autoMode;
    updateModes(mode);
    if ((frame++ & 15) === 0) for (const id in cv) sizeCanvas(id);
    updateTune(fresh ? shownF : 0, fresh, mode);
    updateStrum(mode, now);
    updateChord(mode, now);
    updateBeat(now);
    drawSpectrum(mag, fresh ? shownF : 0, mode, now);
    drawZoom(mag, fresh ? shownF : 0, mode, now);
  }

  const HINTS = {
    single: 'Soita yksi kieli. ▲ = kiristä, ▼ = löysää, vihreä = vireessä (±3 c).',
    beat: 'Kaksi kieltä samalla sävelellä: huojunta (Hz) hidastuu ja katoaa, kun kielet ovat samassa vireessä.',
    strum: 'Rämpytä kaikki kuusi kieltä: jokaisen kielen poikkeama näkyy erikseen, ja spektrissä on kuusi kursoriperhettä.',
    chord: 'Sointu: nimi ja sävelet. Värilliset kursorit = soinnun sävelet, harmaat = muut.',
  };
  let lastHintMode = '';
  function updateModes(mode) {
    if (mode !== lastHintMode) { $('hint').textContent = HINTS[mode]; lastHintMode = mode; }
    for (const b of $('modes').children) {
      b.classList.toggle('auto', b.dataset.m === mode);
      b.classList.toggle('locked', b.dataset.m === lockedMode);
    }
    $('strumPanel').classList.toggle('hidden', mode !== 'strum');
    $('chordPanel').classList.toggle('hidden', !(mode === 'chord' || mode === 'strum'));
    $('tunePanel').classList.toggle('hidden', mode === 'strum');
    // in beat mode, bring the beat panel right under the tuner
    const bp = $('beatPanel'), app = $('app');
    if (mode === 'beat' && bp.previousElementSibling !== $('chordPanel')) app.insertBefore(bp, $('chordPanel').nextSibling);
    else if (mode !== 'beat' && bp !== app.lastElementChild) app.appendChild(bp);
  }

  // ---------- single string ----------
  function updateTune(f, fresh, mode) {
    const panel = $('tunePanel');
    if (!f) {
      $('note').innerHTML = '–<small>kieli</small>';
      $('cents').textContent = '– c';
      $('verdict').textContent = 'Soita yksi kieli';
      $('target').textContent = '–';
      panel.classList.remove('in-tune');
      drawMeter(null);
      return;
    }
    const s = nearestString(f);
    lastString = s;
    const c = centsOff(f, s.hz);
    $('hz').textContent = f.toFixed(2);
    if (mode === 'single' || mode === 'beat') $('pitches').textContent = f.toFixed(1);
    $('note').innerHTML = `${s.fi}<small>${s.num}. kieli</small>`;
    $('cents').textContent = `${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(1)} c`;
    $('target').textContent = `${s.hz.toFixed(2)} Hz (A4 = ${getARef()} Hz)`;
    const ok = Math.abs(c) <= IN_TUNE_CENTS;
    $('verdict').textContent = ok ? '✓ VIREESSÄ' : (c < 0 ? '▲ Liian matala – kiristä' : '▼ Liian korkea – löysää');
    $('verdict').style.color = ok ? '' : (Math.abs(c) < 15 ? 'var(--warn)' : 'var(--bad)');
    $('cents').style.color = ok ? '' : (Math.abs(c) < 15 ? 'var(--warn)' : 'var(--bad)');
    panel.classList.toggle('in-tune', ok);
    drawMeter(c);
  }

  function drawMeter(c) {
    const { g, w, h, dpr } = cv.meter;
    g.clearRect(0, 0, w, h);
    const xc = v => w / 2 + (Math.max(-50, Math.min(50, v)) / 50) * (w / 2 - 10 * dpr);
    g.fillStyle = '#3fb95033';
    g.fillRect(xc(-IN_TUNE_CENTS), 0, xc(IN_TUNE_CENTS) - xc(-IN_TUNE_CENTS), h);
    g.strokeStyle = '#30363d'; g.fillStyle = '#8b949e';
    g.font = `${10 * dpr}px -apple-system, sans-serif`; g.textAlign = 'center';
    for (let v = -50; v <= 50; v += 10) {
      g.beginPath(); g.moveTo(xc(v), h * 0.55); g.lineTo(xc(v), h * (v % 50 === 0 || v === 0 ? 0.15 : 0.35)); g.stroke();
      if (v % 25 === 0 || v === 0) g.fillText((v > 0 ? '+' : '') + v, xc(v), h - 3 * dpr);
    }
    if (c == null) return;
    const ok = Math.abs(c) <= IN_TUNE_CENTS;
    g.fillStyle = ok ? '#3fb950' : (Math.abs(c) < 15 ? '#d29922' : '#f85149');
    const x = xc(c);
    g.beginPath(); g.moveTo(x, h * 0.62); g.lineTo(x - 7 * dpr, h * 0.05); g.lineTo(x + 7 * dpr, h * 0.05); g.closePath(); g.fill();
  }

  // ---------- strum ----------
  function updateStrum(mode, now) {
    if (!strum || now - polyHold > 3000) return;
    const cells = $('strumList').children;
    let n = 0;
    strum.strings.forEach((r, i) => {
      const cell = cells[i];
      const bar = cell.querySelector('i'), lab = cell.querySelector('.c');
      if (r.ok) {
        n++;
        const c = r.cents;
        const ok = Math.abs(c) <= IN_TUNE_CENTS + 2;
        const col = ok ? '#3fb950' : (Math.abs(c) < 15 ? '#d29922' : '#f85149');
        bar.style.top = `${50 - Math.max(-48, Math.min(48, c))}%`;
        bar.style.background = col;
        lab.textContent = `${c >= 0 ? '+' : '−'}${Math.abs(c).toFixed(0)}`;
        lab.style.color = col;
        cell.querySelector('.n').style.color = col;
      } else {
        lab.textContent = '–'; lab.style.color = ''; bar.style.background = 'transparent';
        cell.querySelector('.n').style.color = '#8b949e';
      }
    });
    const allOk = n === 6 && strum.strings.every(r => Math.abs(r.cents) <= IN_TUNE_CENTS + 2);
    $('strumInfo').textContent = allOk ? '✓ Kaikki kielet vireessä' : `${n}/6 kieltä tunnistettu · viiva keskellä = vireessä`;
    $('strumInfo').style.color = allOk ? 'var(--ok)' : '';
    if (mode === 'strum') {
      $('pitches').textContent = strum.strings.filter(r => r.ok).map(r => r.hz.toFixed(1)).join(' ');
    }
  }

  // ---------- chord ----------
  function updateChord(mode, now) {
    if (now - polyHold > 3000) {
      if (polyHold && $('chord').textContent) { $('chord').textContent = ''; $('chordNotes').textContent = ''; }
      return;
    }
    if (chord) $('chord').textContent = chord.name;
    if (mode === 'chord') {
      $('pitches').textContent = poly.map(n => n.hz.toFixed(1)).join(' ');
      $('chordNotes').textContent = chord ? 'Sävelet: ' + chord.pcs.map(pc => DSP.NOTE_NAMES[pc]).join(' – ') : poly.map(n => DSP.noteName(n.hz)).join(' ');
    } else if (mode === 'strum') {
      $('chordNotes').textContent = '';
    }
  }

  // ---------- beat ----------
  function updateBeat(now) {
    const { g, w, h, dpr } = cv.beatEnv;
    g.clearRect(0, 0, w, h);
    const r = beatRes;
    const live = r && r.valid && now - beatHold < 2500;
    if (live) {
      $('beat').textContent = r.hz.toFixed(2);
      $('beatInfo').textContent = r.hz < 0.5 ? 'Melkein samassa vireessä' : 'Huojuu – kierrä tappia, kunnes huojunta hidastuu ja katoaa';
    } else if (r && now - beatHold > 2500 && r.depth < 0.1 && lastGood && now - lastGood < 1000) {
      $('beat').textContent = '0';
      $('beatInfo').textContent = 'Ei huojuntaa';
    }
    if (!r) return;
    {
      const t = cv.envTrace, e = r.env;
      t.g.clearRect(0, 0, t.w, t.h);
      let mx = 1e-12; for (const v of e) mx = Math.max(mx, v);
      t.g.beginPath();
      for (let i = 0; i < e.length; i++) {
        const x = i / (e.length - 1) * t.w, y = t.h - 3 * t.dpr - (t.h - 6 * t.dpr) * e[i] / mx;
        i ? t.g.lineTo(x, y) : t.g.moveTo(x, y);
      }
      t.g.strokeStyle = live ? '#e3b341' : '#8b949e'; t.g.lineWidth = 1.5 * t.dpr; t.g.stroke(); t.g.lineWidth = 1;
    }
    const spec = r.spec;
    let mx = 0; for (const v of spec) mx = Math.max(mx, v);
    const xf = f => (f - 0.3) / (8 - 0.3) * w;
    g.strokeStyle = '#30363d'; g.fillStyle = '#8b949e'; g.font = `${10 * dpr}px sans-serif`; g.textAlign = 'center';
    for (let f = 1; f <= 8; f++) { g.beginPath(); g.moveTo(xf(f), 0); g.lineTo(xf(f), h - 12 * dpr); g.stroke(); g.fillText(f + ' Hz', xf(f) - (f === 8 ? 12 * dpr : 0), h - 2 * dpr); }
    g.beginPath();
    spec.forEach((v, i) => {
      const x = xf(r.fLo + i * r.step), y = (h - 14 * dpr) * (1 - v / (mx || 1)) + 2 * dpr;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.strokeStyle = live ? '#e3b341' : '#8b949e'; g.lineWidth = 2 * dpr; g.stroke(); g.lineWidth = 1;
    if (live) {
      const x = xf(r.hz);
      g.strokeStyle = '#f85149'; g.setLineDash([4 * dpr, 3 * dpr]);
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h - 12 * dpr); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#f85149'; g.textAlign = 'left'; g.fillText(r.hz.toFixed(2) + ' Hz', x + 4 * dpr, 12 * dpr);
    }
  }

  // ---------- spectrum ----------
  function drawSpectrum(mag, f, mode, now) {
    const { g, w, h, dpr } = cv.spectrum;
    g.clearRect(0, 0, w, h);
    const bw = an.binHz();
    const top = 14 * dpr, bot = h - 14 * dpr;
    let gmax = 1e-9;
    for (let i = Math.floor(F_LO / bw); i < F_HI / bw; i++) gmax = Math.max(gmax, mag[i]);
    specRef = Math.max(gmax, specRef * 0.99, 2e-4);
    gmax = specRef;
    const yOf = v => { const db = 20 * Math.log10(v / gmax + 1e-9); return top + (bot - top) * Math.min(1, -db / 70); };
    // grid
    g.font = `${9 * dpr}px sans-serif`; g.textAlign = 'center';
    for (const fr of [100, 200, 300, 500, 700, 1000]) {
      const x = xOfHz(fr, w);
      g.strokeStyle = '#1f2630'; g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke();
      g.fillStyle = '#6e7681'; g.fillText(fr + ' Hz', x, h - 3 * dpr);
    }
    // target marks
    for (const s of STRINGS) {
      const x = xOfHz(s.hz, w);
      const near = lastString === s && f;
      g.strokeStyle = near ? '#3fb950' : '#3fb95066'; g.setLineDash([3 * dpr, 3 * dpr]);
      g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); g.setLineDash([]);
      g.fillStyle = near ? '#3fb950' : '#3fb950aa'; g.font = `bold ${11 * dpr}px sans-serif`;
      g.fillText(s.fi, x, 11 * dpr);
    }
    // spectrum trace (max per pixel column)
    const grad = g.createLinearGradient(0, top, 0, bot);
    grad.addColorStop(0, '#58a6ffcc'); grad.addColorStop(1, '#58a6ff11');
    g.beginPath(); g.moveTo(0, bot);
    const lf = Math.log(F_HI / F_LO);
    for (let x = 0; x < w; x++) {
      const f1 = F_LO * Math.exp(lf * x / w), f2 = F_LO * Math.exp(lf * (x + 1) / w);
      let v = 0;
      for (let i = Math.floor(f1 / bw); i <= Math.ceil(f2 / bw); i++) v = Math.max(v, mag[i]);
      g.lineTo(x, yOf(v));
    }
    g.lineTo(w, bot); g.closePath(); g.fillStyle = grad; g.fill();
    g.strokeStyle = '#79c0ff'; g.lineWidth = 1.2 * dpr; g.stroke(); g.lineWidth = 1;

    // harmonic cursor families
    const fams = [];
    const polyLive = now - polyHold < 3000;
    if (mode === 'strum' && strum && polyLive) strum.strings.forEach((r, i) => { if (r.ok) fams.push({ f: r.hz, col: COLORS[i], label: r.string.fi }); });
    else if (mode === 'chord' && polyLive) poly.forEach((n, i) => {
      const pc = ((Math.round(DSP.midiOf(n.hz)) % 12) + 12) % 12;
      const inChord = chord && chord.pcs.includes(pc);
      fams.push({ f: n.hz, col: inChord ? COLORS[chord.pcs.indexOf(pc)] : '#8b949e', label: DSP.noteName(n.hz) });
    });
    else if (f) fams.push({ f, col: '#ff7b72', label: '' });
    fams.forEach((fam, fi) => {
      for (let k = 1; k <= 10; k++) {
        const fk = fam.f * k;
        if (fk > F_HI) break;
        const x = xOfHz(fk, w);
        g.strokeStyle = fam.col; g.globalAlpha = k === 1 ? 1 : 0.55; g.lineWidth = (k === 1 ? 2 : 1) * dpr;
        g.beginPath(); g.moveTo(x, top + (fi % 3) * 4 * dpr); g.lineTo(x, bot); g.stroke();
        g.fillStyle = fam.col; g.font = `${9 * dpr}px sans-serif`;
        const lab = k === 1 ? (fam.label || '1×') : (fams.length <= 2 || k <= 3 ? k + '×' : '');
        if (lab) g.fillText(lab, x, top + 10 * dpr + (fi % 3) * 10 * dpr);
      }
      g.globalAlpha = 1; g.lineWidth = 1;
    });
    $('specInfo').textContent = fams.length > 1 ? `${fams.length} kursoriperhettä` : (f ? `f₀ ${f.toFixed(2)} Hz` : '');
  }

  // ---------- zoom band + waterfall ----------
  function drawZoom(mag, f, mode, now) {
    const z = cv.zoom, fl = cv.waterfall;
    const { g, w, h, dpr } = z;
    g.clearRect(0, 0, w, h);
    const s = f ? nearestString(f) : lastString;
    const xc = c => w / 2 + c / ZR * (w / 2);
    // grid
    g.font = `${9 * dpr}px sans-serif`; g.textAlign = 'center';
    const stepC = ZR >= 100 ? 25 : ZR >= 50 ? 10 : 5;
    for (let c = -ZR; c <= ZR; c += stepC) {
      g.strokeStyle = c === 0 ? '#3fb950' : '#1f2630'; g.lineWidth = (c === 0 ? 2 : 1) * dpr;
      g.beginPath(); g.moveTo(xc(c), 0); g.lineTo(xc(c), h - 12 * dpr); g.stroke();
      g.fillStyle = '#6e7681'; if (c % (stepC * 2) === 0 || c === 0) g.fillText((c > 0 ? '+' : '') + c + ' c', Math.min(w - 14 * dpr, Math.max(14 * dpr, xc(c))), h - 2 * dpr);
    }
    g.lineWidth = 1;
    g.fillStyle = '#3fb95022'; g.fillRect(xc(-IN_TUNE_CENTS), 0, xc(IN_TUNE_CENTS) - xc(-IN_TUNE_CENTS), h - 12 * dpr);
    const row = new Float32Array(w);
    if (s) {
      // choose the strongest of the first 3 partials so a weak fundamental still shows
      const bw = an.binHz();
      let bestK = 1, bestA = 0;
      for (let k = 1; k <= 3; k++) {
        const p = an.peakNear(s.hz * k, Math.max(60, ZR));
        if (p && p.amp > bestA) { bestA = p.amp; bestK = k; }
      }
      let mx = 1e-9;
      for (let x = 0; x < w; x++) {
        const c = (x - w / 2) / (w / 2) * ZR;
        const fb = s.hz * bestK * Math.pow(2, c / 1200) / bw;
        const i = Math.floor(fb), fr = fb - i;
        row[x] = mag[i] * (1 - fr) + mag[i + 1] * fr;
        mx = Math.max(mx, row[x]);
      }
      zoomRef = Math.max(mx, bestA, zoomRef * 0.985, 3e-4);
      const ref = zoomRef;
      g.beginPath(); g.moveTo(0, h - 12 * dpr);
      for (let x = 0; x < w; x++) g.lineTo(x, (h - 14 * dpr) * (1 - row[x] / ref) + 2 * dpr);
      g.lineTo(w, h - 12 * dpr); g.closePath(); g.fillStyle = '#58a6ff55'; g.fill();
      g.strokeStyle = '#79c0ff'; g.lineWidth = 1.5 * dpr; g.stroke(); g.lineWidth = 1;
      for (let x = 0; x < w; x++) row[x] /= ref;
      if (f) {
        const c = centsOff(f, s.hz);
        const x = xc(Math.max(-ZR, Math.min(ZR, c)));
        g.strokeStyle = '#ff7b72'; g.lineWidth = 2 * dpr; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h - 12 * dpr); g.stroke(); g.lineWidth = 1;
      }
      $('zoomInfo').textContent = `${s.fi} (${s.num}. kieli) · ±${ZR} c · ${bestK}. osasävel`;
    }
    // waterfall: scroll down by one row. Strum: six strips (+-50 c around each string), else the zoom band.
    const fg = fl.g, W = fl.w;
    fg.drawImage(fl.c, 0, 0, W, fl.h - 2, 0, 2, W, fl.h - 2);
    const strumWf = mode === 'strum' && now - polyHold < 3000;
    const wrow = new Float32Array(W);
    const marks = [];
    if (strumWf) {
      const bw = an.binHz(), seg = W / 6;
      STRINGS.forEach((st, si) => {
        let mx = 0;
        const x0 = Math.round(si * seg), x1 = Math.round((si + 1) * seg);
        for (let x = x0; x < x1; x++) {
          const c = ((x - x0) / (x1 - x0) - 0.5) * 100;
          const fb = st.hz * Math.pow(2, c / 1200) / bw;
          const i = Math.floor(fb), fr = fb - i;
          wrow[x] = mag[i] * (1 - fr) + mag[i + 1] * fr;
          mx = Math.max(mx, wrow[x]);
        }
        stripRef[si] = Math.max(mx, stripRef[si] * 0.985, 3e-4);
        for (let x = x0; x < x1; x++) wrow[x] /= stripRef[si];
        marks.push((x0 + x1) >> 1, x0);
      });
    } else {
      for (let x = 0; x < W; x++) wrow[x] = (f || s) ? (row[Math.floor(x * w / W)] || 0) : 0;
      marks.push(W >> 1);
    }
    const wfKey = strumWf ? 'S' + STRINGS.map(st => st.fi).join('') : 'Z' + ZR;
    if (wfKey !== wfStrumShown) {
      wfStrumShown = wfKey;
      $('wfLabels').innerHTML = strumWf
        ? STRINGS.map(st => `<span>${st.fi} ±50 c</span>`).join('')
        : `<span style="text-align:left">−${ZR} c (matala)</span><span>tavoite</span><span style="text-align:right">+${ZR} c (korkea)</span>`;
    }
    const img = fg.createImageData(W, 2);
    for (let x = 0; x < W; x++) {
      const v = Math.pow(Math.min(1, wrow[x]), 0.6);
      const r = Math.round(255 * Math.min(1, v * 1.6)), gg = Math.round(255 * Math.max(0, v * 1.4 - 0.4)), b = Math.round(90 + 120 * v * (1 - v));
      for (let y = 0; y < 2; y++) { const o = (y * W + x) * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255; }
    }
    fg.putImageData(img, 0, 0);
    marks.forEach((x, i) => {
      const isEdge = strumWf && i % 2 === 1;
      fg.fillStyle = isEdge ? '#30363d' : '#3fb950cc';
      fg.fillRect(x - 1, 0, isEdge ? 1 : 2, 2);
    });
  }
})();
