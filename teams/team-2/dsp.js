// Signal processing core. Pure maths: no DOM, no Web Audio, runs in the browser and in node (tools/check-dsp.js).
//
// Pipeline for one frame (the newest ~0.34 s of microphone samples):
//   1. low-pass + decimate to ~12 kHz (everything a guitar tuner needs is below 5 kHz)
//   2. period estimate in the time domain (cumulative mean normalised difference, threshold 0.12)
//      on the newest 100 ms: fast, and it works when the fundamental is weak (phone and laptop mics)
//   3. zero-padded FFT of the whole frame (Hann window): the spectrum that is drawn
//   4. refinement: the exact positions of partials 1..5 in that spectrum (parabolic interpolation on dB)
//      give the fundamental to a few hundredths of a hertz when the note is steady
// All frequencies are derived from the real sample rate that is passed in.

(function (root) {
  'use strict';

  function createFFT(n) {
    const levels = Math.round(Math.log2(n));
    if (1 << levels !== n) throw new Error('FFT size must be a power of two');
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < levels; b++) r |= ((i >>> b) & 1) << (levels - 1 - b);
      rev[i] = r;
    }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      cos[i] = Math.cos((2 * Math.PI * i) / n);
      sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    // In-place forward transform.
    return function fft(re, im) {
      for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) {
          let t = re[i]; re[i] = re[j]; re[j] = t;
          t = im[i]; im[i] = im[j]; im[j] = t;
        }
      }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const a = i + j, b = a + half;
            const tr = re[b] * cos[k] + im[b] * sin[k];
            const ti = im[b] * cos[k] - re[b] * sin[k];
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
    };
  }

  // Windowed-sinc low-pass (Hamming), cutoff as a fraction of the input sample rate, unity gain at DC.
  function lowpassTaps(numTaps, cutoff) {
    const h = new Float64Array(numTaps);
    const mid = (numTaps - 1) / 2;
    let sum = 0;
    for (let i = 0; i < numTaps; i++) {
      const x = i - mid;
      const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
      h[i] = sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (numTaps - 1)));
      sum += h[i];
    }
    for (let i = 0; i < numTaps; i++) h[i] /= sum;
    return h;
  }

  const DEFAULTS = {
    inputSize: 16384,     // samples per frame at the microphone rate
    targetRate: 12000,    // decimate to about this
    fftSize: 32768,       // zero-padded: ~0.37 Hz per bin
    minHz: 60,            // search range for the fundamental (low E is 82 Hz, slack for a loose string)
    maxHz: 700,
    periodWindowSec: 0.1, // integration time of the period estimate
    threshold: 0.12,      // first dip of the normalised difference below this is the period
    fallback: 0.3,        // no dip below the threshold: accept the global minimum if it is below this
    minRms: 0.0008,       // gate: quieter than this is silence (about -62 dBFS)
    inst: true,           // also measure the instantaneous frequency of every bin (one more FFT)
    maxPartial: 6,        // partials used for the refinement
  };

  function createAnalyzer(sampleRate, options) {
    const o = Object.assign({}, DEFAULTS, options);
    const D = Math.max(1, Math.round(sampleRate / o.targetRate));
    const sr = sampleRate / D;
    const taps = lowpassTaps(8 * D + 1, 0.5 / D);
    const numTaps = taps.length;
    const M = Math.floor((o.inputSize - numTaps) / D) + 1; // decimated frame length
    const N = o.fftSize;
    const binHz = sr / N;
    const fft = createFFT(N);
    const re = new Float64Array(N), im = new Float64Array(N), re2 = new Float64Array(N), im2 = new Float64Array(N);
    const x = new Float64Array(M);        // decimated frame
    const hp = new Float64Array(M);       // the same, high-passed, for the period estimate
    const hann = new Float64Array(M);
    let hannSum = 0;
    for (let i = 0; i < M - 1; i++) { hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (M - 2)); hannSum += hann[i]; }
    const db = new Float32Array(N / 2), instHz = new Float32Array(N / 2);
    const lobeDb = 10 * Math.log10(1.5 * N / M); // power summed over one Hann lobe, relative to its peak
    const floorBins = Math.max(8, Math.round(100 / binHz)), floorStep = Math.max(1, Math.floor(floorBins / 64));
    const floorDb = new Float32Array(Math.ceil(3000 / binHz / floorBins)), scratch = new Float32Array(floorBins);

    const tauMin = Math.max(2, Math.floor(sr / o.maxHz));
    const tauMax = Math.ceil(sr / o.minHz) + 2;
    const W = Math.min(Math.round(sr * o.periodWindowSec), M - tauMax - 1);
    const diff = new Float64Array(tauMax + 1);
    const cmnd = new Float64Array(tauMax + 1);
    const hpCoef = Math.exp((-2 * Math.PI * 40) / sr); // one-pole high-pass at 40 Hz: rumble and handling noise

    function decimate(input) {
      const off = input.length - o.inputSize;
      for (let m = 0; m < M; m++) {
        let acc = 0;
        const base = off + m * D;
        for (let t = 0; t < numTaps; t++) acc += taps[t] * input[base + t];
        x[m] = acc;
      }
    }

    // Periods of the newest W samples: the dips of the cumulative mean normalised difference (YIN, de Cheveigné
    // & Kawahara 2002). Returns {rms, dips: [{hz, depth}]}, deepest first; dips is empty at a pluck or in silence.
    function period() {
      let prevIn = x[0], prevOut = 0;
      for (let i = 0; i < M; i++) {
        prevOut = hpCoef * (prevOut + x[i] - prevIn);
        prevIn = x[i];
        hp[i] = prevOut;
      }
      const s = M - W - tauMax;
      let energy = 0;
      for (let j = 0; j < W; j++) energy += hp[s + j] * hp[s + j];
      const rms = Math.sqrt(energy / W);
      if (rms < o.minRms) return { rms, dips: [] };
      // A pluck that began inside the window: wait until the window is full of the note.
      const third = Math.floor(W / 3);
      let head = 0, tail = 0;
      for (let j = 0; j < third; j++) { head += hp[s + j] * hp[s + j]; tail += hp[s + W - 1 - j] * hp[s + W - 1 - j]; }
      if (head < 0.05 * tail) return { rms, dips: [] };

      let running = 0;
      cmnd[0] = 1;
      for (let tau = 1; tau <= tauMax; tau++) {
        let acc = 0;
        for (let j = 0; j < W; j++) {
          const d = hp[s + j] - hp[s + j + tau];
          acc += d * d;
        }
        diff[tau] = acc;
        running += acc;
        cmnd[tau] = running > 0 ? (acc * tau) / running : 1;
      }
      const dips = [];
      for (let t = tauMin + 1; t < tauMax - 1; t++) {
        const a = cmnd[t - 1], b = cmnd[t], c = cmnd[t + 1];
        if (b >= 0.7 || b > a || b >= c) continue;
        const denom = a - 2 * b + c;
        const shift = denom > 0 ? (0.5 * (a - c)) / denom : 0;
        dips.push({ hz: sr / (t + shift), depth: b });
      }
      dips.sort((p, q) => p.depth - q.depth);
      return { rms, dips: dips.slice(0, 5) };
    }

    // Spectrum of the frame, plus the instantaneous frequency of every bin: the phase advance between two
    // transforms one sample apart. For a steady partial every bin of its lobe reports the partial's exact
    // frequency, so the display can collapse the lobe into one sharp line ("reassigned" spectrum).
    function spectrum(start) {
      start = start || 0;
      const L = M - 1 - start;
      let mean = 0;
      for (let i = start; i < M; i++) mean += x[i];
      mean /= M - start;
      let wsum = 0;
      for (let i = 0; i < L; i++) {
        const w = start ? 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (L - 1)) : hann[i];
        wsum += w;
        re[i] = (x[start + i] - mean) * w; im[i] = 0; re2[i] = (x[start + i + 1] - mean) * w; im2[i] = 0;
      }
      for (let i = L; i < N; i++) { re[i] = 0; im[i] = 0; re2[i] = 0; im2[i] = 0; }
      fft(re, im);
      if (o.inst) fft(re2, im2);
      else for (let i = 0; i < N; i++) { re2[i] = re[i]; im2[i] = im[i]; }
      const scale = 2 / wsum; // a full-scale sine reads 0 dB
      const toHz = sr / (2 * Math.PI);
      for (let i = 0; i < N / 2; i++) {
        const mag = Math.sqrt(re2[i] * re2[i] + im2[i] * im2[i]) * scale;
        db[i] = 20 * Math.log10(mag + 1e-9);
        instHz[i] = Math.atan2(im2[i] * re[i] - re2[i] * im[i], re2[i] * re[i] + im2[i] * im[i]) * toHz;
      }
      // Noise floor per 100 Hz band: the median level (partials fill only a small part of a band, so the
      // median is the background). Everything downstream asks "how far above the floor", not "how loud".
      for (let b = 0; b < floorDb.length; b++) {
        let n = 0;
        for (let i = b * floorBins; i < (b + 1) * floorBins && i < N / 2; i += floorStep) scratch[n++] = db[i];
        const part = scratch.subarray(0, n);
        part.sort();
        floorDb[b] = part[n >> 1];
      }
    }
    const floorAt = hz => floorDb[Math.min(floorDb.length - 1, Math.max(0, Math.floor(hz / binHz / floorBins)))];

    // Interpolated spectral peak nearest to `hz`, searched within +-`cents`. Returns {hz, db} or null.
    function peakNear(hz, cents) {
      const r = Math.pow(2, cents / 1200);
      let lo = Math.floor(hz / r / binHz), hi = Math.ceil((hz * r) / binHz);
      if (hi - lo < 4) { lo -= 2; hi += 2; }
      if (lo < 1 || hi >= N / 2 - 1) return null;
      let best = lo;
      for (let i = lo; i <= hi; i++) if (db[i] > db[best]) best = i;
      if (best === lo || best === hi) return null; // not a peak inside the range, just a slope
      const a = db[best - 1], b = db[best], c = db[best + 1];
      const denom = a - 2 * b + c;
      const shift = denom < 0 ? (0.5 * (a - c)) / denom : 0;
      return { hz: (best + shift) * binHz, db: b - 0.25 * (a - c) * shift };
    }

    // Fundamental from the measured partials. A real string is stiff, so its partials are stretched:
    // f_k = k * f0 * sqrt(1 + B k^2). Then (f_k / k)^2 is a straight line in k^2; a weighted least-squares
    // fit gives f0 and B, and partial 1 of that model is the pitch. Averaging f_k / k instead reads sharp.
    function fitString(parts) {
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const p of parts) {
        const X = p.k * p.k, Y = p.f0 * p.f0;
        sw += p.w; sx += p.w * X; sy += p.w * Y; sxx += p.w * X * X; sxy += p.w * X * Y;
      }
      const det = sw * sxx - sx * sx;
      let B = 0;
      if (parts.length >= 2 && det > 1e-9 * sw * sxx) {
        const slope = (sw * sxy - sx * sy) / det;
        const icpt = (sy - slope * sx) / sw;
        if (icpt > 0) B = slope / icpt;
      }
      B = Math.min(Math.max(B, 0), 8e-4); // physical range for guitar strings
      let num = 0;
      for (const p of parts) num += (p.w * p.f0) / Math.sqrt(1 + B * p.k * p.k);
      return { f0: num / sw, B };
    }

    function refine(f0) {
      const found = [];
      let top = -Infinity;
      for (let k = 1; k <= o.maxPartial; k++) {
        if (k * f0 > 0.42 * sr) break;
        const p = peakNear(k * f0, 45);
        if (!p) continue;
        found.push({ k, hz: p.hz, db: p.db, f0: p.hz / k });
        if (p.db > top) top = p.db;
      }
      let parts = found.filter(p => p.db > top - 30 && p.db > floorAt(p.hz) + 10);
      if (!parts.length) return { hz: null, partials: found, B: 0 };
      for (const p of parts) p.w = Math.pow(10, p.db / 20);
      let fit = fitString(parts);
      const model = p => fit.f0 * Math.sqrt(1 + fit.B * p.k * p.k);
      const kept = parts.filter(p => Math.abs(1200 * Math.log2(p.f0 / model(p))) <= 8);
      if (kept.length && kept.length < parts.length) { parts = kept; fit = fitString(parts); }
      return { hz: fit.f0 * Math.sqrt(1 + fit.B), partials: found, B: fit.B };
    }

    // Harmonic evidence for a fundamental f: how far its first six partials stand above the noise floor
    // (harmonic summation: Hermes 1988, Klapuri 2006). A partial below floor + 10 dB counts as absent.
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    function salience(f) {
      let sum = 0, n = 0, present = 0, common = 0;
      for (let k = 1; k <= 6; k++) {
        if (k * f > 0.42 * sr) break;
        n++;
        const p = peakNear(k * f, 30);
        if (!p) continue;
        const snr = p.db - floorAt(p.hz);
        if (snr < 10) continue;
        present++;
        common = gcd(common, k);
        sum += Math.min(30, snr);
      }
      // If every partial found is an even one (or every third), the real fundamental is that multiple of f:
      // this candidate is an octave (or a twelfth) too low.
      return { score: (n ? sum / n : 0) * (common > 1 ? 0.3 : 1), present };
    }

    // input: Float32Array with at least inputSize samples; the newest inputSize are used.
    // hint: the pitch being followed (Hz) or null; a candidate next to it is preferred.
    function process(input, hint) {
      decimate(input);
      spectrum();
      const p = period();
      const out = {
        hz: null, periodHz: null, clarity: 0, rms: p.rms, partials: [], inharmonicity: 0, salience: 0, polyphonic: false,
        spectrum: { binHz, db, instHz, lobeDb, minDb: -100, maxDb: 0 },
      };
      if (!p.dips.length) return out;

      // Candidates: the period dips with their octave neighbours, and the strongest spectral peaks taken as
      // partial 1..4 of something. Noise moves the dips; it rarely hides the peaks (the FFT gains ~30 dB).
      const cands = [];
      const add = hz => {
        if (hz >= o.minHz && hz <= o.maxHz && !cands.some(c => Math.abs(1200 * Math.log2(c / hz)) < 12)) cands.push(hz);
      };
      if (hint) add(hint);
      for (const d of p.dips) { add(d.hz); add(d.hz * 2); add(d.hz / 2); }
      const pk = peaks(o.minHz, 1000, 40).list.sort((a, b) => b.db - a.db).slice(0, 3);
      for (const q of pk) for (let j = 1; j <= 4; j++) add(q.hz / j);

      // The lowest candidate with nearly the best evidence wins: an octave too high explains only every second
      // partial's worth of the spectrum equally well, an octave too low is missing its odd partials.
      let best = 0;
      const scored = cands.map(hz => {
        const sal = salience(hz);
        const near = hint && Math.abs(1200 * Math.log2(hz / hint)) < 30;
        const score = sal.score * (near ? 1.25 : 1);
        if (score > best) best = score;
        return { hz, score, raw: sal.score, present: sal.present };
      });
      const pick = scored.filter(c => c.score >= 0.78 * best).sort((a, b) => a.hz - b.hz)[0];
      if (!pick) return out;
      // More than one note sounding? Strong peaks that are not partials of the pick say so (strum, chord).
      let foreign = 0;
      for (const q of peaks(o.minHz, 1000, 20).list) {
        const j = Math.round(q.hz / pick.hz);
        if (j < 1 || Math.abs(1200 * Math.log2(q.hz / (j * pick.hz))) > 35) foreign++;
      }
      out.polyphonic = foreign >= 2;
      const dip = p.dips.find(d => Math.abs(1200 * Math.log2(d.hz / pick.hz)) < 40);
      out.clarity = dip ? 1 - dip.depth : 0;
      out.salience = pick.raw;
      // Enough evidence? Two partials well above the noise, or one partial with a clean period (a pure tone).
      if (pick.raw < 8 || (pick.present < 2 && !(dip && dip.depth < 0.1))) return out;
      out.periodHz = dip ? dip.hz : pick.hz;

      const r = refine(pick.hz);
      out.partials = r.partials;
      out.inharmonicity = r.B;
      // The spectrum looks at 0.34 s, the period estimate at 0.1 s. They agree when the note is steady; while
      // the peg is being turned the faster one is right.
      if (r.hz == null) out.hz = out.periodHz;
      else out.hz = !dip || Math.abs(1200 * Math.log2(r.hz / dip.hz)) < 12 || dip.depth > 0.2 ? r.hz : dip.hz;
      return out;
    }

    // Spectrum only (no pitch): for the long polyphonic window.
    // A window that straddles the pluck (silence, then the note) smears every partial. If the newest pluck is
    // inside the frame, only what follows it is transformed. Returns null when that is too short to be useful.
    function analyzeSpectrum(input, minSeconds) {
      decimate(input);
      const block = Math.round(sr * 0.02), nb = Math.floor(M / block);
      const e = new Float64Array(nb);
      let peak = 0;
      for (let b = 0; b < nb; b++) {
        let acc = 0;
        for (let i = b * block; i < (b + 1) * block; i++) acc += x[i] * x[i];
        e[b] = Math.sqrt(acc / block);
        if (e[b] > peak) peak = e[b];
      }
      let start = 0;
      for (let b = nb - 3; b >= 0; b--) {
        if (e[b + 2] > 3 * e[b] + 1e-5 && e[b + 2] > 0.15 * peak) { start = (b + 4) * block; break; }
      }
      const seconds = (M - start) / sr;
      // Strummed again and again, there is never a long quiet stretch after the newest stroke: then take the
      // last 0.6 s as it is (the strokes are the same chord). `seconds` still says how fresh the stroke is.
      if (seconds < (minSeconds || 0)) start = Math.max(0, M - Math.round(0.6 * sr));
      spectrum(start);
      return { binHz, db, minDb: -100, maxDb: 0, seconds, lobeHz: (2 * sr) / (M - start) };
    }

    // All spectral peaks between minHz and maxHz within rangeDb of the strongest, interpolated, low to high.
    function peaks(minHz, maxHz, rangeDb, lobeHz) {
      const lo = Math.max(2, Math.floor(minHz / binHz)), hi = Math.min(N / 2 - 3, Math.ceil(maxHz / binHz));
      let top = -Infinity;
      for (let i = lo; i <= hi; i++) if (db[i] > top) top = db[i];
      const res = [];
      for (let i = lo; i <= hi; i++) {
        const b = db[i];
        if (b < top - rangeDb || !(b > db[i - 1] && b >= db[i + 1] && b > db[i - 2] && b >= db[i + 2])) continue;
        if (b < floorAt(i * binHz) + 12) continue; // not clear of the noise
        const a = db[i - 1], c = db[i + 1], denom = a - 2 * b + c;
        const shift = denom < 0 ? (0.5 * (a - c)) / denom : 0;
        res.push({ hz: (i + shift) * binHz, db: b - 0.25 * (a - c) * shift });
      }
      // side lobes of the window around a strong peak are not partials
      const near = 3 * (lobeHz || (2 * sr) / M);
      return { top, list: res.filter(p => !res.some(q => q !== p && Math.abs(q.hz - p.hz) < near && q.db - p.db > 24)) };
    }

    return { process, analyzeSpectrum, peaks, peakNear, sampleRate: sr, binHz, inputSize: o.inputSize, decimation: D };
  }

  // Turns the per-frame estimates into what is shown.
  //  - A new note is shown only after `lockFrames` consecutive estimates agree within `lockCents`: a string
  //    holds its pitch, speech, clatter and noise bursts do not.
  //  - While a note is followed, estimates far from it are ignored unless they persist (then it is a new note).
  //  - Median of 5 against single-frame outliers, 80 ms smoothing, last reading held 1 s when the note dies.
  function createTracker(strings, inTuneCents, options) {
    const o = Object.assign({ smoothSec: 0.08, holdSec: 1.0, followCents: 25, lockCents: 10, lockFrames: 4, history: 5 }, options);
    let hist = [], smooth = null, lastT = 0, lastHeard = -Infinity, pending = [];
    const cents = (a, b) => 1200 * Math.log2(a / b);
    const median = arr => arr.slice().sort((a, b) => a - b)[arr.length >> 1];

    function nearest(hz) {
      let best = strings[0], bestAbs = Infinity;
      for (const s of strings) {
        const c = Math.abs(cents(hz, s.hz));
        if (c < bestAbs) { best = s; bestAbs = c; }
      }
      return best;
    }

    // hz: this frame's estimate or null; t: time in seconds. Returns the note to show, or null.
    function push(hz, t) {
      const dt = Math.max(0, t - lastT);
      lastT = t;
      let heard = false;
      if (hz == null) pending = [];
      else if (smooth != null && Math.abs(cents(hz, smooth)) <= o.followCents) {
        heard = true;
        pending = [];
        hist.push(hz);
        if (hist.length > o.history) hist.shift();
        smooth += (median(hist) - smooth) * (1 - Math.exp(-dt / o.smoothSec));
      } else {
        if (pending.length && Math.abs(cents(hz, pending[pending.length - 1])) > o.lockCents) pending = [];
        pending.push(hz);
        if (pending.length >= o.lockFrames) { smooth = median(pending); hist = pending; pending = []; heard = true; }
      }
      if (heard) lastHeard = t;
      else if (t - lastHeard > o.holdSec) { smooth = null; hist = []; }
      if (smooth == null) return null;
      const string = nearest(smooth);
      const c = cents(smooth, string.hz);
      return { hz: smooth, string, cents: c, inTune: Math.abs(c) <= inTuneCents, held: t - lastHeard > 0.2 };
    }

    return { push, reset() { hist = []; smooth = null; pending = []; } };
  }

  const centsBetween = (a, b) => 1200 * Math.log2(a / b);

  // ---------- Beats: envelope spectrum ----------
  // Two strings a fraction of a hertz apart make the level swell at the difference frequency. The envelope is
  // measured on the fundamental alone: the signal is shifted down by f0 (multiplied with a complex tone) and
  // averaged over 40 ms, which leaves only what is within about 25 Hz of f0. One envelope value every 10 ms.
  // Its logarithm (a decaying pluck becomes a straight line, which is removed) is Fourier-transformed:
  // that is the envelope spectrum, and its peak is the beat frequency.
  function createEnvelope(sampleRate, options) {
    const o = Object.assign({ seconds: 6, minSeconds: 1.2, minHz: 0.3, maxHz: 15, minDepth: 0.06, minProminenceDb: 9 }, options);
    const hop = Math.round(sampleRate / 100), win = 4 * hop, rate = sampleRate / hop;
    const hist = new Float32Array(Math.round(o.seconds * rate)); // newest last; -1 = no note
    hist.fill(-1);
    const circ = new Float32Array(win), w = new Float64Array(win);
    for (let i = 0; i < win; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / win);
    let pos = 0, sinceHop = 0, total = 0, refHz = null;
    const N = 4096, fft = createFFT(N), re = new Float64Array(N), im = new Float64Array(N);
    const binHz = rate / N, nOut = Math.ceil(20 / binHz);
    const outDb = new Float32Array(nOut);

    function pushEnv(v) { hist.copyWithin(0, 1); hist[hist.length - 1] = v; }

    // samples: the next block of audio; f0: the fundamental being followed, or null.
    function feed(samples, f0) {
      if (f0 == null) refHz = null;
      else if (refHz == null || Math.abs(centsBetween(f0, refHz)) > 40) { if (refHz != null) pushEnv(-1); refHz = f0; }
      for (let i = 0; i < samples.length; i++) {
        circ[pos] = samples[i]; pos = (pos + 1) % win; total++;
        if (++sinceHop < hop) continue;
        sinceHop = 0;
        if (refHz == null) { pushEnv(-1); continue; }
        const dphi = (2 * Math.PI * refHz) / sampleRate, cd = Math.cos(dphi), sd = Math.sin(dphi);
        let c = 1, s = 0, ar = 0, ai = 0;
        for (let k = 0; k < win; k++) {
          const v = circ[(pos + k) % win] * w[k];
          ar += v * c; ai -= v * s;
          const nc = c * cd - s * sd; s = s * cd + c * sd; c = nc;
        }
        pushEnv((Math.sqrt(ar * ar + ai * ai) * 4) / win);
      }
    }

    function analyze() {
      const none = { beatHz: null, depth: 0, seconds: 0, spectrum: null };
      const L = hist.length;
      let start = L;
      while (start > 0 && hist[start - 1] >= 0) start--;
      // a new pluck inside the stretch: keep only what follows it
      for (let i = L - 1; i >= start + 4; i--) {
        if (hist[i] > 2.5 * hist[i - 4] + 1e-5) { start = i + 6; break; }
      }
      let peak = 0;
      for (let i = start; i < L; i++) if (hist[i] > peak) peak = hist[i];
      const n = L - start, seconds = n / rate;
      if (n < o.minSeconds * rate || peak < 2e-4) return none;
      // log envelope, straight line removed
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = 0; i < n; i++) {
        const y = Math.log(hist[start + i] + peak * 1e-3);
        re[i] = y; sx += i; sy += y; sxx += i * i; sxy += i * y;
      }
      const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), icpt = (sy - slope * sx) / n;
      let wsum = 0;
      for (let i = 0; i < n; i++) {
        const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n);
        re[i] = (re[i] - icpt - slope * i) * h; im[i] = 0; wsum += h;
      }
      for (let i = n; i < N; i++) { re[i] = 0; im[i] = 0; }
      fft(re, im);
      for (let i = 0; i < nOut; i++) {
        const a = (2 * Math.sqrt(re[i] * re[i] + im[i] * im[i])) / wsum; // swing of the log envelope (nepers)
        outDb[i] = 20 * Math.log10(a + 1e-6);
      }
      const lo = Math.max(2, Math.ceil(Math.max(o.minHz, 2 / seconds) / binHz)), hi = Math.min(nOut - 2, Math.floor(o.maxHz / binHz));
      let best = lo;
      for (let i = lo; i <= hi; i++) if (outDb[i] > outDb[best]) best = i;
      const sorted = Array.from(outDb.subarray(lo, hi + 1)).sort((a, b) => a - b);
      const median = sorted[sorted.length >> 1];
      const depth = Math.pow(10, outDb[best] / 20);
      const spectrum = { binHz, db: outDb, minDb: -60, maxDb: 0 };
      const isPeak = best > lo && best < hi && outDb[best] >= outDb[best - 1] && outDb[best] >= outDb[best + 1];
      if (!isPeak || depth < o.minDepth || outDb[best] - median < o.minProminenceDb) return { beatHz: 0, depth, seconds, spectrum };
      const a = outDb[best - 1], b = outDb[best], c = outDb[best + 1], denom = a - 2 * b + c;
      const shift = denom < 0 ? (0.5 * (a - c)) / denom : 0;
      return { beatHz: (best + shift) * binHz, depth, seconds, spectrum };
    }

    return { feed, analyze, reset() { hist.fill(-1); refHz = null; } };
  }

  // ---------- Several notes at once: strum and chords ----------
  // Finnish note names: H is B natural, B is B flat.
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'];
  function noteOf(hz) {
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const pc = ((midi % 12) + 12) % 12;
    return { midi, pc, name: NOTE_NAMES[pc], octave: Math.floor(midi / 12) - 1, hz: 440 * Math.pow(2, (midi - 69) / 12) };
  }

  // A 1.4 s window resolves partials 1.5 Hz apart: enough to tell the high E from the 4th partial of the low E
  // when one of them is a few cents off.
  function createPolyAnalyzer(sampleRate, strings, inTuneCents, options) {
    const o = Object.assign({ inputSize: 65536, fftSize: 65536, rangeDb: 42, windowCents: 60 }, options);
    const an = createAnalyzer(sampleRate, { inputSize: o.inputSize, fftSize: o.fftSize, inst: false });
    // Partials of a string that no other open string's partial comes near: safe to measure it from.
    const cleanK = strings.map(s => [1, 2, 3].filter(k => k === 1 || !strings.some(t => {
      if (t === s) return false;
      for (let j = 1; j <= 8; j++) if (Math.abs(centsBetween(k * s.hz, j * t.hz)) < 90) return true;
      return false;
    })));
    const isPartialOf = (hz, f0) => { const j = Math.round(hz / f0); return j >= 2 && j <= 14 && Math.abs(centsBetween(hz, j * f0)) < 6; };

    function openStrings(pk) {
      const known = [], out = [];
      strings.forEach((s, idx) => {
        const ests = [];
        for (const k of cleanK[idx]) {
          const cands = pk.list.filter(p => Math.abs(centsBetween(p.hz, k * s.hz)) <= o.windowCents);
          if (!cands.length) continue;
          // a peak that sits on a partial of a lower string is that string's, unless nothing else is there
          const strongest = arr => arr.reduce((a, b) => (b.db > a.db ? b : a));
          const own = cands.filter(p => !known.some(f => isPartialOf(p.hz, f)));
          const all = strongest(cands);
          // ...and unless what is left is far weaker than the shared peak (then that is noise, not the string)
          const useOwn = own.length > 0 && strongest(own).db > all.db - 12;
          const best = useOwn ? strongest(own) : all;
          ests.push({ k, f0: best.hz / k, db: best.db, shared: !useOwn });
        }
        const fund = ests.find(e => e.k === 1);
        if (!fund || fund.db < pk.top - o.rangeDb) { out.push(null); return; }
        const lead = ests.filter(e => !e.shared).reduce((a, b) => (!a || b.db > a.db ? b : a), null) || fund;
        let num = 0, den = 0;
        for (const e of ests) {
          if (Math.abs(centsBetween(e.f0, lead.f0)) > 5) continue;
          const wgt = Math.pow(10, e.db / 20) * (e.shared ? 0.2 : 1);
          num += wgt * e.f0; den += wgt;
        }
        const hz = den > 0 ? num / den : lead.f0;
        known.push(hz);
        out.push({ hz, db: fund.db, string: s, cents: centsBetween(hz, s.hz) });
      });
      return out;
    }

    // Notes that are sounding: a peak is a note of its own unless it is a partial of a lower note. An octave or
    // fifth played on another string lands exactly on such a partial; it shows as a partial that stands out
    // above its two neighbours in the series.
    function notes(pk) {
      const floor = pk.top - o.rangeDb - 6;
      const level = hz => { const p = an.peakNear(hz, 25); return p ? p.db : floor; };
      const found = [];
      for (const p of pk.list) {
        if (p.hz > 700) break;
        let partial = false;
        for (const n of found) {
          const j = Math.round(p.hz / n.exactHz);
          if (j < 2 || j > 12 || Math.abs(centsBetween(p.hz, j * n.exactHz)) > 25) continue;
          // a string's partials fall off steadily: one that is as strong as the partial below it, or stands
          // out above both neighbours, has another string playing that note
          const below = level((j - 1) * n.exactHz), expected = (below + level((j + 1) * n.exactHz)) / 2;
          if (p.db < below + 0.5 && p.db < expected + 5) { partial = true; break; }
        }
        if (!partial) found.push(Object.assign({ db: p.db, exactHz: p.hz }, noteOf(p.hz)));
      }
      return found;
    }

    // Chord from the pitch-class profile of ALL spectral peaks (Fujishima 1999), matched to templates that
    // include the partials each chord tone brings with it (octave, fifth, major third...; Gomez 2006,
    // Papadopoulos & Peeters 2007). Nothing here depends on telling notes from partials, which real strings
    // with their irregular partial levels do not allow.
    const HARMONIC_PC = [0, 0, 7, 0, 4, 7], HARMONIC_W = [1, 0.55, 0.3, 0.17, 0.09, 0.05];
    const TEMPLATES = [];
    for (let root = 0; root < 12; root++) {
      for (const [suffix, third] of [['', 4], ['m', 3]]) {
        const v = new Float64Array(12), tones = [root, (root + third) % 12, (root + 7) % 12];
        tones.forEach((t, i) => HARMONIC_PC.forEach((h, j) => { v[(t + h) % 12] += (i === 0 ? 1 : 0.9) * HARMONIC_W[j]; }));
        let norm = 0;
        for (let i = 0; i < 12; i++) norm += v[i] * v[i];
        norm = Math.sqrt(norm);
        for (let i = 0; i < 12; i++) v[i] /= norm;
        TEMPLATES.push({ name: NOTE_NAMES[root] + suffix, root, tones, v });
      }
    }

    // One string (with all its partials) or several notes? If one harmonic series explains all strong peaks
    // but at most one, it is one string, however many pitch classes its partials touch.
    const lowestHz = Math.min.apply(null, strings.map(t => t.hz)) * Math.pow(2, -110 / 1200); // a semitone under the lowest string
    function oneSeries(pk) {
      const strong = pk.list.filter(p => p.hz < 1000 && p.db > pk.top - 20);
      if (strong.length < 3) return true;
      const byLevel = strong.slice().sort((a, b) => b.db - a.db).slice(0, 3);
      for (const p of byLevel) {
        for (let j = 1; j <= 4; j++) {
          const f0 = p.hz / j;
          // Only pitches a string of this guitar can have. A D major chord is exactly partials 2:3:4:5 of a
          // D2 nobody plays; without this limit it would pass for one string with a weak fundamental.
          if (f0 < lowestHz) break;
          let foreign = 0, low = false;
          for (const q of strong) {
            const k = Math.round(q.hz / f0);
            if (k < 1 || Math.abs(centsBetween(q.hz, k * f0)) > 35) foreign++;
            else if (k <= 2) low = true;
          }
          if (foreign <= 1 && low) return true;
        }
      }
      return false;
    }

    function chord(pk) {
      if (oneSeries(pk)) return null;
      const list = pk.list.filter(p => p.hz >= 65 && p.hz <= 1100 && p.db > pk.top - 35);
      if (list.length < 3) return null;
      // the guitar as a whole may be a little flat or sharp: measure that first (circular mean of the offsets)
      let cx = 0, cy = 0;
      const items = list.map(p => {
        const midi = 69 + 12 * Math.log2(p.hz / 440);
        const w = Math.pow(10, (p.db - pk.top) / 20 * 0.6) * (p.hz < 400 ? 1 : Math.max(0.35, 1 - (p.hz - 400) / 1000));
        const frac = midi - Math.round(midi);
        cx += w * Math.cos(2 * Math.PI * frac); cy += w * Math.sin(2 * Math.PI * frac);
        return { midi, w, db: p.db, hz: p.hz };
      });
      const offset = Math.atan2(cy, cx) / (2 * Math.PI); // semitones
      const chroma = new Float64Array(12);
      let norm = 0;
      for (const it of items) {
        const m = it.midi - offset, pc = ((Math.round(m) % 12) + 12) % 12, dev = Math.abs(m - Math.round(m));
        chroma[pc] += it.w * Math.max(0, 1 - (dev / 0.4) * (dev / 0.4));
      }
      for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
      norm = Math.sqrt(norm);
      if (!(norm > 0)) return null;
      const bassItem = items.find(it => it.db > pk.top - 22);
      const bass = bassItem ? ((Math.round(bassItem.midi - offset) % 12) + 12) % 12 : -1;
      let best = null, second = null;
      for (const t of TEMPLATES) {
        let dot = 0;
        for (let i = 0; i < 12; i++) dot += chroma[i] * t.v[i];
        // every chord tone has to be there; the bass note is usually the root
        const weakest = Math.min(chroma[t.tones[0]], chroma[t.tones[1]], chroma[t.tones[2]]) / norm;
        const score = dot / norm + (bass === t.root ? 0.06 : 0) - (weakest < 0.08 ? 0.25 : 0);
        const c = { name: t.name, tones: t.tones, score };
        if (!best || score > best.score) { second = best; best = c; } else if (!second || score > second.score) second = c;
      }
      if (best.score < 0.6) return null;
      best.margin = best.score - (second ? second.score : 0);
      best.offsetCents = offset * 100;
      return best;
    }

    // Open-position shapes (fret per string, low E first, -1 = not played). When the recognised chord has one,
    // each string's note is measured at its own peak: exact octaves between strings cannot be told apart from
    // partials by level alone, the shape says where the notes are.
    const SHAPES = {
      Em: [0, 2, 2, 0, 0, 0], E: [0, 2, 2, 1, 0, 0], Am: [-1, 0, 2, 2, 1, 0], A: [-1, 0, 2, 2, 2, 0],
      C: [-1, 3, 2, 0, 1, 0], G: [3, 2, 0, 0, 0, 3], D: [-1, -1, 0, 2, 3, 2], Dm: [-1, -1, 0, 2, 3, 1],
      F: [1, 3, 3, 2, 1, 1], Hm: [-1, 2, 4, 4, 3, 2],
    };
    function chordPitches(ch, pk, found) {
      const shape = SHAPES[ch.name];
      const out = [];
      if (shape && strings.every(s => s.midi != null)) {
        strings.forEach((s, i) => {
          if (shape[i] < 0) return;
          const target = 440 * Math.pow(2, (s.midi + shape[i] - 69) / 12);
          const cands = pk.list.filter(p => Math.abs(centsBetween(p.hz, target)) <= 50);
          if (!cands.length) return;
          const best = cands.reduce((a, b) => (b.db > a.db ? b : a));
          out.push({ hz: best.hz, db: best.db, string: s, fret: shape[i], note: noteOf(target), cents: centsBetween(best.hz, target) });
        });
        if (out.length >= 3) return out;
      }
      return found.filter(n => ch.tones.includes(n.pc)).map(n => ({ hz: n.exactHz, db: n.db, string: null, note: noteOf(n.exactHz), cents: centsBetween(n.exactHz, n.hz) }));
    }

    // input: the newest inputSize samples.
    function process(input) {
      const spectrum = an.analyzeSpectrum(input, 0.25);
      if (!spectrum) return null; // the pluck is too fresh: wait
      const pk = an.peaks(65, 1400, o.rangeDb, spectrum.lobeHz);
      const open = openStrings(pk);
      const found = notes(pk);
      const present = open.filter(Boolean);
      // An open strum: (nearly) all six strings, the A and D strings among them, and nothing fretted.
      const stray = found.filter(n => n.db > pk.top - 25 && !strings.some(s => { const r = n.exactHz / s.hz, j = Math.round(r); return j >= 1 && Math.abs(centsBetween(r, j)) < o.windowCents; }));
      const strum = present.length >= 5 && !!open[1] && !!open[2] && stray.length === 0;
      const ch = strum ? null : chord(pk);
      return { spectrum, peaks: pk.list, open, notes: found, strum, chord: ch, chordPitches: ch ? chordPitches(ch, pk, found) : [] };
    }

    return { process, inputSize: o.inputSize, binHz: an.binHz };
  }

  const DSP = { createFFT, createAnalyzer, createTracker, createEnvelope, createPolyAnalyzer, noteOf, NOTE_NAMES, lowpassTaps };
  root.DSP = DSP;
  if (typeof module !== 'undefined') module.exports = DSP;
})(typeof self !== 'undefined' ? self : globalThis);
