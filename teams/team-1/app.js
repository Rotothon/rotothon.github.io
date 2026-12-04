// Guitar tuner UI: microphone capture, analysis loop and all drawing.
'use strict';

const $ = id => document.getElementById(id);
const COLORS = ['#ff3d7f', '#ff9f1c', '#ffe14d', '#3dffa2', '#3dd6ff', '#b56bff'];
const els = { hz: $('hz'), cents: $('cents'), letter: $('letter'), hint: $('hint'), chord: $('chord'), chordTones: $('chordTones'),
  beat: $('beat'), beatTxt: $('beatTxt'), pitches: $('pitches'), status: $('status'), overlay: $('overlay') };

// --- six string pills
const pills = STRINGS.map((s, i) => {
  const d = document.createElement('div');
  d.className = 'pill'; d.style.setProperty('--c', COLORS[i]);
  d.innerHTML = '<b>' + s.label + '</b><i></i><u></u>';
  $('strings').appendChild(d);
  return { el: d, lab: d.children[0], num: d.children[1], arrow: d.children[2], cents: 0, seen: -1e9 };
});

// --- audio state
let ctx = null, analyzer = null, ring = null, ringPos = 0, scratch = null;
let envHop = 480, envAcc = 0, envCnt = 0, envRate = 100;
const ENV_N = 600, env = new Float32Array(ENV_N);
let clinker = null, clinkUntil = 0, clinkHz = 0, clinkShown = false;
let started = false, tap = null, tapBuf = null, t0 = 0;

function onAudio(input) {
  const n = input.length, R = ring.length;
  for (let i = 0; i < n; i++) {
    const v = input[i];
    ring[ringPos] = v; ringPos = (ringPos + 1) % R;
    envAcc += v * v;
    if (++envCnt >= envHop) { env.copyWithin(0, 1); env[ENV_N - 1] = envAcc / envCnt; envAcc = 0; envCnt = 0; }
  }
}

async function start() {
  if (started) return;
  try {
    els.status.textContent = 'Avataan mikrofonia…';
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    ctx.resume(); // must happen inside the tap itself on iOS, before any await
    const test = new URLSearchParams(location.search).get('test');
    let source;
    if (test === 'clink') { // synthetic toast: three decaying glass partials every 2.5 s
      source = ctx.createGain(); source.gain.value = 1;
      const parts = [[2140, 0.3], [4730, 0.15], [7350, 0.08]].map(([f, a]) => {
        const o = ctx.createOscillator(), gn = ctx.createGain(); o.frequency.value = f; gn.gain.value = 0; o.connect(gn); gn.connect(source); o.start(); return [gn, a];
      });
      const ping = () => parts.forEach(([gn, a]) => { const t = ctx.currentTime + 0.05; gn.gain.setValueAtTime(a, t); gn.gain.setTargetAtTime(0, t, 0.15); });
      setInterval(ping, 2500); setTimeout(ping, 1500);
    } else if (test === 'sweep') { // peg turn: low string glides up to its target
      source = ctx.createGain(); source.gain.value = 0.2;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = STRINGS[0].hz * 0.972;
      o.frequency.linearRampToValueAtTime(STRINGS[0].hz, ctx.currentTime + 6); o.connect(source); o.start();
    } else if (test && test.indexOf('osc') === 0) {
      source = ctx.createGain(); source.gain.value = 0.2;
      for (const f of test.slice(3).split(',')) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = +f || 110; o.connect(source); o.start(); }
    } else if (test) {
      const a = new Audio('test-audio/' + test.replace(/[^\w+\-]/g, '') + '.wav');
      a.loop = true; await a.play();
      source = ctx.createMediaElementSource(a);
    } else {
      // Raw microphone: the phone's voice processing would distort pitch and kill sustained notes.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      source = ctx.createMediaStreamSource(stream);
    }
    if (ctx.state !== 'running') ctx.resume();
    analyzer = createAnalyzer(ctx.sampleRate); clinker = createClinkDetector(ctx.sampleRate);
    ring = new Float32Array(1 << 17); scratch = new Float32Array(analyzer.need);
    envHop = Math.round(ctx.sampleRate / 100); envRate = ctx.sampleRate / envHop;
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    proc.onaudioprocess = e => onAudio(e.inputBuffer.getChannelData(0));
    const mute = ctx.createGain(); mute.gain.value = 0;
    source.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    // The analyser keeps a gap-free waveform on the audio thread even when the page janks.
    tap = ctx.createAnalyser(); tap.fftSize = 32768; tap.smoothingTimeConstant = 0;
    source.connect(tap); tapBuf = new Float32Array(tap.fftSize);
    window._keep = [source, proc, mute, tap];
    started = true;
    els.overlay.style.display = 'none';
    resize();
    requestAnimationFrame(tick);
  } catch (err) {
    els.status.textContent = 'Mikrofonia ei saatu: ' + err.message + '. Salli mikrofoni ja napauta uudelleen.';
  }
}
$('start').addEventListener('click', start);
document.addEventListener('visibilitychange', () => { if (ctx && !document.hidden) ctx.resume(); });

// --- canvases
const cv = { fx: $('fx'), gauge: $('gauge'), spec: $('spectrum'), wf: $('waterfall'), env: $('envspec') };
const g = {};
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  for (const k in cv) {
    const c = cv[k], r = c.getBoundingClientRect(), sc = k === 'wf' ? 1 : dpr;
    c.width = Math.max(50, Math.round(r.width * sc)); c.height = Math.max(20, Math.round(r.height * sc));
    g[k] = c.getContext('2d'); c._s = sc;
  }
}
window.addEventListener('resize', resize);

// --- display state
let zoom = false, wfMode = 'lanes', monoNow = false;
const rowCents = new Float32Array(6);
cv.wf.addEventListener('click', () => {
  wfMode = wfMode === 'lanes' ? 'full' : 'lanes';
  $('wfLbl').textContent = wfMode === 'lanes' ? 'Vesiputous · 6 kieltä, ±60 senttiä · aika ↓' : 'Vesiputous · koko spektri · aika ↓';
  if (g.wf) g.wf.clearRect(0, 0, cv.wf.width, cv.wf.height);
});

// --- settings: reference A and tuning
let a4 = 440, dropD = false;
try {
  a4 = +localStorage.getItem('viritin.a4') || 440; dropD = localStorage.getItem('viritin.drop') === '1';
} catch (e) { /* storage may be blocked inside the frame */ }
{
  const q = new URLSearchParams(location.search);
  if (q.get('a4')) a4 = +q.get('a4') || 440;
  if (q.get('drop')) dropD = q.get('drop') === '1';
}
function setTuning(na, nd) {
  a4 = Math.max(415, Math.min(466, Math.round(na))); dropD = !!nd;
  applyTuning(a4, dropD); setRefA(a4);
  pills.forEach((P, i) => { P.lab.textContent = STRINGS[i].label; P.seen = -1e9; });
  $('aVal').textContent = 'A = ' + a4 + ' Hz';
  $('a440').classList.toggle('sel', a4 === 440); $('a442').classList.toggle('sel', a4 === 442);
  $('tStd').classList.toggle('sel', !dropD); $('tDrop').classList.toggle('sel', dropD);
  $('tuneInfo').textContent = STRINGS.map(st => st.label + ' ' + st.hz.toFixed(1)).join(' · ');
  try { localStorage.setItem('viritin.a4', a4); localStorage.setItem('viritin.drop', dropD ? '1' : '0'); } catch (e) { /* ignore */ }
  if (typeof hist !== 'undefined') { hist.length = 0; dispF = 0; curString = null; }
}
$('aDown').addEventListener('click', () => setTuning(a4 - 1, dropD));
$('aUp').addEventListener('click', () => setTuning(a4 + 1, dropD));
$('a440').addEventListener('click', () => setTuning(440, dropD));
$('a442').addEventListener('click', () => setTuning(442, dropD));
$('tStd').addEventListener('click', () => setTuning(a4, false));
$('tDrop').addEventListener('click', () => setTuning(a4, true));
$('zoomBtn').addEventListener('click', () => { zoom = !zoom; $('zoomBtn').textContent = zoom ? 'KOKO KAISTA' : 'ZOOM'; });
cv.spec.addEventListener('click', () => $('zoomBtn').click());
const hist = [];
let dispF = 0, dispCents = 0, needle = 0, curString = null, lastActive = 0, lastMono = 0, lastPoly = 0;
let inTuneSince = 0, wasInTune = false, burst = 0, refMag = 1e-4;
let lastRes = null, beatRes = null, lastBeatT = 0, chordVotes = [], chordShown = null, chordT = 0, frame = 0;
let seed = 12345;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const sparks = [];
setTuning(a4, dropD);

function tick(now) {
  requestAnimationFrame(tick);
  if (++t0 < 45) return; // let the buffer fill first
  frame++;
  // newest samples from the ring
  const need = analyzer.need, R = ring.length;
  if (tap && tap.getFloatTimeDomainData && need - tapBuf.length < 200) {
    tap.getFloatTimeDomainData(tapBuf);
    const m = Math.min(need, tapBuf.length), o = need - m, q = tapBuf.length - m;
    for (let i = 0; i < o; i++) scratch[i] = 0;
    for (let i = 0; i < m; i++) scratch[o + i] = tapBuf[q + i];
  } else {
    let p = (ringPos - need + R) % R;
    for (let i = 0; i < need; i++) { scratch[i] = ring[p]; if (++p === R) p = 0; }
  }
  const res = analyzer.analyze(scratch);
  // glass clink (toast) on the full-rate signal
  if (clinker && tap && tap.getFloatTimeDomainData) {
    if (need - tapBuf.length >= 200) tap.getFloatTimeDomainData(tapBuf);
    const ck = clinker.feed(tapBuf, ctx.currentTime * 1000);
    if (ck) {
      clinkHz = ck; clinkUntil = now + 2600;
      $('clink').textContent = ck.toFixed(0);
      const W = window.innerWidth, H = window.innerHeight;
      boom(W / 2, H * 0.3, 160, 45);
      for (let i = 0; i < 5; i++) setTimeout(() => boom(W * (0.15 + 0.7 * rnd()), H * (0.1 + 0.5 * rnd()), 70, 40 + 20 * rnd()), 140 * (i + 1));
      document.body.classList.add('boom'); setTimeout(() => document.body.classList.remove('boom'), 650);
    }
  }
  if (now < clinkUntil) res.active = false; // the ringing glass is not a string
  lastRes = res;
  refMag = Math.max(res.maxMag, refMag * 0.985, 1e-4);

  if (res.active) {
    lastActive = now;
    if (res.mono) {
      lastMono = now;
      hist.push(res.f0); if (hist.length > 5) hist.shift();
      const med = hist.slice().sort((a, b) => a - b)[hist.length >> 1];
      if (!dispF || Math.abs(1200 * Math.log2(med / dispF)) > 30) dispF = med; else dispF += 0.35 * (med - dispF);
      curString = nearestString(dispF);
      dispCents = centsOff(dispF, curString.hz);
      els.hz.textContent = dispF.toFixed(2);
    } else {
      lastPoly = now; hist.length = 0;
      if (res.pitches.length) els.hz.textContent = res.pitches[0].f.toFixed(2);
    }
    els.pitches.textContent = res.pitches.map(q => q.f.toFixed(1)).join(' ');
  }
  const mono = now - lastMono < 400 && lastMono >= lastPoly;
  const poly = !mono && now - lastPoly < 2500;
  const live = now - lastActive < 400;

  // per-string readings
  const nStr = [];
  rowCents.fill(NaN); monoNow = mono;
  if (res.active) {
    STRINGS.forEach((s, i) => {
      let bp = null;
      for (const q of res.pitches) { const c = centsOff(q.f, s.hz); if (Math.abs(c) < 60 && (!bp || q.mag > bp.mag)) bp = q; }
      if (!bp && !res.mono && res.pitches.length >= 3) {
        for (const q of res.peaks) { const c = centsOff(q.f, s.hz); if (Math.abs(c) < 50 && (!bp || q.mag > bp.mag)) bp = q; }
      }
      if (bp) {
        const c = centsOff(bp.f, s.hz), P = pills[i];
        P.cents = now - P.seen > 600 ? c : P.cents + 0.3 * (c - P.cents);
        P.seen = now; nStr.push(i); rowCents[i] = c;
      }
    });
  }
  pills.forEach((P, i) => {
    const on = now - P.seen < 1500;
    P.el.classList.toggle('on', on);
    const ok = on && Math.abs(P.cents) <= IN_TUNE_CENTS;
    P.el.classList.toggle('ok', ok);
    if (ok && !P.wasOk && !mono) { const r = P.el.getBoundingClientRect(); boom(r.left + r.width / 2, r.top + r.height / 2, 36, PILL_HUES[i]); }
    P.wasOk = ok;
    if (frame % 4 === 0) {
      const rc = Math.round(P.cents); P.num.textContent = on ? (rc > 0 ? '+' : rc < 0 ? '−' : '') + Math.abs(rc) : '';
      P.arrow.textContent = !on ? '' : ok ? '✓' : P.cents < 0 ? '▲' : '▼';
    }
  });

  // chord (majority vote over recent frames)
  if (res.active && !res.mono) {
    const ch = detectChord(res.pitches);
    chordVotes.push(ch ? ch.name : ''); if (chordVotes.length > 20) chordVotes.shift();
    const cnt = {}; let bn = '', bc = 0;
    for (const v of chordVotes) { cnt[v] = (cnt[v] || 0) + 1; if (cnt[v] > bc) { bc = cnt[v]; bn = v; } }
    if (bn && bc >= 12 && ch && ch.name === bn) { chordShown = ch; chordT = now; }
  } else if (res.active) { chordVotes.length = 0; if (now - lastPoly > 500) chordShown = null; }
  if (chordShown && now - chordT > 3000) chordShown = null;
  if (frame % 6 === 0) {
    els.chord.textContent = chordShown ? chordShown.name : '';
    els.chordTones.textContent = chordShown ? chordShown.tones.map(t => NOTE_NAMES[t]).join(' · ') : '';
  }

  // beat from envelope spectrum (4 times per second)
  if (now - lastBeatT > 250) {
    lastBeatT = now;
    beatRes = beatFromEnvelope(env, envRate);
    const bz = live ? beatRes.hz : 0;
    els.beat.textContent = bz ? bz.toFixed(2) : '0';
    els.beatTxt.textContent = bz ? '〰 huojuu' : live ? 'ei huojuntaa' : '';
    drawEnv(bz); curBeat = bz;
  }

  // big gauge state
  let target = 0, hue = 200, hint = 'NÄPPÄÄ KIELTÄ';
  const tuned = mono && Math.abs(dispCents) <= IN_TUNE_CENTS;
  if (mono && curString) {
    target = Math.max(-50, Math.min(50, dispCents));
    hue = 140 - Math.min(1, Math.abs(dispCents) / 40) * 140;
    hint = tuned ? '💥 VIREESSÄ 💥' : dispCents < 0 ? 'KIRISTÄ ▲' : 'LÖYSÄÄ ▼';
    els.letter.innerHTML = curString.label + '<small>' + (STRINGS.length - STRINGS.indexOf(curString)) + '</small>';
    if (frame % 3 === 0) { const rc = Math.round(dispCents); els.cents.textContent = (rc > 0 ? '+' : rc < 0 ? '−' : '') + Math.abs(rc); }
  } else if (poly) {
    hue = 280;
    hint = chordShown ? 'SOINTU ' + chordShown.name : 'RÄMPYTYS';
    els.letter.textContent = chordShown ? chordShown.name : '♪';
    els.cents.textContent = '–';
  } else if (curString && now - lastMono < 6000) {
    target = Math.max(-50, Math.min(50, dispCents)); hue = 200; hint = 'NÄPPÄÄ UUDELLEEN';
  }
  needle += 0.3 * (target - needle);
  if (tuned) { if (!inTuneSince) inTuneSince = now; } else inTuneSince = 0;
  const celebrate = tuned && now - inTuneSince > 350;
  if (celebrate && now - burst > 1500) { burst = now; explode(); for (let i = 0; i < 60; i++) sparks.push({ a: rnd() * 6.283, v: 2 + rnd() * 7, r: 0, l: 1 }); }
  wasInTune = celebrate;
  document.body.classList.toggle('intune', celebrate);
  if (now < clinkUntil) { hint = '🥂 KIPPIS! ' + clinkHz.toFixed(0) + ' Hz'; hue = 45; els.letter.textContent = '🥂'; clinkShown = true; }
  else if (clinkShown) { clinkShown = false; els.letter.textContent = '♪'; }
  document.documentElement.style.setProperty('--hue', hue.toFixed(0));
  if (els.hint.textContent !== hint) els.hint.textContent = hint;

  drawGauge(mono || (!poly && curString && now - lastMono < 6000), mono, hue, now);
  drawSpectrum(res, mono, poly);
  drawWaterfall(res);
  // more mayhem: pluck sparks, chord bursts, whole-guitar finale, beat pulse
  if (res.active && res.rms > 2.5 * rmsSlow && now - lastPluck > 250) {
    lastPluck = now; const r = cv.spec.getBoundingClientRect();
    boom(r.left + r.width * (0.15 + 0.7 * rnd()), r.top + r.height * 0.4, 28, 360 * rnd());
  }
  rmsSlow += 0.15 * (res.rms - rmsSlow);
  const chName = chordShown ? chordShown.name : '';
  if (chName && chName !== lastChordName) { const r = els.chord.getBoundingClientRect(); boom(r.left + 20, r.top + 18, 80, 280); }
  lastChordName = chName;
  let okN = 0;
  for (const P of pills) if (now - P.seen < 1500 && Math.abs(P.cents) <= IN_TUNE_CENTS) okN++;
  if (okN === 6 && now - lastMega > 3000) {
    lastMega = now; megaUntil = now + 2500; explode();
    const W = window.innerWidth, H = window.innerHeight;
    for (let i = 0; i < 6; i++) setTimeout(() => boom(W * (0.1 + 0.16 * i), H * (0.25 + 0.4 * rnd()), 90, PILL_HUES[i]), 120 * i);
  }
  if (now < megaUntil) els.hint.textContent = '🎸💥 KOKO KITARA VIREESSÄ 💥🎸';
  els.beat.parentNode.style.transform = curBeat ? 'scale(' + (1 + 0.12 * Math.sin(6.283 * curBeat * now / 1000)).toFixed(3) + ')' : '';
  drawFx();
}

function drawGauge(show, livePitch, hue, now) {
  const c = g.gauge, w = cv.gauge.width, h = cv.gauge.height, s = cv.gauge._s;
  c.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.97, R = Math.min(w * 0.47, h * 0.9), K = 1.5 * Math.PI / 180;
  const pt = (cc, r) => [cx + r * Math.sin(cc * K), cy - r * Math.cos(cc * K)];
  // scale arc
  c.lineCap = 'round';
  for (let cc = -50; cc <= 50; cc += 2) {
    const big = cc % 10 === 0, a = pt(cc, R), b = pt(cc, R - (big ? 0.11 : 0.05) * R);
    const hh = 140 - Math.min(1, Math.abs(cc) / 40) * 140;
    c.strokeStyle = 'hsl(' + hh + ' 100% ' + (big ? 62 : 45) + '%)';
    c.lineWidth = (big ? 3 : 1.5) * s;
    c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
  }
  // in-tune zone
  c.strokeStyle = '#3dffa2'; c.lineWidth = 9 * s; c.shadowColor = '#3dffa2'; c.shadowBlur = 18 * s;
  c.beginPath(); c.arc(cx, cy, R + 8 * s, -Math.PI / 2 - IN_TUNE_CENTS * K, -Math.PI / 2 + IN_TUNE_CENTS * K); c.stroke();
  c.shadowBlur = 0;
  c.fillStyle = '#ffffffaa'; c.font = 'bold ' + 12 * s + 'px system-ui'; c.textAlign = 'center';
  for (const cc of [-50, -25, 25, 50]) { const q = pt(cc, R - 0.2 * R); c.fillText((cc > 0 ? '+' : '−') + Math.abs(cc), q[0], q[1]); }
  c.font = 'bold ' + 13 * s + 'px system-ui';
  c.fillText('MATALA', pt(-38, R * 0.62)[0], pt(-38, R * 0.62)[1]); c.fillText('KORKEA', pt(38, R * 0.62)[0], pt(38, R * 0.62)[1]);
  // needle
  if (show) {
    const col = 'hsl(' + hue + ' 100% 60%)', tip = pt(needle, R * 0.98);
    c.globalAlpha = livePitch ? 1 : 0.35;
    c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 28 * s; c.lineWidth = 9 * s;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(tip[0], tip[1]); c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 3 * s; c.shadowBlur = 0;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(tip[0], tip[1]); c.stroke();
    c.fillStyle = col; c.beginPath(); c.arc(tip[0], tip[1], 8 * s, 0, 6.3); c.fill();
    c.globalAlpha = 1;
  }
  // celebration sparks
  for (let i = sparks.length - 1; i >= 0; i--) {
    const sp = sparks[i]; sp.r += sp.v * s; sp.l -= 0.02;
    if (sp.l <= 0) { sparks.splice(i, 1); continue; }
    c.fillStyle = 'hsla(' + (100 + i * 7) % 360 + ' 100% 65% / ' + sp.l + ')';
    c.beginPath(); c.arc(cx + sp.r * Math.cos(sp.a), cy - R * 0.5 + sp.r * Math.sin(sp.a), 3.5 * s, 0, 6.3); c.fill();
  }
}

function specRange() {
  if (zoom && curString) return [curString.hz * Math.pow(2, -150 / 1200), curString.hz * Math.pow(2, 150 / 1200)];
  return [65, 1400];
}

function drawSpectrum(res, mono, poly) {
  const c = g.spec, w = cv.spec.width, h = cv.spec.height, s = cv.spec._s;
  const [f0, f1] = specRange(), lr = Math.log(f1 / f0);
  const X = f => Math.log(f / f0) / lr * w;
  c.clearRect(0, 0, w, h);
  const top = 16 * s, bot = h - 2;
  // spectrum curve
  const grad = c.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#ff3d7f'); grad.addColorStop(0.35, '#ffe14d'); grad.addColorStop(0.65, '#3dffa2'); grad.addColorStop(1, '#3dd6ff');
  c.beginPath(); c.moveTo(0, bot);
  const stepPx = Math.max(1, Math.floor(s));
  for (let x = 0; x <= w; x += stepPx) {
    const fa = f0 * Math.exp(lr * x / w), fb = f0 * Math.exp(lr * (x + stepPx) / w);
    const ka = Math.floor(fa / res.binHz), kb = Math.max(ka, Math.floor(fb / res.binHz));
    let m = 0;
    for (let k = ka; k <= kb; k++) if (res.mag[k] > m) m = res.mag[k];
    const db = 20 * Math.log10(m / refMag + 1e-9);
    c.lineTo(x, bot - Math.max(0, (db + 55) / 55) * (bot - top));
  }
  c.lineTo(w, bot); c.closePath();
  c.fillStyle = grad; c.globalAlpha = 0.85; c.fill(); c.globalAlpha = 1;
  // string targets
  c.font = 'bold ' + 12 * s + 'px system-ui'; c.textAlign = 'center';
  STRINGS.forEach((st, i) => {
    const x = X(st.hz); if (x < 0 || x > w) return;
    c.strokeStyle = COLORS[i]; c.setLineDash([4 * s, 4 * s]); c.lineWidth = 1.5 * s;
    c.beginPath(); c.moveTo(x, top); c.lineTo(x, bot); c.stroke(); c.setLineDash([]);
    c.fillStyle = COLORS[i]; c.fillText('◆' + st.label, x, 12 * s);
  });
  // harmonic cursor families
  const fams = [];
  if (mono && dispF) fams.push({ f: dispF, col: '#ffffff', n: 10 });
  else if (poly && res.active) res.pitches.slice(0, 6).forEach((q, i) => {
    const st = nearestString(q.f), near = Math.abs(centsOff(q.f, st.hz)) < 60;
    fams.push({ f: q.f, col: near ? COLORS[STRINGS.indexOf(st)] : '#ffffff', n: 4 });
  });
  c.font = 10 * s + 'px system-ui';
  for (const fm of fams) {
    for (let hh = 1; hh <= fm.n; hh++) {
      const x = X(fm.f * hh); if (x < 0 || x > w) continue;
      c.strokeStyle = fm.col; c.globalAlpha = hh === 1 ? 1 : 0.55; c.lineWidth = (hh === 1 ? 2.5 : 1.2) * s;
      c.beginPath(); c.moveTo(x, top + 12 * s); c.lineTo(x, bot); c.stroke();
      c.fillStyle = fm.col; c.fillText(hh + '×', x, top + 10 * s);
    }
  }
  c.globalAlpha = 1;
  // chord tones
  if (poly && chordShown && res.active) {
    c.font = 'bold ' + 12 * s + 'px system-ui';
    for (const q of res.pitches) {
      const pc = pitchClass(q.f); if (chordShown.tones.indexOf(pc) < 0) continue;
      const x = X(q.f); if (x < 0 || x > w) continue;
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x, bot - 12 * s, 9 * s, 0, 6.3); c.fill();
      c.fillStyle = '#000'; c.fillText(NOTE_NAMES[pc], x, bot - 8 * s);
    }
  }
}

const RGB = COLORS.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
const WF_C = 60, WF_HD = 20;
let wfTmp = new Float32Array(16);

// Waterfall: newest row on top, time runs down. 'lanes' = one zoomed lane per string (target in the middle),
// 'full' = whole spectrum with the string targets as coloured lines.
function drawWaterfall(res) {
  if (frame % 3) return;
  const c = g.wf, w = cv.wf.width, h = cv.wf.height;
  c.drawImage(cv.wf, 0, WF_HD, w, h - WF_HD - 1, 0, WF_HD + 1, w, h - WF_HD - 1);
  const img = c.createImageData(w, 1), d = img.data;
  for (let x = 0; x < w; x++) d[4 * x + 3] = 255;
  c.fillStyle = '#05060d'; c.fillRect(0, 0, w, WF_HD);
  c.font = 'bold 12px system-ui'; c.textAlign = 'center';
  if (wfMode === 'lanes') {
    if (wfTmp.length < w) wfTmp = new Float32Array(w);
    const lw = w / 6;
    for (let i = 0; i < 6; i++) {
      const st = STRINGS[i], x0 = Math.round(i * lw) + 1, n = Math.round((i + 1) * lw) - 2 - x0, rgb = RGB[i];
      let mx = 0;
      for (let x = 0; x < n; x++) {
        const f = st.hz * Math.pow(2, (x / (n - 1) - 0.5) * 2 * WF_C / 1200), kb = f / res.binHz, k = Math.floor(kb), fr = kb - k;
        const m = res.mag[k] * (1 - fr) + res.mag[k + 1] * fr;
        wfTmp[x] = m; if (m > mx) mx = m;
      }
      let level = Math.max(0, Math.min(1, (20 * Math.log10(mx / refMag + 1e-9) + 45) / 45));
      if (monoNow && curString && curString !== st) level *= 0.12;
      if (!res.active) level *= 0.2; // another string's harmonic, not this string
      const has = !isNaN(rowCents[i]) && Math.abs(rowCents[i]) < WF_C;
      for (let x = 0; x < n; x++) {
        const v = Math.pow(wfTmp[x] / (mx + 1e-12), 4) * level, cc = (x / (n - 1) - 0.5) * 2 * WF_C, o = 4 * (x0 + x);
        let r = rgb[0] * v, gg = rgb[1] * v, b = rgb[2] * v;
        if (Math.abs(cc) <= IN_TUNE_CENTS) { r += 10; gg += 50; b += 25; } else { r += 10; gg += 10; b += 18; }
        d[o] = r; d[o + 1] = gg; d[o + 2] = b;
      }
      const mid = 4 * (x0 + (n >> 1)); d[mid] = 255; d[mid + 1] = 255; d[mid + 2] = 255;
      if (has) {
        const xd = Math.round((rowCents[i] / WF_C / 2 + 0.5) * (n - 1));
        for (let dx = -1; dx <= 1; dx++) { const o = 4 * (x0 + Math.max(0, Math.min(n - 1, xd + dx))); d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; }
      }
      const P = pills[i], on = performance.now() - P.seen < 1500, rc = Math.round(P.cents);
      c.fillStyle = COLORS[i];
      c.fillText(st.label + (on ? ' ' + (rc > 0 ? '+' : rc < 0 ? '−' : '') + Math.abs(rc) + (rc < -IN_TUNE_CENTS ? ' →' : rc > IN_TUNE_CENTS ? ' ←' : ' ✓') : ''), x0 + n / 2, 14);
    }
  } else {
    const [f0, f1] = specRange(), lr = Math.log(f1 / f0);
    for (let x = 0; x < w; x++) {
      const fa = f0 * Math.exp(lr * x / w), fb = f0 * Math.exp(lr * (x + 1) / w);
      const ka = Math.floor(fa / res.binHz), kb = Math.max(ka, Math.floor(fb / res.binHz));
      let m = 0;
      for (let k = ka; k <= kb; k++) if (res.mag[k] > m) m = res.mag[k];
      const v = Math.max(0, Math.min(1, (20 * Math.log10(m / refMag + 1e-9) + 50) / 50));
      d[4 * x] = 255 * Math.min(1, v * 2.2); d[4 * x + 1] = 255 * Math.max(0, v * 1.6 - 0.5); d[4 * x + 2] = 255 * Math.max(0.12 * v + (v < 0.5 ? v : 1 - v) * 0.9, 0);
    }
    STRINGS.forEach((st, i) => {
      const x = Math.round(Math.log(st.hz / f0) / lr * w); if (x < 0 || x >= w) return;
      d[4 * x] = RGB[i][0]; d[4 * x + 1] = RGB[i][1]; d[4 * x + 2] = RGB[i][2];
      c.fillStyle = COLORS[i]; c.fillText(st.label, x, 14);
    });
    if (res.active) for (const q of res.pitches) {
      const x = Math.round(Math.log(q.f / f0) / lr * w); if (x < 1 || x >= w - 1) continue;
      for (let dx = -1; dx <= 1; dx++) { d[4 * (x + dx)] = 255; d[4 * (x + dx) + 1] = 255; d[4 * (x + dx) + 2] = 255; }
    }
  }
  c.putImageData(img, 0, WF_HD);
}

function drawEnv(bz) {
  const c = g.env, w = cv.env.width, h = cv.env.height, s = cv.env._s;
  if (!c || !beatRes) return;
  c.clearRect(0, 0, w, h);
  const sp = beatRes.spec, n = sp.length, fmax = beatRes.fmin + n * beatRes.df;
  let mx = 0.3; for (let i = 0; i < n; i++) if (sp[i] > mx) mx = sp[i];
  c.beginPath(); c.moveTo(0, h);
  for (let i = 0; i < n; i++) c.lineTo((beatRes.fmin + i * beatRes.df) / fmax * w, h - sp[i] / mx * (h - 14 * s));
  c.lineTo(w, h); c.closePath(); c.fillStyle = bz ? '#ff3d7f' : '#3dd6ff88'; c.fill();
  c.fillStyle = '#ffffffaa'; c.font = 10 * s + 'px system-ui'; c.textAlign = 'center';
  for (let f = 2; f < fmax; f += 2) c.fillText(f + ' Hz', f / fmax * w, 10 * s);
  if (bz) {
    const x = bz / fmax * w;
    c.strokeStyle = '#fff'; c.lineWidth = 2 * s; c.beginPath(); c.moveTo(x, 12 * s); c.lineTo(x, h); c.stroke();
    c.font = 'bold ' + 12 * s + 'px system-ui'; c.textAlign = x > w * 0.8 ? 'right' : 'left';
    c.fillStyle = '#fff'; c.fillText(' ' + bz.toFixed(2) + ' Hz ', x, 24 * s);
  }
}

// Self-test hook: ?test=<file>&auto=1 starts without a tap (needs a browser that allows autoplay).
if (/[?&]auto=1/.test(location.search)) window.addEventListener('load', start);

// Self-test hook: ?report=1 sends the readouts to the local dev server log once a second.
if (/[?&]report=1/.test(location.search)) setInterval(() => {
  if (!ctx) return;
  new Image().src = 'report.gif?sr=' + ctx.sampleRate + '&t=' + ctx.currentTime.toFixed(1) + '&hz=' + els.hz.textContent +
    '&cents=' + encodeURIComponent(els.cents.textContent) + '&beat=' + els.beat.textContent + '&chord=' + encodeURIComponent(els.chord.textContent) +
    '&clink=' + $('clink').textContent + '&pitches=' + encodeURIComponent(els.pitches.textContent) + '&hint=' + encodeURIComponent(els.hint.textContent);
}, 1000);

// --- explosions (full-screen overlay, visual only so the microphone hears nothing)
const PILL_HUES = [340, 30, 50, 150, 190, 270];
const booms = [], rings = [];
let rmsSlow = 0, lastPluck = 0, lastChordName = '', lastMega = 0, megaUntil = 0, curBeat = 0;
let fxDirty = false;
function boom(x, y, n, hue) {
  const sc = cv.fx._s || 1;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, v = (3 + rnd() * 14) * sc;
    booms.push({ x: x * sc, y: y * sc, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3 * sc, l: 1, d: 0.012 + rnd() * 0.02, h: hue + rnd() * 80 - 40, r: (2 + rnd() * 5) * sc });
  }
  rings.push({ x: x * sc, y: y * sc, r: 0, l: 1, h: hue });
  if (booms.length > 700) booms.splice(0, booms.length - 700);
}
function explode() {
  const r = cv.gauge.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height * 0.6;
  boom(cx, cy, 170, 130);
  setTimeout(() => boom(cx - r.width * 0.3, cy - r.height * 0.25, 90, 50), 160);
  setTimeout(() => boom(cx + r.width * 0.3, cy - r.height * 0.25, 90, 190), 320);
  setTimeout(() => boom(cx, cy + r.height * 0.5, 110, 300), 480);
  document.body.classList.add('boom');
  setTimeout(() => document.body.classList.remove('boom'), 650);
}
function drawFx() {
  const c = g.fx; if (!c) return;
  const w = cv.fx.width, h = cv.fx.height, sc = cv.fx._s;
  if (!booms.length && !rings.length) { if (fxDirty) { c.clearRect(0, 0, w, h); fxDirty = false; } return; }
  fxDirty = true;
  c.clearRect(0, 0, w, h);
  c.globalCompositeOperation = 'lighter';
  for (let i = rings.length - 1; i >= 0; i--) {
    const q = rings[i]; q.r += 16 * sc; q.l -= 0.035;
    if (q.l <= 0) { rings.splice(i, 1); continue; }
    c.strokeStyle = 'hsla(' + q.h + ' 100% 75% / ' + q.l + ')'; c.lineWidth = 10 * sc * q.l;
    c.beginPath(); c.arc(q.x, q.y, q.r, 0, 6.3); c.stroke();
  }
  for (let i = booms.length - 1; i >= 0; i--) {
    const q = booms[i]; q.x += q.vx; q.y += q.vy; q.vy += 0.35 * sc; q.vx *= 0.985; q.l -= q.d;
    if (q.l <= 0) { booms.splice(i, 1); continue; }
    c.fillStyle = 'hsla(' + q.h + ' 100% 62% / ' + q.l + ')';
    c.beginPath(); c.arc(q.x, q.y, q.r * (0.4 + q.l), 0, 6.3); c.fill();
  }
  c.globalCompositeOperation = 'source-over';
}
