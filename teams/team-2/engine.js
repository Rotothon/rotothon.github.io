// Microphone -> DSP -> frames. Exposes window.TunerEngine = { start(), onFrame(cb) } with the frame object
// described in ui/CONTRACT.md. Needs tuning.js and dsp.js loaded first.
//
// Page address options for development (no guitar needed):
//   ?demo=A2_%2B0c     plays test-audio/A2_+0c.wav in a loop instead of opening the microphone

(function () {
  'use strict';

  const FRAME_MS = 30;          // analysis interval (about 33 frames per second)
  const BUFFER = 16384;         // single string: 0.34 s at 48 kHz
  const LONG = 65536;           // strum and chords: 1.4 s, resolves partials 1.5 Hz apart
  const RING = 1 << 17;         // sample-accurate history of the microphone
  const POLY_MS = 120, BEAT_MS = 150;
  const MAX_HARMONIC_HZ = 2500;

  // Folder of this script: pages in ui/vN/ load the test files from the repo root too. Same origin always.
  const BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '');
  const listeners = new Set();
  let ctx = null, analyser = null, analyzer = null, tracker = null, poly = null, envelope = null;
  let buf = null, longBuf = null, tmp = null;
  let started = false, lastRun = 0, levelDb = -100;
  const ring = new Float32Array(RING);
  let ringPos = 0, ringTotal = 0, envF0 = null, hintHz = null;
  let lastPoly = 0, polyState = null, polyOkAt = -1e9, pitchStreak = 0, lastChord = null, smoothPitch = new Map();
  let polyMiss = 0;
  let lastBeat = 0, beat = { beatHz: null, spectrum: null };

  function demoName() {
    try { return new URLSearchParams(location.search).get('demo'); } catch (e) { return null; }
  }

  async function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Selain ei tue Web Audiota');
    // Created inside the tap, before any await: iPhone Safari only lets a user gesture start audio.
    ctx = new AC({ latencyHint: 'interactive' });
    ctx.resume();
    let source;
    const demo = demoName();
    if (demo) {
      // Same-origin test file, decoded and looped through the same graph as the microphone.
      const res = await fetch(`${BASE}test-audio/${demo.replace(/[^\w+\-]/g, '')}.wav`);
      if (!res.ok) throw new Error('Testitiedostoa ei löydy: ' + demo);
      const bytes = await res.arrayBuffer();
      const audio = await new Promise((ok, fail) => ctx.decodeAudioData(bytes, ok, fail));
      source = ctx.createBufferSource();
      source.buffer = audio;
      source.loop = true;
      source.connect(ctx.destination);
      source.start();
    } else {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Mikrofoni toimii vain https- tai localhost-osoitteessa');
      }
      // Speech processing off: echo cancellation and noise suppression treat a steady string as noise and
      // remove it, automatic gain pumps the level.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      source = ctx.createMediaStreamSource(stream);
    }
    analyser = ctx.createAnalyser();
    analyser.fftSize = 32768;   // fallback source of raw samples if the processor below never fires
    source.connect(analyser);
    // Every sample, in order, into our own ring buffer: the beat envelope needs seconds of gap-free history
    // and the strum analysis 1.4 s, more than an AnalyserNode holds.
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    proc.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) { ring[ringPos] = d[i]; ringPos = (ringPos + 1) & (RING - 1); }
      ringTotal += d.length;
      if (envelope) envelope.feed(d, envF0);
    };
    source.connect(proc);
    // Safari only runs nodes that lead to the output: a silent path keeps the analyser fed.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    analyser.connect(mute);
    proc.connect(mute);
    mute.connect(ctx.destination);
    await ctx.resume();
    buf = new Float32Array(BUFFER);
    longBuf = new Float32Array(LONG);
    tmp = new Float32Array(32768);
    started = true;
    document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) ctx.resume(); });
    requestAnimationFrame(tick);
  }

  // The newest out.length samples, oldest first.
  function newest(out) {
    const n = out.length;
    if (ringTotal > 0) {
      const start = (ringPos - n) & (RING - 1);
      for (let i = 0; i < n; i++) out[i] = ring[(start + i) & (RING - 1)];
      return true;
    }
    analyser.getFloatTimeDomainData(tmp);
    if (n <= tmp.length) { out.set(tmp.subarray(tmp.length - n)); return true; }
    out.fill(0);
    out.set(tmp, n - tmp.length);
    return false; // only half of the long window is real
  }

  function harmonicsOf(hz, B, max) {
    const out = [], f0 = hz / Math.sqrt(1 + B);
    for (let k = 1; k <= max && k * hz < MAX_HARMONIC_HZ; k++) out.push(k * f0 * Math.sqrt(1 + B * k * k));
    return out;
  }

  // Strum and chord values move a little between analyses: light smoothing per string / note.
  function smoothed(key, hz) {
    const prev = smoothPitch.get(key);
    const v = prev != null && Math.abs(1200 * Math.log2(hz / prev)) < 20 ? prev + (hz - prev) * 0.5 : hz;
    smoothPitch.set(key, v);
    return v;
  }

  function runPoly(now) {
    newest(longBuf);
    const r = poly.process(longBuf);
    if (!r) return;
    if (r.strum && r.spectrum.seconds >= 0.9) {
      if (!polyState || polyState.mode !== 'strum') smoothPitch.clear();
      const pitches = r.open.filter(Boolean).map(p => {
        const hz = smoothed('s' + p.string.index, p.hz), cents = 1200 * Math.log2(hz / p.string.hz);
        return { hz, string: p.string, cents, inTune: Math.abs(cents) <= IN_TUNE_CENTS, note: p.string.note, harmonics: harmonicsOf(hz, 0, 4) };
      });
      polyState = { mode: 'strum', pitches, chord: null, spectrum: r.spectrum };
      polyOkAt = now; lastChord = null;
    } else if (r.chord) {
      // the same name twice in a row before it is shown
      if (lastChord === r.chord.name) {
        if (!polyState || polyState.mode !== 'chord' || polyState.chord.name !== r.chord.name) smoothPitch.clear();
        const pitches = r.chordPitches.map(p => {
          const hz = smoothed('c' + p.note.midi, p.hz), cents = 1200 * Math.log2(hz / p.note.hz);
          return {
            hz, string: p.string || nearestString(hz), cents, inTune: Math.abs(cents) <= IN_TUNE_CENTS,
            note: p.note.name + p.note.octave, noteName: p.note.name, fret: p.fret, harmonics: harmonicsOf(hz, 0, 3),
          };
        });
        polyState = {
          mode: 'chord', pitches, spectrum: r.spectrum,
          chord: { name: r.chord.name, notes: pitches.map(p => p.hz), tones: r.chord.tones.map(pc => DSP.NOTE_NAMES[pc]) },
        };
        polyOkAt = now;
      }
      lastChord = r.chord.name;
    } else lastChord = null;
    // analysed and clearly neither: back to the single string at once instead of holding the old chord
    if (r.strum || r.chord) polyMiss = 0;
    else if (++polyMiss >= 3) polyState = null;
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (now - lastRun < FRAME_MS || ctx.state !== 'running') return;
    lastRun = now;
    if (!analyzer || analyzer.inputRate !== ctx.sampleRate) {
      // The real rate is only known now (44 100 or 48 000 on phones); nothing assumes it.
      analyzer = DSP.createAnalyzer(ctx.sampleRate, { inputSize: BUFFER });
      analyzer.inputRate = ctx.sampleRate;
      tracker = DSP.createTracker(STRINGS, IN_TUNE_CENTS);
      poly = DSP.createPolyAnalyzer(ctx.sampleRate, STRINGS, IN_TUNE_CENTS, { inputSize: LONG });
      envelope = DSP.createEnvelope(ctx.sampleRate);
    }
    newest(buf);
    const r = analyzer.process(buf, hintHz);
    const note = tracker.push(r.hz, now / 1000);
    hintHz = note ? note.hz : null;
    envF0 = note && !note.held ? note.hz : null;

    const db = 20 * Math.log10(r.rms + 1e-9);
    levelDb = db > levelDb ? db : levelDb + (db - levelDb) * 0.2;
    const loud = r.rms > 0.0006; // phone microphones without automatic gain are quiet; evidence decides, not level

    // Strong peaks outside one harmonic series = several notes: look for a strum or a chord. If that finds
    // neither (a talker over a single string looks the same), the single-string reading stands.
    let polyActive = !!polyState && now - polyOkAt < 1500;
    // Whenever there is sound, look for a strum or a chord too. A single string never passes as one (its peaks
    // form one harmonic series), so the single-string reading stands unless several notes are really there.
    if (loud && now - lastPoly >= POLY_MS) {
      lastPoly = now;
      runPoly(now);
      polyActive = !!polyState && now - polyOkAt < 1500;
    }
    if (!polyActive && polyState) { polyState = null; lastChord = null; smoothPitch.clear(); }

    let frame;
    const base = {
      t: now / 1000, level: Math.min(1, Math.max(0, (levelDb + 70) / 60)), clarity: r.clarity, sampleRate: ctx.sampleRate,
    };
    if (polyActive) {
      frame = Object.assign(base, {
        mode: polyState.mode, hz: null, string: null, cents: null, held: false, harmonics: [],
        inTune: polyState.pitches.length > 0 && polyState.pitches.every(p => p.inTune),
        spectrum: polyState.spectrum, beatHz: null, envelope: null,
        pitches: polyState.pitches, chord: polyState.chord,
      });
    } else {
      if (now - lastBeat >= BEAT_MS) { lastBeat = now; beat = note && !note.held ? envelope.analyze() : { beatHz: null, spectrum: null }; }
      const beating = !!note && beat.beatHz > 0;
      frame = Object.assign(base, {
        mode: note ? (beating ? 'beat' : 'single') : 'silent',
        hz: note ? note.hz : null,
        string: note ? note.string : null,
        cents: note ? note.cents : null,
        inTune: note ? note.inTune && !beating : false, // two strings beating are not in tune with each other
        held: note ? note.held : false,     // true: the note has died away, this is the last reading
        // cursors sit where the string's partials really are (stiff strings stretch them slightly)
        harmonics: note ? harmonicsOf(note.hz, r.inharmonicity || 0, 12) : [],
        spectrum: r.spectrum,
        beatHz: note ? beat.beatHz : null,  // 0 = a steady note with no beating, null = not known yet
        envelope: note ? beat.spectrum : null,
        pitches: [], chord: null,
      });
    }
    for (const cb of listeners) cb(frame);
  }

  window.TunerEngine = {
    start,
    onFrame(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    get running() { return started; },
    get sampleRate() { return ctx ? ctx.sampleRate : null; },
  };
})();
