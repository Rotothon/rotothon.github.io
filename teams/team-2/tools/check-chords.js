// Chord recognition check: node tools/check-chords.js
// Synthesises open-position guitar chords with deliberately irregular partial levels (real strings are not
// tidy), stiff-string stretch, a strummed onset, optional detuning and noise; counts how often the name is right.
// Also checks that single strings and the open strum are NOT named as chords.
const fs = require('fs');
const path = require('path');
const DSP = require('../dsp.js');
const T = require('../tuning.js');
const RATE = 48000;
function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SHAPES = {
  Em: [0, 2, 2, 0, 0, 0], E: [0, 2, 2, 1, 0, 0], Am: [-1, 0, 2, 2, 1, 0], A: [-1, 0, 2, 2, 2, 0], C: [-1, 3, 2, 0, 1, 0],
  G: [3, 2, 0, 0, 0, 3], D: [-1, -1, 0, 2, 3, 2], Dm: [-1, -1, 0, 2, 3, 1], F: [1, 3, 3, 2, 1, 1], Hm: [-1, 2, 4, 4, 3, 2],
};
function synth(shape, seed, opts) {
  const rnd = prng(seed), n = Math.round(3 * RATE), x = new Float32Array(n);
  const detune = opts.detune || 0, weakLow = opts.weakLow || false;
  shape.forEach((fret, i) => {
    if (fret < 0) return;
    const f0 = T.STRINGS[i].hz * Math.pow(2, (fret + (detune + (rnd() - 0.5) * 8) / 100) / 12);
    const B = 3e-5 + rnd() * 2e-4, start = Math.round((0.3 + i * 0.012 + rnd() * 0.004) * RATE), level = 0.5 + rnd() * 0.6;
    for (let k = 1; k <= 12; k++) {
      const f = k * f0 * Math.sqrt(1 + B * k * k);
      if (f > 5000) break;
      let amp = (level / k) * Math.pow(10, ((rnd() - 0.5) * 16) / 20); // +-8 dB of irregularity per partial
      if (weakLow && f < 110) amp *= 0.05;                             // phone microphone: little below 100 Hz
      const decay = 0.8 + 0.5 * k, ph = rnd() * 6.283, w = (2 * Math.PI * f) / RATE;
      for (let j = start; j < n; j++) x[j] += amp * Math.exp((-(j - start) / RATE) * decay) * Math.sin(w * (j - start) + ph);
    }
  });
  let peak = 0;
  for (let j = 0; j < n; j++) peak = Math.max(peak, Math.abs(x[j]));
  let sig = 0;
  for (let j = 0; j < n; j++) { x[j] *= 0.3 / peak; sig += x[j] * x[j]; }
  if (opts.snr != null) {
    const g = Math.sqrt(sig / n) * Math.pow(10, -opts.snr / 20) / 0.58;
    for (let j = 0; j < n; j++) x[j] += g * (rnd() + rnd() + rnd() + rnd() - 2);
  }
  return x;
}
function analyse(x, sec) {
  const poly = DSP.createPolyAnalyzer(RATE, T.STRINGS, T.IN_TUNE_CENTS);
  const end = Math.min(x.length, Math.round(sec * RATE)), buf = new Float32Array(poly.inputSize);
  const start = Math.max(0, end - poly.inputSize);
  for (let i = start; i < end; i++) buf[poly.inputSize - (end - i)] = x[i];
  return poly.process(buf);
}
const conditions = [['clean', {}], ['20 c flat', { detune: -20 }], ['noise 10 dB', { snr: 10 }], ['noise 3 dB', { snr: 3 }], ['weak bass + noise 10 dB', { weakLow: true, snr: 10 }]];
const times = [0.65, 0.9, 1.5, 2.5]; // seconds into the file; the strum starts at 0.3
let total = 0, right = 0;
for (const [label, opts] of conditions) {
  let line = label.padEnd(24);
  for (const name of Object.keys(SHAPES)) {
    let ok = 0, n = 0; const wrong = new Set();
    for (let seed = 1; seed <= 6; seed++) {
      const x = synth(SHAPES[name], seed * 7919, opts);
      for (const t of times) {
        const r = analyse(x, t); n++;
        const got = r && r.chord ? r.chord.name : (r && r.strum ? 'strum' : '-');
        if (got === name) ok++; else wrong.add(got);
      }
    }
    total += n; right += ok;
    line += ` ${name}:${ok}/${n}${wrong.size ? '(' + [...wrong].join(',') + ')' : ''}`;
  }
  console.log(line);
}
console.log(`chords named correctly: ${right}/${total} (${(100 * right / total).toFixed(1)} %)`);

// things that must not be called a chord
function readWav(file) { const d = fs.readFileSync(file).subarray(44); const x = new Float32Array(d.length / 2); for (let i = 0; i < x.length; i++) x[i] = d.readInt16LE(2 * i) / 32768; return x; }
const dir = path.join(__dirname, '..', 'test-audio');
let line = 'not chords:';
for (const f of ['A2_+0c', 'D3_+0c', 'E2_-40c', 'E2_weakfund_+0c', 'beat_A2_1Hz', 'strum_D3+25_E4-15', 'chord_G']) {
  const x = readWav(path.join(dir, f + '.wav'));
  const got = [0.6, 1.0, 2.0, 3.0].map(t => { const r = analyse(x, t); return r && r.chord ? r.chord.name : (r && r.strum ? 'strum' : '-'); });
  line += `  ${f}: ${got.join(' ')}`;
}
console.log(line);
let singles = 0, named = [];
for (let i = 0; i < 6; i++) for (let seed = 1; seed <= 5; seed++) {
  const shape = [-1, -1, -1, -1, -1, -1]; shape[i] = 0;
  const r = analyse(synth(shape, seed * 104729 + i, { snr: 20 }), 1.5); singles++;
  if (r && r.chord) named.push(T.STRINGS[i].note + '->' + r.chord.name);
}
console.log(`single strings (irregular partials) named as a chord: ${named.length}/${singles} ${named.join(' ')}`);
