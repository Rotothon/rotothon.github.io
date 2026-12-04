// Polyphonic analysis: all-six-strings strum tuning, chord recognition and beat detection.
// Plain script (no modules). Depends on the global STRINGS (tuning.js) and DSP.fft (dsp.js).
//
// Shared front end: the latest ~1.4 s of audio is low-pass filtered and decimated to ~6 kHz
// (we only need partials up to ~1.8 kHz), Hann windowed and zero padded into a 32768-point FFT
// (bin ~0.18 Hz at 6 kHz). Peaks are refined with parabolic interpolation on log magnitude.

(function (root) {
  'use strict';

  // DSP is resolved lazily: in the browser it is the global from dsp.js; in node it is required.
  let dspRef = null;
  const DSPx = {
    fft(a, b) {
      if (!dspRef) dspRef = (typeof DSP !== 'undefined') ? DSP : require('./dsp.js');
      return dspRef.fft(a, b);
    },
  };
  const STRINGSx = (typeof STRINGS !== 'undefined') ? STRINGS
    : (typeof require !== 'undefined' ? require('./tuning.js').STRINGS : []);

  const NFFT = 32768;
  const TARGET_RATE = 6000;     // decimated sample rate (approx.)
  const MAX_SECONDS = 1.4;      // analysis window for strum / chord

  // ---------------------------------------------------------------- shared buffers
  const re = new Float64Array(NFFT);
  const im = new Float64Array(NFFT);
  const mags = new Float32Array(NFFT / 2);
  let firCache = { sr: 0, D: 0, h: null };
  let hannCache = { n: 0, w: null, sum: 0 };
  let decBuf = new Float64Array(16384);

  function getFir(sr) {
    if (firCache.sr === sr) return firCache;
    const D = Math.max(1, Math.round(sr / TARGET_RATE));
    const taps = 14 * D + 1;
    const fc = 0.5 / D;               // cutoff = Nyquist of the decimated rate (cycles/sample)
    const h = new Float64Array(taps);
    const M = taps - 1;
    let sum = 0;
    for (let n = 0; n < taps; n++) {
      const x = n - M / 2;
      const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
      const blackman = 0.42 - 0.5 * Math.cos(2 * Math.PI * n / M) + 0.08 * Math.cos(4 * Math.PI * n / M);
      h[n] = sinc * blackman;
      sum += h[n];
    }
    for (let n = 0; n < taps; n++) h[n] /= sum;
    firCache = { sr, D, h };
    return firCache;
  }

  function getHann(n) {
    if (hannCache.n === n) return hannCache;
    const w = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n); sum += w[i]; }
    hannCache = { n, w, sum };
    return hannCache;
  }

  // Compute the decimated, windowed, zero-padded magnitude spectrum into `mags`.
  // Returns { binHz, n } or null if too little audio. Magnitudes: full-scale sine peak ~1.0.
  function spectrum(samples, sampleRate) {
    const fir = getFir(sampleRate);
    const D = fir.D, h = fir.h, taps = h.length;
    const fsD = sampleRate / D;
    let maxRaw = Math.min(samples.length, Math.round(MAX_SECONDS * sampleRate) + taps);
    // If a strum started inside the window, analyse only from the onset on: the audio before it
    // carries no information and would push the new notes into the tail of the Hann window.
    const onset = findOnset(samples, samples.length - maxRaw, sampleRate);
    if (onset >= 0) maxRaw = Math.max(Math.round(0.12 * sampleRate) + taps, samples.length - onset);
    maxRaw = Math.min(maxRaw, samples.length);
    const start = samples.length - maxRaw;
    const nOut = Math.min(Math.floor((maxRaw - taps) / D) + 1, NFFT / 2);
    if (nOut < 256) return null;
    if (decBuf.length < nOut) decBuf = new Float64Array(nOut);
    let mean = 0;
    // Align so that the last output uses the last input sample.
    const off = start + (maxRaw - taps) - (nOut - 1) * D;
    for (let i = 0; i < nOut; i++) {
      const base = off + i * D;
      let acc = 0;
      for (let j = 0; j < taps; j++) acc += h[j] * samples[base + j];
      decBuf[i] = acc;
      mean += acc;
    }
    mean /= nOut;
    const hw = getHann(nOut);
    for (let i = 0; i < nOut; i++) { re[i] = (decBuf[i] - mean) * hw.w[i]; im[i] = 0; }
    for (let i = nOut; i < NFFT; i++) { re[i] = 0; im[i] = 0; }
    DSPx.fft(re, im);
    const scale = 2 / hw.sum;
    for (let k = 0; k < NFFT / 2; k++) mags[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * scale;
    return { binHz: fsD / NFFT, n: nOut, seconds: nOut / fsD };
  }

  // Last strong energy onset (10 ms blocks) in samples[from..end). Returns sample index or -1.
  let blkBuf = new Float64Array(256);
  function findOnset(samples, from, sampleRate) {
    const bl = Math.max(1, Math.round(0.01 * sampleRate));
    const nb = Math.floor((samples.length - from) / bl);
    if (nb < 12) return -1;
    if (blkBuf.length < nb) blkBuf = new Float64Array(nb);
    const base = samples.length - nb * bl;
    let emax = 0;
    for (let b = 0; b < nb; b++) {
      let acc = 0;
      for (let i = base + b * bl, e = i + bl; i < e; i++) acc += samples[i] * samples[i];
      blkBuf[b] = acc / bl;
      if (blkBuf[b] > emax) emax = blkBuf[b];
    }
    for (let b = nb - 1; b >= 8; b--) {
      if (blkBuf[b] < 0.1 * emax) continue;
      let prev = 0;
      for (let j = b - 8; j < b - 1; j++) prev += blkBuf[j];
      prev /= 7;
      // Energy jumped by >= 12 dB versus the preceding ~80 ms: an onset. Start just after the attack.
      if (blkBuf[b] > 16 * prev + 1e-12) return base + (b + 1) * bl;
    }
    return -1;
  }

  // Parabolic interpolation on log magnitude. Returns fractional bin.
  function interp(m, b) {
    if (b <= 0 || b >= m.length - 1) return b;
    const a = Math.log(m[b - 1] + 1e-12), c = Math.log(m[b] + 1e-12), d = Math.log(m[b + 1] + 1e-12);
    const den = a - 2 * c + d;
    if (den >= 0) return b;
    const p = 0.5 * (a - d) / den;
    return b + Math.max(-0.5, Math.min(0.5, p));
  }

  // Median of mags in [lo, hi] (sampled every `step` bins to keep it cheap).
  const medTmp = new Float32Array(512);
  function localFloor(lo, hi) {
    lo = Math.max(1, lo); hi = Math.min(mags.length - 1, hi);
    const step = Math.max(1, Math.ceil((hi - lo + 1) / 512));
    let n = 0;
    for (let b = lo; b <= hi && n < 512; b += step) medTmp[n++] = mags[b];
    const arr = medTmp.subarray(0, n);
    arr.sort();
    return arr[n >> 1] + 1e-9;
  }

  // Peak search in [f1, f2] Hz: returns { hz, mag, snr } or null (must be an interior local max).
  // With `target` given, the true local maximum nearest to target (among those at least 30 % of
  // the strongest one in the window) is chosen instead of the plain maximum.
  function findPeak(f1, f2, binHz, floorHalfWidthHz, target) {
    const b1 = Math.max(2, Math.floor(f1 / binHz)), b2 = Math.min(mags.length - 3, Math.ceil(f2 / binHz));
    let best = -1, bm = 0;
    for (let b = b1; b <= b2; b++) if (mags[b] > bm) { bm = mags[b]; best = b; }
    if (best < 0) return null;
    if (target) {
      const tb = target / binHz;
      let nb = -1, nd = Infinity;
      for (let b = b1; b <= b2; b++) {
        const m = mags[b];
        if (m < 0.3 * bm || m <= mags[b - 1] || m < mags[b + 1]) continue;
        if (Math.abs(b - tb) < nd) { nd = Math.abs(b - tb); nb = b; }
      }
      if (nb < 0) return null;
      best = nb; bm = mags[nb];
    }
    // Reject if the maximum sits on the window edge and keeps rising outside (belongs to a neighbour).
    if ((best === b1 && mags[b1 - 1] > bm) || (best === b2 && mags[b2 + 1] > bm)) return null;
    const fb = interp(mags, best);
    const hz = fb * binHz;
    const w = Math.round(floorHalfWidthHz / binHz);
    const floor = localFloor(best - w, best + w);
    return { hz, mag: bm, snr: bm / floor };
  }

  // ---------------------------------------------------------------- strum analysis
  const MAX_K = 6;
  // Weight per (string, harmonic): partials that coincide (within 25 cents) with another
  // string's partial are down-weighted; they are still used when nothing better exists.
  const computeHarmWeights = () => STRINGSx.map((s, si) => {
    const out = [0];
    for (let k = 1; k <= MAX_K; k++) {
      const f = k * s.hz;
      let coll = false;
      STRINGSx.forEach((t, ti) => {
        if (ti === si) return;
        for (let j = 1; j <= 10; j++) if (Math.abs(1200 * Math.log2(f / (j * t.hz))) < 25) coll = true;
      });
      out.push(coll ? 0.15 : 1);
    }
    return out;
  });
  let harmWeights = computeHarmWeights();
  // Call after the string targets change (reference A, Drop D).
  function retune() { harmWeights = computeHarmWeights(); }

  const MIN_SNR = 6;           // peak must stand ~16 dB above the local median floor
  const ABS_MIN = 2e-4;        // absolute magnitude gate (~ -74 dBFS)

  function wmedian(vals, ws) {
    const idx = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]);
    let tot = 0; for (const w of ws) tot += w;
    let acc = 0;
    for (const i of idx) { acc += ws[i]; if (acc >= tot / 2) return vals[i]; }
    return vals[idx[idx.length - 1]];
  }

  // Weighted mean of the f0 estimates within 4 cents of their weighted median.
  function robustMean(fs, ws) {
    const med = wmedian(fs, ws);
    let sw = 0, swf = 0;
    for (let i = 0; i < fs.length; i++) {
      if (Math.abs(1200 * Math.log2(fs[i] / med)) > 4) continue;
      sw += ws[i]; swf += ws[i] * fs[i];
    }
    return sw > 0 ? swf / sw : med;
  }

  function analyzeWithSpectrum(sp) {
    const binHz = sp.binHz;
    const nS = STRINGSx.length;
    const r2 = 18 / 1200;
    // Pass 1: coarse estimate per string by a harmonic-sum search over +-80 cents in
    // half-cent steps: score = sum_k w_k * sqrt(mag at k*f0). A neighbour's partial lines up
    // with only one harmonic, the string's own series with all of them. Harmonics that
    // nominally coincide with another string's partial get a low weight.
    const coarse = new Array(nS).fill(null);
    for (let si = 0; si < nS; si++) {
      const s = STRINGSx[si], hw = harmWeights[si];
      let bestC = 0, bestScore = 0;
      for (let c = -160; c <= 160; c++) {
        const f0 = s.hz * Math.pow(2, c / 2400);
        let score = 0;
        for (let k = 1; k <= MAX_K; k++) {
          const b = Math.round(k * f0 / binHz);
          if (b + 1 >= mags.length || k * f0 > 1800) break;
          const m = Math.max(mags[b - 1], mags[b], mags[b + 1]);
          score += hw[k] * Math.sqrt(m);
        }
        if (score > bestScore) { bestScore = score; bestC = c; }
      }
      coarse[si] = s.hz * Math.pow(2, bestC / 2400);
    }
    // Pass 2 (twice): refine each harmonic in a narrow window around k*f0. A harmonic is
    // "clean" if no other string's partial (from the current estimates) lies within the
    // resolution of the analysis window; only clean harmonics are used when there are any.
    const sepHz = 2.2 / sp.seconds;
    let cur = coarse.slice();
    const energy = new Array(nS).fill(0);
    const nClean = new Array(nS).fill(0);
    for (let iter = 0; iter < 2; iter++) {
      const next = cur.slice();
      for (let si = 0; si < nS; si++) {
        const f0 = cur[si];
        if (f0 == null) continue;
        const fC = [], wC = [], fD = [], wD = [];
        let e = 0;
        for (let k = 1; k <= MAX_K; k++) {
          const fc = k * f0;
          if (fc * 1.02 > 1800) break;
          const p = findPeak(fc * Math.pow(2, -r2), fc * Math.pow(2, r2), binHz, 15, fc);
          if (!p || p.snr < MIN_SNR || p.mag < ABS_MIN) continue;
          let clean = true;
          for (let ti = 0; ti < nS && clean; ti++) {
            if (ti === si || cur[ti] == null) continue;
            const j = Math.round(fc / cur[ti]);
            if (j >= 1 && j <= 12 && Math.abs(fc - j * cur[ti]) < sepHz) clean = false;
          }
          // Higher harmonics resolve frequency better, but real strings are slightly
          // inharmonic (upper partials run sharp): weight grows linearly with k, capped at 4.
          const w = Math.min(k, 4) * Math.min(1, Math.log10(p.snr) - 0.5);
          if (clean) { fC.push(p.hz / k); wC.push(w); } else { fD.push(p.hz / k); wD.push(w); }
          e += p.mag * p.mag;
        }
        nClean[si] = fC.length;
        if (fC.length) next[si] = robustMean(fC, wC);
        else if (fD.length) next[si] = robustMean(fD, wD);
        else next[si] = null;   // no partial stands above the noise: string not sounding
        energy[si] = Math.sqrt(e);
      }
      cur = next;
    }
    let maxE = 0;
    for (const e of energy) maxE = Math.max(maxE, e);
    return STRINGSx.map((s, si) => {
      const hz = cur[si];
      const level = maxE > 0 ? Math.min(1, energy[si] / maxE) : 0;
      // A string whose only evidence is partials shared with other strings is reported only
      // if it is reasonably loud.
      const present = hz != null && (nClean[si] > 0 ? level >= 0.02 : level >= 0.4);
      return {
        name: s.name, label: s.label, num: s.num, targetHz: s.hz,
        hz: present ? hz : null, cents: present ? 1200 * Math.log2(hz / s.hz) : null,
        level: present ? level : 0, present,
      };
    });
  }

  function emptyStrum() {
    return STRINGSx.map(s => ({ name: s.name, label: s.label, num: s.num, targetHz: s.hz, hz: null, cents: null, level: 0, present: false }));
  }

  function analyzeStrum(samples, sampleRate) {
    const sp = spectrum(samples, sampleRate);
    if (!sp) return emptyStrum();
    return analyzeWithSpectrum(sp);
  }

  // ---------------------------------------------------------------- chord detection
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'];
  const CHORDS = [
    { name: 'Em', root: 4, pcs: [4, 7, 11] },
    { name: 'G', root: 7, pcs: [7, 11, 2] },
    { name: 'D', root: 2, pcs: [2, 6, 9] },
    { name: 'C', root: 0, pcs: [0, 4, 7] },
    { name: 'A', root: 9, pcs: [9, 1, 4] },
    { name: 'Am', root: 9, pcs: [9, 0, 4] },
    { name: 'E', root: 4, pcs: [4, 8, 11] },
    { name: 'Dm', root: 2, pcs: [2, 5, 9] },
    { name: 'F', root: 5, pcs: [5, 9, 0] },
    { name: 'H7', root: 11, pcs: [11, 3, 6, 9] },
  ];

  function pickPeaks(binHz, fLo, fHi, maxPeaks) {
    const b1 = Math.max(3, Math.floor(fLo / binHz)), b2 = Math.min(mags.length - 4, Math.ceil(fHi / binHz));
    let gmax = 0;
    for (let b = b1; b <= b2; b++) if (mags[b] > gmax) gmax = mags[b];
    if (gmax < ABS_MIN * 2) return [];
    const thr = gmax * 0.01;    // -40 dB below the strongest peak
    // Minimum spacing between peaks ~ the main-lobe half width of the analysis window.
    const guard = Math.max(2, Math.round(1.0 / binHz));
    const peaks = [];
    for (let b = b1; b <= b2; b++) {
      const m = mags[b];
      if (m < thr || m < mags[b - 1] || m < mags[b + 1]) continue;
      let isMax = true;
      for (let j = b - guard; j <= b + guard; j++) if (mags[j] > m) { isMax = false; break; }
      if (!isMax) continue;
      const w = Math.round(20 / binHz);
      const floor = localFloor(b - w, b + w);
      if (m / floor < MIN_SNR) continue;
      peaks.push({ hz: interp(mags, b) * binHz, mag: m });
    }
    peaks.sort((a, b) => b.mag - a.mag);
    if (peaks.length > maxPeaks) peaks.length = maxPeaks;
    peaks.sort((a, b) => a.hz - b.hz);
    return peaks;
  }

  function detectChord(samples, sampleRate) {
    const sp = spectrum(samples, sampleRate);
    if (!sp) return null;
    const peaks = pickPeaks(sp.binHz, 70, 1200, 40);
    if (peaks.length < 2) return null;
    // Mark peaks that are explained as a harmonic (n = 2..16) of a lower, reasonably strong peak.
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      p.harm = 0; // 0 = fundamental
      p.midi = 69 + 12 * Math.log2(p.hz / ((typeof TUNING !== 'undefined') ? TUNING.a4 : 440));
      p.pc = ((Math.round(p.midi) % 12) + 12) % 12;
      for (let j = 0; j < i && !p.harm; j++) {
        const q = peaks[j];
        if (q.harm || q.mag < p.mag * 0.05) continue;
        const r = p.hz / q.hz;
        const n = Math.round(r);
        // Tolerance grows with n: string partials run slightly sharp (inharmonicity).
        if (n >= 2 && n <= 16 && Math.abs(1200 * Math.log2(r / n)) < 12 + n) p.harm = n;
      }
    }
    const chroma = new Float64Array(12);
    let total = 0;
    for (const p of peaks) {
      let w = Math.sqrt(p.mag);
      // Octave harmonics keep their pitch class; other harmonics (fifths, the major-third
      // 5th partial, the flat-seventh 7th partial) would add false chord tones.
      if (p.harm === 2 || p.harm === 4 || p.harm === 8) w *= 0.5;
      else if (p.harm) w *= 0.08;
      chroma[p.pc] += w;
      total += w;
    }
    if (total <= 0) return null;
    let cmax = 0;
    for (let i = 0; i < 12; i++) { chroma[i] /= total; cmax = Math.max(cmax, chroma[i]); }

    // Bass: lowest fundamental peak that is reasonably strong.
    let strongest = 0;
    for (const p of peaks) strongest = Math.max(strongest, p.mag);
    let bassPc = -1;
    for (const p of peaks) if (!p.harm && p.mag > strongest * 0.1) { bassPc = p.pc; break; }

    let best = null;
    for (const c of CHORDS) {
      let inS = 0, minTone = 1;
      for (const pc of c.pcs) { inS += chroma[pc]; minTone = Math.min(minTone, chroma[pc] / cmax); }
      let score = inS - (1 - inS) * 1.0;
      if (minTone < 0.04) score -= 0.5;          // a chord tone is missing
      else if (minTone < 0.15) score -= 0.15;
      if (bassPc === c.root) score += 0.12;
      else if (c.pcs.indexOf(bassPc) < 0) score -= 0.1;
      if (c.pcs.length > 3) score -= 0.05;      // prefer triads when ambiguous
      if (!best || score > best.score) best = { c, score };
    }
    if (!best || best.score < 0.2) return null;
    const c = best.c;
    const fund = peaks.filter(p => !p.harm && c.pcs.indexOf(p.pc) >= 0 && p.mag > strongest * 0.03);
    // A chord needs at least three of its tones sounding as fundamentals (not just partials
    // of a single note).
    const fundPcs = new Set(fund.map(p => p.pc));
    if (fundPcs.size < 3) return null;
    const hzs = fund.map(p => p.hz).sort((a, b) => a - b);
    return {
      name: c.name,
      notes: c.pcs.map(pc => NOTE_NAMES[pc]),
      pcs: c.pcs.slice(),
      hzs,
      score: Math.max(0, Math.min(1, best.score)),
    };
  }

  // ---------------------------------------------------------------- beat detection
  const ENV_NFFT = 8192;
  const envRe = new Float64Array(ENV_NFFT);
  const envIm = new Float64Array(ENV_NFFT);
  const BEAT_MIN = 0.3, BEAT_MAX = 15, SPEC_MAX_HZ = 20;

  function analyzeBeat(samples, sampleRate) {
    const envRate = 200;
    const D = Math.max(1, Math.round(sampleRate / envRate));
    const rate = sampleRate / D;
    const maxRaw = Math.min(samples.length, Math.round(6 * sampleRate));
    const start = samples.length - maxRaw;
    const n = Math.floor(maxRaw / D);
    const binHz = rate / ENV_NFFT;
    const nSpec = Math.ceil(SPEC_MAX_HZ / binHz) + 1;
    const empty = { hz: null, strength: 0, envSpectrum: new Float32Array(nSpec), binHz, envelope: new Float32Array(0), envRate: rate };
    if (n < rate * 1.0) return empty;

    // Power envelope: 2-pole low-pass (~500 Hz) to favour the fundamentals, square,
    // block-average to `rate`, then a light 3-tap smoothing.
    const a = 1 - Math.exp(-2 * Math.PI * 500 / sampleRate);
    let y1 = 0, y2 = 0;
    const env = new Float32Array(n);
    let p0 = start + maxRaw - n * D;
    // Warm up the filter on a few ms before the first block.
    for (let i = Math.max(0, p0 - 480); i < p0; i++) { y1 += a * (samples[i] - y1); y2 += a * (y1 - y2); }
    for (let i = 0; i < n; i++) {
      let acc = 0;
      for (let j = 0; j < D; j++) {
        y1 += a * (samples[p0 + j] - y1);
        y2 += a * (y1 - y2);
        acc += y2 * y2;
      }
      env[i] = acc / D;
      p0 += D;
    }
    let emax = 0;
    for (let i = 0; i < n; i++) emax = Math.max(emax, env[i]);
    if (emax < 1e-9) return empty;

    // Detrend the exponential decay: least-squares line on log power, then divide.
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    const eps = emax * 1e-4;
    for (let i = 0; i < n; i++) {
      const x = i / rate, yv = Math.log(env[i] + eps);
      sx += x; sy += yv; sxx += x * x; sxy += x * yv;
    }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const icpt = (sy - slope * sx) / n;
    const hw = getHannLocal(n);
    let mean = 0;
    const norm = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const trend = Math.exp(icpt + slope * i / rate);
      norm[i] = Math.min(env[i] / trend, 20);   // clamp attack transients
      mean += norm[i];
    }
    mean /= n;
    for (let i = 0; i < ENV_NFFT; i++) { envRe[i] = 0; envIm[i] = 0; }
    for (let i = 0; i < n && i < ENV_NFFT; i++) envRe[i] = (norm[i] - mean) * hw.w[i];
    DSPx.fft(envRe, envIm);
    const envSpectrum = new Float32Array(nSpec);
    const scale = 2 / (hw.sum * mean);           // amplitude relative to the mean envelope
    for (let k = 0; k < nSpec; k++) envSpectrum[k] = Math.sqrt(envRe[k] * envRe[k] + envIm[k] * envIm[k]) * scale;

    // Peak in the beat range.
    const k1 = Math.ceil(BEAT_MIN / binHz), k2 = Math.floor(BEAT_MAX / binHz);
    let bk = -1, bm = 0;
    for (let k = k1; k <= k2 && k < nSpec - 1; k++) {
      if (envSpectrum[k] > bm && envSpectrum[k] >= envSpectrum[k - 1] && envSpectrum[k] >= envSpectrum[k + 1]) { bm = envSpectrum[k]; bk = k; }
    }
    // Median of the band as a noise reference.
    const band = Array.from(envSpectrum.subarray(k1, Math.min(k2, nSpec)));
    band.sort((x, y) => x - y);
    const med = band[band.length >> 1] + 1e-9;

    // Prefer the sub-harmonic if the strongest peak is actually 2x the beat rate.
    if (bk > 0) {
      const half = bk / 2;
      const hk1 = Math.max(k1, Math.floor(half - 3)), hk2 = Math.ceil(half + 3);
      let hb = -1, hm = 0;
      for (let k = hk1; k <= hk2; k++) if (envSpectrum[k] > hm && envSpectrum[k] >= envSpectrum[k - 1] && envSpectrum[k] >= envSpectrum[k + 1]) { hm = envSpectrum[k]; hb = k; }
      if (hb > 0 && hm > 0.4 * bm && hm / med > 6) { bk = hb; bm = hm; }
    }
    const envelope = new Float32Array(n);
    for (let i = 0; i < n; i++) envelope[i] = env[i] / emax;
    if (bk < 0) return { hz: null, strength: 0, envSpectrum, binHz, envelope, envRate: rate };

    const fb = interp(envSpectrum, bk);
    const hz = fb * binHz;
    // bm ~ modulation depth of the normalised power envelope (1 + m cos).
    const ratio = bm / med;
    const depth = bm;
    let strength = Math.min(1, depth / 0.5) * Math.min(1, Math.max(0, (ratio - 4) / 8));
    // At least ~1.5 beat periods must fit in the window to call it a beat.
    const ok = strength > 0.15 && hz * (n / rate) >= 1.5;
    return { hz: ok ? hz : null, strength: ok ? strength : Math.min(strength, 0.15), envSpectrum, binHz, envelope, envRate: rate };
  }

  const hannLocal = {};
  function getHannLocal(n) {
    if (hannLocal.n === n) return hannLocal;
    const w = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / n); sum += w[i]; }
    hannLocal.n = n; hannLocal.w = w; hannLocal.sum = sum;
    return hannLocal;
  }

  const POLY = { retune, analyzeStrum, detectChord, analyzeBeat, NOTE_NAMES, CHORDS: CHORDS.map(c => c.name),
  };
  root.POLY = POLY;
  if (typeof module !== 'undefined' && module.exports) module.exports = POLY;
})(typeof window !== 'undefined' ? window : globalThis);
