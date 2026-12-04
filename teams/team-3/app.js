// Audio capture and analysis loop. Captures the microphone into a ring buffer, runs the DSP
// (dsp.js, poly.js) and hands a state object to the UI (ui.js) on every animation frame.
// Test without a microphone: open index.html?test=test-audio/A2_+0c.wav (add &loop=1 to repeat).

const App = (() => {
  const RING_SECONDS = 8;
  const PITCH_WINDOW = 8192;      // samples for monophonic pitch
  const SPECTRUM_FFT = 16384;     // display spectrum (zero-padded)
  const SILENCE_RMS = 0.004;

  let ctx = null;
  let ring = null;
  let writePos = 0;
  let written = 0;
  let running = false;
  let frame = 0;
  let lastHeavy = 0;
  const scratch = new Map();
  const recent = [];              // recent pitch readings for a short median

  const state = {
    running: false, sampleRate: 48000, level: 0,
    pitch: null, string: null, cents: null, inTune: false,
    mags: null, fftSize: SPECTRUM_FFT,
    strum: null, chord: null, beat: null,
  };

  function ui() { return typeof UI !== 'undefined' ? UI : null; }
  function setStatus(text) {
    // Mirror the status onto the start screen, which covers the normal status line.
    const lead = document.querySelector('#startBox .lead');
    if (lead) lead.textContent = text;
    const u = ui();
    if (u && u.setStatus) u.setStatus(text);
    else { const el = document.getElementById('status'); if (el) el.textContent = text; }
  }

  // Latest n samples from the ring buffer, oldest first. Buffers are reused per length.
  function latest(n) {
    n = Math.min(n, ring.length);
    let out = scratch.get(n);
    if (!out) { out = new Float32Array(n); scratch.set(n, out); }
    let start = writePos - n;
    if (start < 0) start += ring.length;
    const first = Math.min(n, ring.length - start);
    out.set(ring.subarray(start, start + first), 0);
    if (first < n) out.set(ring.subarray(0, n - first), first);
    return out;
  }

  function push(input) {
    const n = input.length;
    const room = ring.length - writePos;
    if (n <= room) ring.set(input, writePos);
    else { ring.set(input.subarray(0, room), writePos); ring.set(input.subarray(room), 0); }
    writePos = (writePos + n) % ring.length;
    written += n;
  }

  function rms(buf) {
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function median(values) {
    const a = values.slice().sort((x, y) => x - y);
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  function updatePitch() {
    const sr = state.sampleRate;
    const p = DSP.detectPitch(latest(PITCH_WINDOW), sr);
    if (!p || !(p.hz > 0)) {
      recent.length = 0;
      state.pitch = null;
      return;
    }
    // Drop the history when the note changes, so a new string shows at once.
    if (recent.length && Math.abs(1200 * Math.log2(p.hz / recent[recent.length - 1])) > 40) recent.length = 0;
    recent.push(p.hz);
    if (recent.length > 5) recent.shift();
    const hz = median(recent);
    const s = nearestString(hz);
    const cents = centsOff(hz, s.hz);
    state.pitch = { hz, clarity: p.clarity };
    state.string = s;
    state.cents = cents;
    state.inTune = Math.abs(cents) <= IN_TUNE_CENTS;
  }

  function updateHeavy(mode) {
    const sr = state.sampleRate;
    if (typeof POLY === 'undefined') return;
    const loud = rms(latest(4096)) > SILENCE_RMS;
    if (mode === 'strum' && loud && written > sr * 0.5) {
      state.strum = POLY.analyzeStrum(latest(Math.min(written, Math.round(sr * 1.4))), sr);
    } else if (mode === 'chord' && loud && written > sr * 0.5) {
      state.chord = POLY.detectChord(latest(Math.min(written, Math.round(sr * 1.4))), sr);
    } else if (mode === 'beat' && written > sr * 1.5) {
      const span = Math.min(written, Math.round(sr * 5));
      if (rms(latest(Math.round(sr * 0.5))) > SILENCE_RMS) state.beat = POLY.analyzeBeat(latest(span), sr);
    }
  }

  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    frame++;
    const u = ui();
    const mode = (u && u.mode) || 'tune';
    try {
      if (written >= 2048) {
        state.level = rms(latest(2048));
        if (frame % 2 === 0) updatePitch();
        if (frame % 3 === 0) state.mags = DSP.magSpectrum(latest(8192), SPECTRUM_FFT);
        if (now - lastHeavy > 140) { lastHeavy = now; updateHeavy(mode); }
      }
    } catch (err) {
      console.error(err);
      setStatus(`Virhe analyysissä: ${err.message}`);
    }
    if (u && u.render) u.render(state);
  }

  async function openSource() {
    const test = new URLSearchParams(location.search).get('test');
    if (test) {
      const data = await (await fetch(test)).arrayBuffer();
      const audio = await new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail));
      const node = ctx.createBufferSource();
      node.buffer = audio;
      node.loop = new URLSearchParams(location.search).has('loop');
      node.connect(ctx.destination);
      node.start();
      return node;
    }
    // Browser voice processing ruins a guitar signal: switch all of it off.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    return ctx.createMediaStreamSource(stream);
  }

  async function start() {
    if (running) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = ctx || new AC({ latencyHint: 'interactive' });
      // Do not await resume(): on iOS Safari its promise can stay pending while the microphone
      // permission prompt is open, which would leave the start screen up forever.
      const kick = () => { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } };
      kick();
      setStatus('Pyydetään mikrofonia…');
      const source = await openSource();
      kick();
      state.sampleRate = ctx.sampleRate;
      ring = new Float32Array(Math.round(ctx.sampleRate * RING_SECONDS));
      writePos = 0; written = 0;

      const proc = ctx.createScriptProcessor(2048, 1, 1);
      proc.onaudioprocess = (e) => push(e.inputBuffer.getChannelData(0));
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      App._nodes = [source, proc, mute];   // keep references so Safari does not collect them

      running = true;
      state.running = true;
      setStatus(`Mikrofoni päällä (${ctx.sampleRate} Hz).`);
      requestAnimationFrame(tick);
      // iOS may leave the context suspended/interrupted after the prompt: keep nudging it.
      App._wake = setInterval(() => { if (running && ctx.state !== 'running') kick(); }, 500);
    } catch (err) {
      console.error(err);
      setStatus(`Mikrofonia ei saatu: ${err.message}`);
      throw err;
    }
  }

  function stop() {
    running = false;
    state.running = false;
    if (ctx) ctx.suspend();
  }

  // iOS suspends the context when the page is hidden or the phone locks.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && running && ctx && ctx.state !== 'running') ctx.resume();
  });

  return { start, stop, state, _nodes: null };
})();

// Settings: reference A (default 440 Hz) and tuning (standard / Drop D).
(() => {
  const $ = (id) => document.getElementById(id);
  function apply(a4, dropD) {
    setTuning(a4, dropD);
    if (typeof POLY !== 'undefined' && POLY.retune) POLY.retune();
    App.state.strum = null; App.state.chord = null;
    if ($('a4')) $('a4').textContent = String(TUNING.a4);
    if ($('tunStd')) $('tunStd').classList.toggle('on', !TUNING.dropD);
    if ($('tunDrop')) $('tunDrop').classList.toggle('on', TUNING.dropD);
    if (typeof UI !== 'undefined' && UI.retune) UI.retune();
  }
  const on = (id, fn) => {
    const b = $(id);
    if (b) b.addEventListener('click', () => {
      try { fn(); } catch (err) { const st = $('status'); if (st) st.textContent = `Asetus ei onnistunut: ${err.message}. Lataa sivu uudelleen.`; }
    });
  };
  on('a4down', () => apply(TUNING.a4 - 1, TUNING.dropD));
  on('a4up', () => apply(TUNING.a4 + 1, TUNING.dropD));
  on('tunStd', () => apply(TUNING.a4, false));
  on('tunDrop', () => apply(TUNING.a4, true));
  App.setTuning = apply;
})();

window.App = App;
if (typeof UI !== 'undefined' && UI.init) UI.init();
