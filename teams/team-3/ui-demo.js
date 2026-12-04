// Throwaway harness: feeds UI.render with synthetic states (no microphone). Not loaded by index.html.
(function () {
  const SR = 48000, FFT = 8192, N = FFT / 2;
  let seed = 12345;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  function addPeak(m, f, a) {
    const b = f * FFT / SR;
    for (let k = Math.max(1, Math.floor(b) - 4); k < Math.min(N, Math.ceil(b) + 5); k++) {
      const d = k - b; m[k] += a * Math.exp(-d * d / 1.2);
    }
  }
  function spectrum(f0s) {
    const m = new Float32Array(N);
    for (let k = 0; k < N; k++) m[k] = 0.00005 * (0.5 + rnd());
    f0s.forEach((f0) => { for (let n = 1; n < 16; n++) addPeak(m, f0 * n, 0.3 / Math.pow(n, 1.1)); });
    return m;
  }
  window.App = {
    start() {
      const q = new URLSearchParams(location.search);
      if (q.get('mode')) document.querySelector('button[data-mode="' + q.get('mode') + '"]').click();
      const t0 = performance.now();
      function tick() {
        const t = (performance.now() - t0) / 1000;
        const st = STRINGS[1];
        const cents = 14 * Math.sin(t * 0.4) + 0.5;
        const hz = st.hz * Math.pow(2, cents / 1200);
        const s = { running: true, sampleRate: SR, fftSize: FFT, level: 0.1 + 0.05 * Math.sin(t * 3) };
        const m = UI.mode;
        if (m === 'tune') {
          Object.assign(s, { pitch: { hz, clarity: 0.95 }, string: st, cents, inTune: Math.abs(cents) <= IN_TUNE_CENTS, mags: spectrum([hz]) });
        } else if (m === 'beat') {
          const env = new Float32Array(256), es = new Float32Array(128);
          for (let i = 0; i < 256; i++) env[i] = 1 + 0.6 * Math.cos(2 * Math.PI * 1.0 * (i / 50 + t));
          for (let k = 0; k < 128; k++) es[k] = Math.exp(-Math.pow((k * 0.2 - 1.0) / 0.25, 2)) + 0.03 * rnd();
          Object.assign(s, { pitch: { hz: 110.5, clarity: 0.9 }, mags: spectrum([110, 111]),
            beat: { hz: 1.0, strength: 0.8, envSpectrum: es, binHz: 0.2, envelope: env, envRate: 50 } });
        } else if (m === 'strum') {
          const off = [-22, 2, 8, -1, 35, -4];
          const strum = STRINGS.map((x, i) => {
            const c = off[i] + 2 * Math.sin(t + i);
            return { name: x.name, label: x.label, num: x.num, targetHz: x.hz, hz: x.hz * Math.pow(2, c / 1200), cents: c, level: 0.5, present: t % 6 < 3 };
          });
          Object.assign(s, { strum, mags: spectrum(strum.map((x) => x.hz)) });
        } else {
          const hzs = [82.41, 123.47, 164.81, 196.0, 246.94, 329.63];
          Object.assign(s, { mags: spectrum(hzs), chord: t % 8 < 5 ? { name: 'Em', notes: ['E', 'G', 'H'], pcs: [4, 7, 11], hzs, score: 0.9 } : null,
            strum: null });
        }
        UI.render(s);
        requestAnimationFrame(tick);
      }
      tick();
      return Promise.resolve();
    },
    stop() {},
  };
})();
