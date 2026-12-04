// Signal processing: decimation, FFT, single-pitch (NSDF + harmonic refinement), multi-pitch,
// envelope (beat) spectrum and chord matching. No dependencies.
'use strict';

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

function cents(f, ref) { return 1200 * Math.log2(f / ref); }

function createAnalyzer(sampleRate) {
  const D = Math.max(1, Math.round(sampleRate / 6000));
  const fs = sampleRate / D, N = 4096, NF = 16384, T = 12 * D + 1;
  const h = new Float64Array(T);
  const fc = 0.42 / D;
  let hs = 0;
  for (let k = 0; k < T; k++) {
    const m = k - (T - 1) / 2;
    const s = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
    h[k] = s * (0.54 - 0.46 * Math.cos(2 * Math.PI * k / (T - 1)));
    hs += h[k];
  }
  for (let k = 0; k < T; k++) h[k] /= hs;
  const need = N * D + T;
  const dec = new Float64Array(N), re = new Float64Array(NF), im = new Float64Array(NF);
  const mag = new Float32Array(NF / 2), hann = new Float64Array(N);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const binHz = fs / NF;
  const W = 2048, maxLag = Math.ceil(fs / 60) + 2, minLag = Math.floor(fs / 420);
  const nsdf = new Float64Array(maxLag + 2);
  const medBuf = new Float32Array(512);

  function analyze(x) {
    let mean = 0;
    for (let i = 0; i < N; i++) {
      let acc = 0; const o = i * D;
      for (let k = 0; k < T; k++) acc += h[k] * x[o + k];
      dec[i] = acc; mean += acc;
    }
    mean /= N;
    let pw = 0;
    for (let i = 0; i < N; i++) { dec[i] -= mean; }
    for (let i = N - W; i < N; i++) pw += dec[i] * dec[i];
    const rms = Math.sqrt(pw / W);

    // --- NSDF (McLeod) on the newest W samples
    const s0 = N - W;
    for (let tau = 0; tau <= maxLag + 1; tau++) {
      let acf = 0, m = 0;
      for (let i = s0, e = N - tau; i < e; i++) { const a = dec[i], b = dec[i + tau]; acf += a * b; m += a * a + b * b; }
      nsdf[tau] = m > 0 ? 2 * acf / m : 0;
    }
    let t = 1;
    while (t <= maxLag && nsdf[t] > 0) t++;
    let best = 0;
    const cand = [];
    for (t = Math.max(t, minLag); t <= maxLag; t++) {
      if (nsdf[t] > nsdf[t - 1] && nsdf[t] >= nsdf[t + 1] && nsdf[t] > 0.3) { cand.push(t); if (nsdf[t] > best) best = nsdf[t]; }
    }
    let f0 = 0, clarity = 0;
    for (const c of cand) {
      if (nsdf[c] >= 0.9 * best) {
        const a = nsdf[c - 1], b = nsdf[c], d = nsdf[c + 1], den = a - 2 * b + d;
        const off = den !== 0 ? 0.5 * (a - d) / den : 0;
        f0 = fs / (c + off); clarity = b;
        break;
      }
    }

    // --- Zero-padded Hann spectrum
    for (let i = 0; i < N; i++) { re[i] = dec[i] * hann[i]; im[i] = 0; }
    for (let i = N; i < NF; i++) { re[i] = 0; im[i] = 0; }
    fftInPlace(re, im);
    const sc = 4 / N;
    for (let k = 0; k < NF / 2; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * sc;
    const k0 = Math.floor(60 / binHz), k1 = Math.min(NF / 2 - 2, Math.ceil(1500 / binHz));
    let maxMag = 0, mi = 0;
    for (let k = k0; k <= k1; k++) { if (mag[k] > maxMag) maxMag = mag[k]; }
    const step = Math.max(1, Math.floor((k1 - k0) / 512));
    for (let k = k0; k <= k1 && mi < 512; k += step) medBuf[mi++] = mag[k];
    const med = Array.prototype.slice.call(medBuf, 0, mi).sort((a, b) => a - b)[mi >> 1] || 1e-12;
    const thr = Math.max(0.04 * maxMag, 5 * med);
    const peaks = [];
    for (let k = k0 + 1; k < k1; k++) {
      if (mag[k] > thr && mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
        const a = Math.log(mag[k - 1] + 1e-20), b = Math.log(mag[k]), d = Math.log(mag[k + 1] + 1e-20);
        const den = a - 2 * b + d, off = den !== 0 ? 0.5 * (a - d) / den : 0;
        peaks.push({ f: (k + off) * binHz, mag: mag[k] });
      }
    }
    const prominence = maxMag / med;
    let maxPeak = 0;
    for (const p of peaks) if (p.mag > maxPeak) maxPeak = p.mag;
    // maxPeak test: a click or onset gives a sloping skirt with ripples, not real spectral lines
    const active = rms > 0.0008 && prominence > 12 && peaks.length > 0 && maxPeak >= 0.5 * maxMag;

    // --- refine single pitch with the first harmonics of the spectrum
    let mono = false;
    if (f0 > 0 && clarity > 0.5) {
      for (let pass = 0; pass < 2; pass++) {
        let sw = 0, sf = 0;
        for (let hh = 1; hh <= 3; hh++) {
          let bp = null;
          for (const p of peaks) if (Math.abs(cents(p.f, hh * f0)) < 45 && (!bp || p.mag > bp.mag)) bp = p;
          if (bp) { sw += bp.mag; sf += bp.mag * bp.f / hh; }
        }
        if (sw > 0) f0 = sf / sw;
      }
      mono = clarity > 0.6;
      for (const p of peaks) {
        if (p.mag < 0.12 * maxMag) continue;
        const hh = Math.max(1, Math.round(p.f / f0));
        if (Math.abs(cents(p.f, hh * f0)) > 35) { mono = false; break; }
      }
    }

    // --- multi pitch: peaks that are not explained as harmonics of a lower accepted pitch
    let pitches = [];
    if (active) {
      if (mono) pitches = [{ f: f0, mag: maxMag }];
      else {
        for (const p of peaks) {
          if (p.f < 70 || p.f > 1000 || p.mag < 0.06 * maxMag) continue;
          let harm = false;
          for (const q of pitches) {
            const hh = Math.round(p.f / q.f);
            const dc = Math.abs(cents(p.f, hh * q.f));
            if (hh >= 2 && ((dc < 7 && p.mag < 1.2 * q.mag) || (dc < 20 && p.mag < 0.3 * q.mag))) { harm = true; break; }
          }
          if (!harm) pitches.push({ f: p.f, mag: p.mag });
          if (pitches.length >= 8) break;
        }
      }
    }
    return { rms, f0, clarity, mono, active, peaks, pitches, mag, binHz, fs, maxMag, prominence };
  }
  return { need, analyze, binHz, fs };
}

// Envelope spectrum: env = short-time power sampled at `rate` Hz (newest last).
// Returns beat frequency (0 when none) and the modulation-depth spectrum for display.
function beatFromEnvelope(env, rate) {
  const FMIN = 0.3, FMAX = 12, DF = 0.02, NFQ = Math.round((FMAX - FMIN) / DF) + 1;
  const spec = new Float32Array(NFQ);
  const out = { hz: 0, depth: 0, spec, fmin: FMIN, df: DF };
  let n = Math.min(env.length, Math.round(5 * rate));
  let start = env.length - n;
  for (let i = env.length - 1; i > start + 3; i--) {
    if (env[i] > 4 * env[i - 3] + 1e-9) { start = i + Math.round(0.12 * rate); break; }
  }
  n = env.length - start;
  if (n < 1.5 * rate) return out;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, mp = 0;
  for (let i = 0; i < n; i++) {
    const y = Math.log(env[start + i] + 1e-12);
    sx += i; sy += y; sxx += i * i; sxy += i * y; mp += env[start + i];
  }
  if (mp / n < 1e-6) return out;
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
  const r = new Float64Array(n);
  let ws = 0, rm = 0;
  for (let i = 0; i < n; i++) { r[i] = env[start + i] / Math.exp(a + b * i) - 1; rm += r[i]; }
  rm /= n;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
    r[i] = (r[i] - rm) * w; ws += w;
  }
  let mx = 0;
  for (let q = 0; q < NFQ; q++) {
    const w0 = 2 * Math.PI * (FMIN + q * DF) / rate;
    const c = Math.cos(w0), s = Math.sin(w0);
    let cr = 1, ci = 0, ar = 0, ai = 0;
    for (let i = 0; i < n; i++) {
      ar += r[i] * cr; ai += r[i] * ci;
      const tt = cr * c - ci * s; ci = cr * s + ci * c; cr = tt;
    }
    spec[q] = 2 * Math.sqrt(ar * ar + ai * ai) / ws;
    if (spec[q] > mx) mx = spec[q];
  }
  const sorted = Array.prototype.slice.call(spec).sort((p, q) => p - q);
  const med = sorted[NFQ >> 1];
  if (mx < 0.15 || mx < 4 * med) return out;
  for (let q = 1; q < NFQ - 1; q++) {
    if (spec[q] >= 0.6 * mx && spec[q] > spec[q - 1] && spec[q] >= spec[q + 1]) {
      const den = spec[q - 1] - 2 * spec[q] + spec[q + 1];
      const off = den !== 0 ? 0.5 * (spec[q - 1] - spec[q + 1]) / den : 0;
      out.hz = FMIN + (q + off) * DF; out.depth = spec[q];
      break;
    }
  }
  return out;
}

// Glass clink detector on the full-rate signal: a sudden, narrow, ringing line above the guitar band.
// feed(x, timeMs) takes the newest samples (length >= 2048) and returns the ring frequency in Hz when a clink is confirmed, else 0.
function createClinkDetector(sampleRate) {
  const N = 2048, re = new Float64Array(N), im = new Float64Array(N), hann = new Float64Array(N), mg = new Float32Array(N / 2);
  for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const bw = sampleRate / N, kLo0 = Math.ceil(60 / bw), kLo1 = Math.floor(1500 / bw);
  const kHi0 = Math.ceil(1800 / bw), kHi1 = Math.min(N / 2 - 2, Math.floor(12000 / bw));
  let lastK = -9, runStart = 0, lastFire = -1e9, prevHigh = 0, onsetT = -1e9, quiet = 1e-9;
  function feed(x, t) {
    const o = x.length - N;
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * hann[i]; im[i] = 0; }
    fftInPlace(re, im);
    let low = 0, high = 0, pk = 0, pm = 0;
    for (let k = kLo0; k <= kHi1; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * 4 / N; mg[k] = m;
      if (k <= kLo1) low += m * m;
      else if (k >= kHi0) { high += m * m; if (m > pm) { pm = m; pk = k; } }
    }
    const sorted = Array.prototype.slice.call(mg, kHi0, kHi1 + 1).sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1] + 1e-12;
    if (high > 8 * prevHigh + 1e-9 && high > 30 * quiet) onsetT = t;   // sharp attack in the high band
    quiet += 0.02 * (Math.min(high, 50 * quiet) - quiet);
    prevHigh = 0.5 * prevHigh + 0.5 * high;
    const ringing = pm > 0.002 && pm > 25 * med && high > 0.5 * low;
    if (!ringing || Math.abs(pk - lastK) > 2) runStart = t;
    lastK = ringing ? pk : -9;
    if (ringing && t - runStart >= 80 && t - onsetT < 500 && t - lastFire > 1200) {
      lastFire = t;
      const a = Math.log(mg[pk - 1] + 1e-20), b = Math.log(mg[pk]), d = Math.log(mg[pk + 1] + 1e-20), den = a - 2 * b + d;
      return (pk + (den !== 0 ? 0.5 * (a - d) / den : 0)) * bw;
    }
    return 0;
  }
  return { feed };
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H']; // Finnish: B = Bb, H = B
const CHORD_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
let REF_A4 = 440;
function setRefA(hz) { REF_A4 = hz; }
function pitchClass(f) { return ((Math.round(12 * Math.log2(f / REF_A4)) + 69) % 12 + 12) % 12; }

// pitches: [{f, mag}] sorted by frequency. Returns {name, root, tones:[pc,pc,pc]} or null.
function detectChord(pitches) {
  if (pitches.length < 3) return null;
  const chroma = new Float64Array(12);
  let total = 0, mx = 0;
  for (const p of pitches) if (p.mag > mx) mx = p.mag;
  for (const p of pitches) { const w = Math.sqrt(p.mag / mx); chroma[pitchClass(p.f)] += w; total += w; }
  const lowPc = pitchClass(pitches[0].f);
  let best = null;
  for (let root = 0; root < 12; root++) {
    for (const [suffix, iv] of [['', [0, 4, 7]], ['m', [0, 3, 7]]]) {
      const tones = iv.map(v => (root + v) % 12);
      if (!tones.every(t => chroma[t] > 0)) continue;
      let inS = 0;
      for (const t of tones) inS += chroma[t];
      const score = inS - (total - inS) + (root === lowPc ? 0.3 * total : 0);
      if (!best || score > best.score) best = { name: CHORD_NAMES[root] + suffix, root, tones, score };
    }
  }
  if (!best) return null;
  let inW = 0;
  for (const t of best.tones) inW += chroma[t];
  return (total - inW) < 0.12 * total ? best : null;
}

if (typeof module !== 'undefined') module.exports = { createClinkDetector, createAnalyzer, beatFromEnvelope, detectChord, pitchClass, cents, NOTE_NAMES };
