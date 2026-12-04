// Shared UI adapter for all ui/vN-* prototypes.
//
// Every UI version only talks to window.RotoUI. RotoUI forwards frames from the real engine
// (window.TunerEngine, built by Eelis) when it exists; otherwise it runs a synthetic demo so the
// UIs can be designed without a guitar. Contract: see ui/CONTRACT.md.
//
// Usage in a UI:
//   <script src="../../tuning.js"></script>          (optional, real engine may need it)
//   <script src="../shared/roto-ui.js"></script>
//   RotoUI.subscribe(frame => render(frame));
//   startButton.onclick = () => RotoUI.start();      (must be a tap: iPhone Safari needs a gesture)
//   RotoUI.fillJuryFields(frame) writes #hz #beat #pitches #chord for the jury tools.

(function () {
  const GUITAR = [
    { index: 0, name: 'E', note: 'E2', hz: 82.41, label: '6' },
    { index: 1, name: 'A', note: 'A2', hz: 110.0, label: '5' },
    { index: 2, name: 'D', note: 'D3', hz: 146.83, label: '4' },
    { index: 3, name: 'G', note: 'G3', hz: 196.0, label: '3' },
    { index: 4, name: 'H', note: 'B3', hz: 246.94, label: '2' },
    { index: 5, name: 'E', note: 'E4', hz: 329.63, label: '1' },
  ];
  const IN_TUNE_CENTS = 5;

  const cents = (hz, target) => 1200 * Math.log2(hz / target);
  function nearest(hz) {
    let best = GUITAR[0];
    for (const s of GUITAR) if (Math.abs(cents(hz, s.hz)) < Math.abs(cents(hz, best.hz))) best = s;
    return best;
  }

  // ---------- Synthetic demo engine (no Math.random: deterministic hash noise) ----------
  function hashNoise(i, t) {
    const x = Math.sin(i * 12.9898 + t * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  const BIN_HZ = 0.5;          // fine bins so the zoom band looks right in the demo
  const MAX_HZ = 2000;
  const NBINS = MAX_HZ / BIN_HZ;
  const ENV_BIN_HZ = 0.05;
  const ENV_MAX_HZ = 20;

  // Scenario timeline (seconds), loops forever.
  const SCENES = [
    { mode: 'single', dur: 9, s: 0, from: -40, to: 0 },   // low E tuned up from -40 c
    { mode: 'single', dur: 6, s: 3, from: 22, to: 1 },    // G tuned down
    { mode: 'beat', dur: 8 },                             // E 5th fret vs open A, beat 1.5 -> 0 Hz
    { mode: 'strum', dur: 7 },                            // all six, D +25, E4 -15
    { mode: 'chord', dur: 7, chord: 'G', notes: [98.0, 123.47, 146.83, 196.0, 246.94, 392.0] },
    { mode: 'chord', dur: 6, chord: 'Em', notes: [82.41, 123.47, 164.81, 196.0, 246.94, 329.63] },
    { mode: 'silent', dur: 2 },
  ];
  const TOTAL = SCENES.reduce((a, s) => a + s.dur, 0);

  function sceneAt(t) {
    let u = t % TOTAL;
    for (const s of SCENES) { if (u < s.dur) return { scene: s, local: u }; u -= s.dur; }
    return { scene: SCENES[0], local: 0 };
  }

  function addPartials(lin, f0, amp) {
    for (let k = 1; k <= 8; k++) {
      const f = f0 * k;
      if (f >= MAX_HZ) break;
      const a = amp * (k === 1 ? 0.7 : 1 / k);
      const c = f / BIN_HZ;
      const lo = Math.max(0, Math.floor(c - 12)), hi = Math.min(NBINS - 1, Math.ceil(c + 12));
      for (let b = lo; b <= hi; b++) { const d = (b - c) / 2.2; lin[b] += a * Math.exp(-d * d); }
    }
  }

  function demoFrame(t) {
    const { scene, local } = sceneAt(t);
    const pluckAge = local % 2.5;                       // re-pluck every 2.5 s
    const decay = Math.exp(-pluckAge * 0.9);
    const lin = new Float32Array(NBINS);
    for (let b = 0; b < NBINS; b++) lin[b] = 0.0006 * (0.5 + hashNoise(b, Math.floor(t * 30)));

    const frame = {
      t, source: 'demo', mode: scene.mode, level: 0, hz: null, string: null, cents: null, inTune: false,
      harmonics: [], beatHz: null, envelope: null, pitches: [], chord: null,
    };

    if (scene.mode === 'single') {
      const p = Math.min(1, local / (scene.dur * 0.75));
      const ease = 1 - Math.pow(1 - p, 3);
      const c = scene.from + (scene.to - scene.from) * ease + Math.sin(t * 7) * 0.6;
      const s = GUITAR[scene.s];
      const hz = s.hz * Math.pow(2, c / 1200);
      addPartials(lin, hz, decay);
      Object.assign(frame, {
        level: decay, hz, string: s, cents: c, inTune: Math.abs(c) <= IN_TUNE_CENTS,
        harmonics: [1, 2, 3, 4, 5, 6].map(k => hz * k),
      });
    } else if (scene.mode === 'beat') {
      const p = Math.min(1, local / (scene.dur * 0.8));
      const beat = 1.5 * (1 - p);
      const a = 110.0, e5 = 110.0 + beat;
      const wob = 0.5 + 0.5 * Math.cos(2 * Math.PI * beat * t);
      addPartials(lin, a, decay * (0.4 + 0.6 * wob));
      addPartials(lin, e5, decay * 0.6 * (0.4 + 0.6 * wob));
      const env = new Float32Array(ENV_MAX_HZ / ENV_BIN_HZ);
      for (let b = 0; b < env.length; b++) {
        const f = b * ENV_BIN_HZ;
        const d = (f - beat) / 0.12;
        env[b] = -70 + 6 * hashNoise(b, Math.floor(t * 20)) + (beat > 0.05 ? 55 * Math.exp(-d * d) : 0);
      }
      Object.assign(frame, {
        level: decay, hz: a, string: GUITAR[1], cents: cents(e5, a), inTune: beat < 0.1,
        beatHz: beat < 0.05 ? 0 : beat, envelope: { binHz: ENV_BIN_HZ, db: env },
        harmonics: [1, 2, 3, 4, 5, 6].map(k => a * k),
        pair: [{ hz: a, label: 'A (vapaa)' }, { hz: e5, label: 'E 5. nauha' }],
      });
    } else if (scene.mode === 'strum') {
      const offs = [3, -2, 25, 1, 4, -15];
      const pitches = GUITAR.map((s, i) => {
        const c = offs[i] * (1 - Math.min(1, local / scene.dur) * 0.6) + Math.sin(t * 3 + i) * 0.5;
        const hz = s.hz * Math.pow(2, c / 1200);
        addPartials(lin, hz, decay * 0.55);
        return { hz, string: s, cents: c, inTune: Math.abs(c) <= IN_TUNE_CENTS };
      });
      Object.assign(frame, { level: decay, pitches });
    } else if (scene.mode === 'chord') {
      const pitches = scene.notes.map(hz => {
        addPartials(lin, hz, decay * 0.5);
        const s = nearest(hz);
        const c = cents(hz, s.hz); return { hz, string: s, cents: c, inTune: Math.abs(c) <= IN_TUNE_CENTS };
      });
      Object.assign(frame, { level: decay, pitches, chord: { name: scene.chord, notes: scene.notes } });
    }

    const db = new Float32Array(NBINS);
    for (let b = 0; b < NBINS; b++) db[b] = 20 * Math.log10(lin[b] + 1e-9);
    frame.spectrum = { binHz: BIN_HZ, db, minDb: -70, maxDb: 0 };
    return frame;
  }

  // ---------- Public API ----------
  const subs = new Set();
  let running = false, source = null, t0 = 0;

  function emit(frame) { for (const cb of subs) cb(frame); }

  function loopDemo() {
    if (source !== 'demo') return;
    emit(demoFrame((performance.now() - t0) / 1000));
    requestAnimationFrame(loopDemo);
  }

  const RotoUI = {
    GUITAR, IN_TUNE_CENTS, cents, nearest,
    get running() { return running; },
    get source() { return source; },
    subscribe(cb) { subs.add(cb); return () => subs.delete(cb); },

    // Call from a tap handler. Uses the real engine if present, else the demo.
    async start(opts = {}) {
      if (running) return source;
      const E = window.TunerEngine;
      if (E && typeof E.start === 'function' && !opts.demo) {
        await E.start();
        // Engine dB is absolute (0 dB = full-scale sine, guitar peaks -50..-15). UIs draw with
        // spec.minDb/maxDb, so rescale to a slowly tracked per-frame peak (60 dB of range).
        let peakDb = -40;
        E.onFrame(f => {
          const s = f.spectrum;
          if (s && s.db) {
            let m = -200;
            const hi = Math.min(s.db.length, Math.ceil(1400 / s.binHz));
            for (let i = 0; i < hi; i++) if (s.db[i] > m) m = s.db[i];
            peakDb = m > peakDb ? m : peakDb + (m - peakDb) * 0.03;
            const top = Math.max(peakDb, -70) + 3;
            f = Object.assign({}, f, { spectrum: Object.assign({}, s, { maxDb: top, minDb: top - 60 }) });
          }
          emit(Object.assign({ source: 'mic' }, f));
        });
        source = 'mic';
      } else {
        source = 'demo'; t0 = performance.now(); requestAnimationFrame(loopDemo);
      }
      running = true;
      return source;
    },

    startDemo() { return RotoUI.start({ demo: true }); },

    // Writes the jury-readable fields (plain numbers, as the README requires).
    fillJuryFields(f, doc = document) {
      const set = (id, v) => { const el = doc.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
      const hz = f.hz != null ? f.hz : (f.pitches && f.pitches[0] ? f.pitches[0].hz : null);
      set('hz', hz != null ? hz.toFixed(2) : '');
      set('beat', f.beatHz != null ? f.beatHz.toFixed(1) : '');
      set('pitches', f.pitches && f.pitches.length ? f.pitches.map(p => p.hz.toFixed(1)).join(' ') : '');
      set('chord', f.chord ? f.chord.name : '');
    },

    // Helpers for drawing.
    dbAt(spec, hz) {
      const i = hz / spec.binHz, i0 = Math.floor(i), fr = i - i0;
      const a = spec.db[i0] ?? -120, b = spec.db[i0 + 1] ?? a;
      return a + (b - a) * fr;
    },
    norm(spec, db) {
      const lo = spec.minDb ?? -90, hi = spec.maxDb ?? -10;
      return Math.max(0, Math.min(1, (db - lo) / (hi - lo)));
    },
  };

  window.RotoUI = RotoUI;
})();
