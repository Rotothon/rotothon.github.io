// dsp.js - core signal processing for the tuner (written from scratch, no libraries).
// Exposes a global `DSP` object (classic script) and module.exports for node tests.
//
//   DSP.fft(re, im)                    in-place radix-2 complex FFT
//   DSP.magSpectrum(samples, fftSize)  Hann-windowed linear magnitude spectrum (fftSize/2 bins)
//   DSP.detectPitch(samples, sr)       { hz, clarity, rms } or null (McLeod NSDF + harmonic refinement)
//   DSP.peakInterp(mags, bin)          fractional peak bin (parabola on log magnitude)

const DSP = (function () {
  'use strict';

  // ---------------------------------------------------------------- FFT

  const fftTables = {}; // size -> { rev: Uint32Array, cos: Float64Array, sin: Float64Array }

  function getTables(n) {
    let t = fftTables[n];
    if (t) return t;
    const bits = Math.round(Math.log2(n));
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    const half = n >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let i = 0; i < half; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    t = { rev, cos, sin };
    fftTables[n] = t;
    return t;
  }

  // Forward transform, X[k] = sum x[n] e^{-2 pi i k n / N}. Length must be a power of two.
  function fft(re, im) {
    const n = re.length;
    if (n < 2) return;
    if ((n & (n - 1)) !== 0) throw new Error('DSP.fft: length must be a power of two');
    const { rev, cos, sin } = getTables(n);
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
        tmp = im[i]; im[i] = im[j]; im[j] = tmp;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const halfSize = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, t = 0; k < halfSize; k++, t += step) {
          const a = start + k;
          const b = a + halfSize;
          const wr = cos[t], wi = sin[t];
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  // Reusable work buffers keyed by size, to avoid garbage per frame.
  const bufCache = {};
  function buf(name, n, Type) {
    const key = name + n;
    let b = bufCache[key];
    if (!b) { b = new (Type || Float64Array)(n); bufCache[key] = b; }
    return b;
  }

  function nextPow2(n) { let p = 1; while (p < n) p <<= 1; return p; }

  // ---------------------------------------------------------------- spectrum

  // Windowed (Hann, DC removed) spectrum of the last `len` samples, zero-padded to fftSize.
  // Leaves the complex result in the returned { re, im } work buffers.
  function windowedFFT(samples, start, len, fftSize) {
    const re = buf('sre', fftSize);
    const im = buf('sim', fftSize);
    let mean = 0;
    for (let i = 0; i < len; i++) mean += samples[start + i];
    mean /= len;
    const w = 2 * Math.PI / len;
    for (let i = 0; i < len; i++) {
      re[i] = (samples[start + i] - mean) * (0.5 - 0.5 * Math.cos(w * (i + 0.5)));
      im[i] = 0;
    }
    for (let i = len; i < fftSize; i++) { re[i] = 0; im[i] = 0; }
    fft(re, im);
    return { re, im };
  }

  function magSpectrum(samples, fftSize) {
    const len = Math.min(samples.length, fftSize);
    const start = samples.length - len;
    const { re, im } = windowedFFT(samples, start, len, fftSize);
    const half = fftSize >> 1;
    const out = buf('mag', half, Float32Array);
    // Hann coherent gain is 0.5, sine amplitude A gives |X| = A * len/2 * 0.5.
    const scale = 4 / len;
    for (let k = 0; k < half; k++) out[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * scale;
    return out;
  }

  // Parabolic interpolation on log magnitude around a local maximum. Returns fractional bin.
  function peakInterp(mags, bin) {
    if (bin <= 0 || bin >= mags.length - 1) return bin;
    const eps = 1e-20;
    const a = Math.log(mags[bin - 1] + eps);
    const b = Math.log(mags[bin] + eps);
    const c = Math.log(mags[bin + 1] + eps);
    const d = a - 2 * b + c;
    if (d >= 0) return bin;
    let p = 0.5 * (a - c) / d;
    if (p > 0.5) p = 0.5; else if (p < -0.5) p = -0.5;
    return bin + p;
  }

  // ---------------------------------------------------------------- pitch

  const MIN_HZ = 60;
  const MAX_HZ = 2500;
  const MIN_RMS = 0.003;
  const MIN_CLARITY = 0.6;
  const KEY_K = 0.9;
  const options = { refine: true }; // tunable from outside (tests)

  // McLeod normalised square difference function, computed via FFT autocorrelation.
  // Writes nsdf[0..maxLag] into a work buffer and returns it.
  function computeNSDF(x, start, n, maxLag) {
    const size = nextPow2(2 * n);
    const re = buf('are', size);
    const im = buf('aim', size);
    let mean = 0;
    for (let i = 0; i < n; i++) mean += x[start + i];
    mean /= n;
    const xs = buf('xs', n);
    for (let i = 0; i < n; i++) { const v = x[start + i] - mean; xs[i] = v; re[i] = v; im[i] = 0; }
    for (let i = n; i < size; i++) { re[i] = 0; im[i] = 0; }
    fft(re, im);
    for (let i = 0; i < size; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    // Inverse via forward FFT of a real-even power spectrum (result is real and symmetric).
    fft(re, im);
    const inv = 1 / size;
    const nsdf = buf('nsdf', maxLag + 2);
    let m = 2 * re[0] * inv; // sum x^2 + x^2 at lag 0
    for (let tau = 0; tau <= maxLag + 1; tau++) {
      if (tau > 0) m -= xs[tau - 1] * xs[tau - 1] + xs[n - tau] * xs[n - tau];
      const r = re[tau] * inv;
      nsdf[tau] = m > 1e-12 ? (2 * r) / m : 0;
    }
    return nsdf;
  }

  function parabolaVertex(y0, y1, y2) {
    const d = y0 - 2 * y1 + y2;
    if (d >= 0) return { x: 0, y: y1 };
    const p = 0.5 * (y0 - y2) / d;
    return { x: p, y: y1 - 0.25 * (y0 - y2) * p };
  }

  // Refine f0 using interpolated harmonic peaks in a zero-padded Hann spectrum.
  // Harmonics 1..6 that are clearly present are combined, weighted by magnitude * harmonic number.
  function refineWithHarmonics(x, start, n, sampleRate, f0) {
    const fftSize = nextPow2(n) * 4;
    const { re, im } = windowedFFT(x, start, n, fftSize);
    const half = fftSize >> 1;
    const mag = buf('rmag', half);
    for (let k = 0; k < half; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
    const binHz = sampleRate / fftSize;
    let maxMag = 0;
    const peaks = [];
    for (let h = 1; h <= 6; h++) {
      const target = f0 * h / binHz;
      if (target >= half - 2) break;
      // search +-25 cents (at least +-2 bins) around expected harmonic
      const span = Math.max(2, Math.ceil(target * 0.0145));
      let best = -1, bestMag = 0;
      for (let k = Math.max(1, Math.floor(target - span)); k <= Math.min(half - 2, Math.ceil(target + span)); k++) {
        if (mag[k] > bestMag && mag[k] >= mag[k - 1] && mag[k] >= mag[k + 1]) { bestMag = mag[k]; best = k; }
      }
      if (best < 0) continue;
      peaks.push({ h, bin: peakInterp(mag, best), mag: bestMag });
      if (bestMag > maxMag) maxMag = bestMag;
    }
    // String partials are slightly sharp (stiffness): f_k ~= k * f1 * (1 + b * (k^2 - 1)).
    // Fit y_k = f_k / k = f1 + c * (k^2 - 1) by weighted least squares; the intercept is the
    // fundamental, so a weak or missing fundamental is still measured exactly.
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, nUsed = 0, kMin = 99, kMax = 0;
    for (const p of peaks) {
      if (p.mag < maxMag * 0.1) continue; // ignore weak / noisy partials
      const w = p.mag * p.h;
      const xk = p.h * p.h - 1;
      const yk = p.bin * binHz / p.h;
      sw += w; sx += w * xk; sy += w * yk; sxx += w * xk * xk; sxy += w * xk * yk;
      nUsed++; if (p.h < kMin) kMin = p.h; if (p.h > kMax) kMax = p.h;
    }
    if (sw <= 0) return f0;
    let f = sy / sw; // weighted mean (fallback)
    const det = sw * sxx - sx * sx;
    if (nUsed >= 2 && kMax > kMin && det > 1e-12 * sw * sxx) {
      const slope = (sw * sxy - sx * sy) / det;
      // only accept physically plausible (sharp, small) inharmonicity
      if (slope > 0 && slope < f * 1e-3) f = (sy - slope * sx) / sw;
    }
    // sanity: keep the time-domain estimate if refinement wandered off
    return Math.abs(1200 * Math.log2(f / f0)) < 30 ? f : f0;
  }

  function detectPitch(samples, sampleRate) {
    const n = samples.length;
    if (!n) return null;
    let sum = 0, mean = 0;
    for (let i = 0; i < n; i++) mean += samples[i];
    mean /= n;
    for (let i = 0; i < n; i++) { const v = samples[i] - mean; sum += v * v; }
    const rms = Math.sqrt(sum / n);
    if (rms < MIN_RMS) return null;

    const minLag = Math.max(2, Math.floor(sampleRate / MAX_HZ));
    const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / MIN_HZ));
    if (maxLag <= minLag + 2) return null;
    const nsdf = computeNSDF(samples, 0, n, maxLag);

    // Key maxima: highest point of each positive lobe after the first zero crossing.
    let tau = 1;
    while (tau < maxLag && nsdf[tau] > 0) tau++;
    const keys = [];
    let globalMax = 0;
    while (tau < maxLag) {
      while (tau < maxLag && nsdf[tau] <= 0) tau++;
      let best = -1, bestVal = -Infinity;
      while (tau < maxLag && nsdf[tau] > 0) {
        if (nsdf[tau] > bestVal) { bestVal = nsdf[tau]; best = tau; }
        tau++;
      }
      if (best > 0 && best >= minLag) {
        keys.push(best);
        if (bestVal > globalMax) globalMax = bestVal;
      }
    }
    if (!keys.length) return null;
    const threshold = KEY_K * globalMax;
    let pick = -1;
    for (const k of keys) if (nsdf[k] >= threshold) { pick = k; break; }
    if (pick < 0) return null;
    const v = parabolaVertex(nsdf[pick - 1], nsdf[pick], nsdf[pick + 1]);
    const clarity = Math.min(1, v.y);
    if (clarity < MIN_CLARITY) return null;
    const lag = pick + v.x;
    let hz = sampleRate / lag;
    if (hz < MIN_HZ * 0.97 || hz > MAX_HZ * 1.03) return null;
    if (options.refine) hz = refineWithHarmonics(samples, 0, n, sampleRate, hz);
    return { hz, clarity, rms };
  }

  return { fft, magSpectrum, detectPitch, peakInterp, options };
})();

if (typeof module !== 'undefined') module.exports = DSP;
