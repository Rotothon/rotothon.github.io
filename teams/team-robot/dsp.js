// Signal processing for the tuner: FFT, pitch (McLeod NSDF + harmonic refinement),
// polyphonic note search, chord matching and beat detection from the envelope spectrum.
// Works in the browser and in Node (for offline tests with the WAV files).

(function (root) {
  const T = (typeof module !== 'undefined') ? require('./tuning.js') : { STRINGS, centsOff, getARef }; // globals from tuning.js

  // In-place iterative radix-2 FFT.
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      const half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const xr = re[b] * cr - im[b] * ci;
          const xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi;
          ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H']; // Finnish: B = Bb, H = B
  function midiOf(hz) { return 69 + 12 * Math.log2(hz / T.getARef()); }
  function noteName(hz) {
    const m = Math.round(midiOf(hz));
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  }

  class Analyzer {
    constructor(sampleRate) {
      this.sr = sampleRate;
      this.ringLen = 1 << 18; // ~5.4 s at 48 kHz
      this.ring = new Float32Array(this.ringLen);
      this.pos = 0;
      this.filled = 0;
      // Spectra: short (16384 samples, display/single pitch) and long (32768, strum/chord), zero-padded 2x.
      this.specs = {};
      for (const [key, win] of [['short', 16384], ['long', 32768]]) {
        const hann = new Float32Array(win);
        for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (win - 1));
        this.specs[key] = { win, N: 2 * win, hann, re: new Float64Array(2 * win), im: new Float64Array(2 * win),
                            mag: new Float32Array(win) };
      }
      this.useSpec('short');
      // Pitch window.
      this.pW = sampleRate > 60000 ? 8192 : 4096;
      this.pre = new Float64Array(this.pW * 2);
      this.pim = new Float64Array(this.pW * 2);
      this.lastBeat = null;
    }

    push(samples) {
      const n = samples.length;
      for (let i = 0; i < n; i++) {
        this.ring[this.pos] = samples[i];
        this.pos = (this.pos + 1) & (this.ringLen - 1);
      }
      this.filled = Math.min(this.ringLen, this.filled + n);
    }

    // Copy the last n samples into out.
    last(n, out) {
      out = out || new Float32Array(n);
      let p = (this.pos - n + this.ringLen) & (this.ringLen - 1);
      for (let i = 0; i < n; i++) { out[i] = this.ring[p]; p = (p + 1) & (this.ringLen - 1); }
      return out;
    }

    binHz() { return this.sr / this.specN; }

    useSpec(key) {
      const sp = this.specs[key];
      this.specWin = sp.win; this.specN = sp.N; this.hann = sp.hann; this.re = sp.re; this.im = sp.im; this.mag = sp.mag;
    }

    computeSpectrum(key) {
      this.useSpec(key || 'short');
      const x = this.last(this.specWin);
      const re = this.re, im = this.im;
      let mean = 0;
      for (let i = 0; i < this.specWin; i++) mean += x[i];
      mean /= this.specWin;
      re.fill(0); im.fill(0);
      for (let i = 0; i < this.specWin; i++) re[i] = (x[i] - mean) * this.hann[i];
      fft(re, im);
      const mag = this.mag;
      const scale = 4 / this.specWin;
      for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]) * scale;
      return mag;
    }

    // Interpolated peak (Hz, linear amplitude) near freq within +-tolCents.
    peakNear(freq, tolCents) {
      const bw = this.binHz();
      const r = Math.pow(2, tolCents / 1200);
      let lo = Math.max(2, Math.floor(freq / r / bw)), hi = Math.min(this.mag.length - 3, Math.ceil(freq * r / bw));
      if (hi - lo < 2) { lo = Math.max(2, lo - 1); hi = hi + 1; }
      let bi = -1, bv = 0;
      for (let i = lo; i <= hi; i++) {
        const v = this.mag[i];
        if (v > bv && v >= this.mag[i - 1] && v >= this.mag[i + 1]) { bv = v; bi = i; }
      }
      if (bi < 0) return null;
      const a = Math.log(this.mag[bi - 1] + 1e-12), b = Math.log(bv + 1e-12), c = Math.log(this.mag[bi + 1] + 1e-12);
      const d = a - 2 * b + c;
      const off = d < 0 ? 0.5 * (a - c) / d : 0;
      return { hz: (bi + off) * bw, amp: Math.exp(b - 0.25 * (a - c) * off) };
    }

    // McLeod pitch method on the last pW samples.
    mpm() {
      const W = this.pW, sr = this.sr;
      const x = this.last(W);
      let mean = 0, e = 0;
      for (let i = 0; i < W; i++) mean += x[i];
      mean /= W;
      for (let i = 0; i < W; i++) { x[i] -= mean; e += x[i] * x[i]; }
      const rms = Math.sqrt(e / W);
      if (rms < 1e-4) return { hz: 0, clarity: 0, rms };
      const re = this.pre, im = this.pim;
      re.fill(0); im.fill(0);
      for (let i = 0; i < W; i++) re[i] = x[i];
      fft(re, im);
      for (let i = 0; i < re.length; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
      fft(re, im); // real autocorrelation (times N), symmetric so forward FFT is fine
      const N2 = re.length;
      const maxTau = Math.min(W - 2, Math.floor(sr / 60));
      const minTau = Math.floor(sr / 1100);
      const nsdf = new Float64Array(maxTau + 2);
      let m = 2 * e;
      for (let tau = 0; tau <= maxTau + 1; tau++) {
        if (tau > 0) m -= x[tau - 1] * x[tau - 1] + x[W - tau] * x[W - tau];
        nsdf[tau] = m > 0 ? 2 * (re[tau] / N2) / m : 0;
      }
      // Key maxima between positive-going zero crossings.
      const keys = [];
      let tau = 1;
      while (tau < maxTau && nsdf[tau] > 0) tau++;
      while (tau < maxTau) {
        while (tau < maxTau && nsdf[tau] <= 0) tau++;
        let bi = -1, bv = -1;
        while (tau < maxTau && nsdf[tau] > 0) {
          if (nsdf[tau] > bv) { bv = nsdf[tau]; bi = tau; }
          tau++;
        }
        if (bi >= minTau) keys.push(bi);
      }
      if (!keys.length) return { hz: 0, clarity: 0, rms };
      let nmax = 0;
      for (const k of keys) nmax = Math.max(nmax, nsdf[k]);
      let pick = keys[0];
      for (const k of keys) if (nsdf[k] >= 0.9 * nmax) { pick = k; break; }
      const a = nsdf[pick - 1], b = nsdf[pick], c = nsdf[pick + 1];
      const d = a - 2 * b + c;
      const off = d < 0 ? 0.5 * (a - c) / d : 0;
      return { hz: sr / (pick + off), clarity: b, rms };
    }

    // Refine f0 from the spectral partials (weighted by amplitude / k).
    refine(f0) {
      let sw = 0, sf = 0, maxAmp = 0;
      const found = [];
      for (let k = 1; k <= 6; k++) {
        const p = this.peakNear(k * f0, 30);
        if (p) { found.push([k, p]); maxAmp = Math.max(maxAmp, p.amp); }
      }
      for (const [k, p] of found) {
        if (p.amp < maxAmp * 0.08) continue;
        const w = p.amp / k;
        sw += w; sf += w * p.hz / k;
      }
      if (!sw) return f0;
      const f = sf / sw;
      return Math.abs(1200 * Math.log2(f / f0)) < 25 ? f : f0;
    }

    // Peaks of the magnitude spectrum in [fLo, fHi].
    peaks(fLo, fHi, relDb) {
      const bw = this.binHz(), mag = this.mag;
      const lo = Math.max(2, Math.floor(fLo / bw)), hi = Math.min(mag.length - 3, Math.ceil(fHi / bw));
      let gmax = 0;
      for (let i = lo; i <= hi; i++) gmax = Math.max(gmax, mag[i]);
      // noise floor: median magnitude in the band; peaks must stand ~15 dB above it
      const band = Array.prototype.slice.call(mag, lo, hi + 1).sort((a, b) => a - b);
      const floor = band[band.length >> 1] || 0;
      const thr = Math.max(gmax * Math.pow(10, relDb / 20), floor * 6);
      const out = [];
      for (let i = lo; i <= hi; i++) {
        const v = mag[i];
        if (v > thr && v > mag[i - 1] && v >= mag[i + 1] && v > mag[i - 2] && v >= mag[i + 2]) {
          const a = Math.log(mag[i - 1] + 1e-12), b = Math.log(v), c = Math.log(mag[i + 1] + 1e-12);
          const d = a - 2 * b + c;
          const off = d < 0 ? 0.5 * (a - c) / d : 0;
          out.push({ hz: (i + off) * bw, amp: Math.exp(b - 0.25 * (a - c) * off) });
        }
      }
      if (out.length > 60) { out.sort((a, b) => b.amp - a.amp); out.length = 60; out.sort((a, b) => a.hz - b.hz); }
      return { peaks: out, gmax };
    }

    // Harmonic salience of candidate f over a peak list (amps compressed).
    static salience(f, peaks, used) {
      let s = 0, hits = 0, lowHits = 0;
      const matched = [];
      for (let k = 1; k <= 8; k++) {
        const target = k * f;
        const tol = Math.max(target * 0.012, 1.6);
        let best = -1, bd = tol;
        for (let i = 0; i < peaks.length; i++) {
          const d = Math.abs(peaks[i].hz - target);
          if (d < bd) { bd = d; best = i; }
        }
        if (best >= 0) {
          const a = used ? used[best] : peaks[best].amp;
          if (a > 0) {
            s += Math.sqrt(a) / Math.pow(k, 0.35);
            hits++;
            if (k <= 3) lowHits++;
            matched.push([k, best]);
          }
        }
      }
      return { s, hits, lowHits, matched };
    }

    // Generic polyphonic search: iterative harmonic salience + partial subtraction.
    polyNotes(maxNotes) {
      const { peaks } = this.peaks(65, 2700, -42);
      if (peaks.length < 2) return [];
      const amps = peaks.map(p => p.amp);
      const cands = [];
      for (const p of peaks) for (let d = 1; d <= 3; d++) {
        const f = p.hz / d;
        if (f >= 65 && f <= 700) cands.push(f);
      }
      const notes = [];
      let first = 0;
      for (let it = 0; it < maxNotes; it++) {
        let best = null;
        for (const f of cands) {
          const r = Analyzer.salience(f, peaks, amps);
          if (r.lowHits < 2 && !(r.matched.length && r.matched[0][0] === 1 && r.hits >= 2)) continue;
          if (!r.matched.some(m => m[0] === 1)) continue; // require the fundamental (or near it)
          if (!best || r.s > best.s) best = Object.assign(r, { f });
        }
        if (!best) break;
        if (!first) first = best.s;
        if (best.s < first * 0.28) break;
        // refined frequency from matched partials, weighted toward low k
        let sw = 0, sf = 0;
        for (const [k, i] of best.matched) {
          if (k > 4) continue;
          const w = peaks[i].amp / k;
          sw += w; sf += w * peaks[i].hz / k;
        }
        const f = sw ? sf / sw : best.f;
        notes.push({ hz: f, sal: best.s });
        for (const [k, i] of best.matched) amps[i] *= (k === 1 ? 0 : 0.35);
        // drop candidates too close to this note
        for (let i = cands.length - 1; i >= 0; i--) {
          if (Math.abs(1200 * Math.log2(cands[i] / f)) < 40) cands.splice(i, 1);
        }
      }
      notes.sort((a, b) => a.hz - b.hz);
      return notes;
    }

    // String-constrained search for a strum: best frequency within +-80 cents of each open string.
    strumStrings() {
      const { peaks, gmax } = this.peaks(65, 2700, -45);
      const res = [];
      for (const s of T.STRINGS) {
        let best = null;
        for (const p of peaks) {
          for (let k = 1; k <= 3; k++) {
            const f = p.hz / k;
            const c = 1200 * Math.log2(f / s.hz);
            if (Math.abs(c) > 120) continue;
            const r = Analyzer.salience(f, peaks, null);
            const hasFund = r.matched.some(m => m[0] === 1);
            if (!hasFund) continue;
            if (!best || r.s > best.s) best = Object.assign(r, { f });
          }
        }
        if (best) {
          // fundamental-dominant refinement: use the fundamental and 2nd partial
          let sw = 0, sf = 0;
          // a string with another string one octave above (Drop D: D2 / D3) shares its even partials: use k = 1 only
          const octUp = T.STRINGS.some(o => Math.abs(1200 * Math.log2(o.hz / s.hz) - 1200) < 5);
          for (const [k, i] of best.matched) {
            if (k > (octUp ? 1 : 2)) continue;
            const w = peaks[i].amp;
            sw += w; sf += w * peaks[i].hz / k;
          }
          const f = sw ? sf / sw : best.f;
          res.push({ string: s, hz: f, cents: T.centsOff(f, s.hz), sal: best.s });
        } else {
          res.push({ string: s, hz: 0, cents: null, sal: 0 });
        }
      }
      const smax = Math.max(...res.map(r => r.sal), 1e-9);
      for (const r of res) r.ok = r.sal > smax * 0.3 && r.hz > 0;
      return { strings: res, gmax };
    }

    static chordOf(notes) {
      if (notes.length < 3) return null;
      const chroma = new Array(12).fill(0);
      for (const n of notes) {
        const pc = ((Math.round(midiOf(n.hz)) % 12) + 12) % 12;
        chroma[pc] += Math.sqrt(n.sal);
      }
      const bassPc = ((Math.round(midiOf(notes[0].hz)) % 12) + 12) % 12;
      const total = chroma.reduce((a, b) => a + b, 0);
      let best = null;
      const kinds = [['', [0, 4, 7]], ['m', [0, 3, 7]]];
      for (let r = 0; r < 12; r++) for (const [suf, iv] of kinds) {
        const pcs = iv.map(i => (r + i) % 12);
        let inS = 0;
        let present = 0;
        for (const pc of pcs) { inS += chroma[pc]; if (chroma[pc] > 0) present++; }
        if (present < 2 || chroma[pcs[1]] === 0) continue; // the third decides major/minor
        let score = inS - 0.8 * (total - inS) + present * 0.01 * total;
        if (bassPc === r) score += 0.25 * total;
        if (!best || score > best.score) best = { name: NOTE_NAMES[r] + suf, pcs, score };
      }
      if (!best || best.score <= 0) return null;
      // dominant / minor seventh
      const r0 = NOTE_NAMES.indexOf(best.name.replace('m', '').replace(/m$/, ''));
      const sev = (r0 + 10) % 12;
      const triadMean = best.pcs.reduce((a, pc) => a + chroma[pc], 0) / 3;
      if (chroma[sev] >= 0.6 * triadMean) { best.name += '7'; best.pcs = best.pcs.concat([sev]); }
      return best;
    }

    // Beat frequency: complex demodulation at f0, envelope over the last secs, log-detrend, DFT.
    beat(f0, secs) {
      const sr = this.sr;
      const n = Math.min(this.filled, Math.floor(secs * sr));
      if (n < sr * 1.5 || !(f0 > 0)) return null;
      const x = this.last(n);
      // Hann-weighted 40 ms blocks, 20 ms hop: rejects neighbouring partials (>= 60 Hz away) well.
      const L = Math.round(sr * 0.04), hop = L >> 1;
      const nb = Math.floor((n - L) / hop);
      const env = new Float64Array(nb);
      const w = 2 * Math.PI * f0 / sr;
      const wc = new Float64Array(L), ws = new Float64Array(L);
      let wsum = 0;
      for (let j = 0; j < L; j++) {
        const hw = 0.5 - 0.5 * Math.cos(2 * Math.PI * j / (L - 1));
        wc[j] = hw * Math.cos(w * j); ws[j] = -hw * Math.sin(w * j); wsum += hw;
      }
      for (let b = 0; b < nb; b++) {
        let re = 0, im = 0;
        const o = b * hop;
        for (let j = 0; j < L; j++) { const v = x[o + j]; re += v * wc[j]; im += v * ws[j]; }
        env[b] = Math.hypot(re, im) / wsum;
      }
      const blk = hop;
      // log envelope, linear detrend
      let emax = 0;
      for (let i = 0; i < nb; i++) emax = Math.max(emax, env[i]);
      if (emax < 1e-5) return null;
      const y = new Float64Array(nb);
      for (let i = 0; i < nb; i++) y[i] = Math.log(env[i] + emax * 1e-3);
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let i = 0; i < nb; i++) { sx += i; sy += y[i]; sxx += i * i; sxy += i * y[i]; }
      const slope = (nb * sxy - sx * sy) / (nb * sxx - sx * sx);
      const icpt = (sy - slope * sx) / nb;
      let varY = 0;
      for (let i = 0; i < nb; i++) {
        y[i] -= icpt + slope * i;
        varY += y[i] * y[i];
        y[i] *= 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (nb - 1));
      }
      const depth = Math.sqrt(varY / nb);
      const envRate = sr / blk;
      const fLo = 0.3, fHi = 8, step = 0.02;
      const spec = [];
      let bi = 0, bv = 0, sum = 0;
      for (let f = fLo, idx = 0; f <= fHi + 1e-9; f += step, idx++) {
        const ww = 2 * Math.PI * f / envRate;
        let re = 0, im = 0;
        for (let i = 0; i < nb; i++) { re += y[i] * Math.cos(ww * i); im -= y[i] * Math.sin(ww * i); }
        const p = re * re + im * im;
        spec.push(p); sum += p;
        if (p > bv) { bv = p; bi = idx; }
      }
      let fb = fLo + bi * step;
      if (bi > 0 && bi < spec.length - 1) {
        const a = spec[bi - 1], b = spec[bi], c = spec[bi + 1];
        const d = a - 2 * b + c;
        if (d < 0) fb += step * 0.5 * (a - c) / d;
      }
      const prominence = bv / (sum / spec.length);
      return { hz: fb, depth, prominence, spec, fLo, step, env, envRate, valid: depth > 0.15 && prominence > 8 };
    }
  }

  const api = { fft, Analyzer, noteName, midiOf, NOTE_NAMES };
  if (typeof module !== 'undefined') module.exports = api;
  else root.DSP = api;
})(this);
