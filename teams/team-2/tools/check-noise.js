// Robustness check: node tools/check-noise.js
// The test files with noise added (deterministic generator, no randomness between runs): white noise at several
// signal-to-noise ratios, mains hum, and a speech-like interferer (gliding harmonic tone, syllable rhythm).
// One second of noise alone comes first: anything shown there is a false reading.
const fs = require('fs');
const path = require('path');
const DSP = require('../dsp.js');
const T = require('../tuning.js');

function readWav(file) {
  const b = fs.readFileSync(file);
  const d = b.subarray(44);
  const x = new Float32Array(d.length / 2);
  for (let i = 0; i < x.length; i++) x[i] = d.readInt16LE(2 * i) / 32768;
  return x;
}
function prng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const RATE = 48000, LEAD = RATE; // 1 s of noise before the note
function rmsOf(x, a, b) { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); }

function mix(x, kind, snrDb) {
  const n = x.length + LEAD, out = new Float32Array(n), noise = new Float32Array(n);
  const rnd = prng(12345);
  if (kind === 'white') {
    for (let i = 0; i < n; i++) noise[i] = (rnd() + rnd() + rnd() + rnd() - 2);
  } else if (kind === 'hum') {
    for (let i = 0; i < n; i++) { const t = i / RATE; noise[i] = Math.sin(2 * Math.PI * 50 * t) + 0.5 * Math.sin(2 * Math.PI * 100 * t + 1) + 0.3 * Math.sin(2 * Math.PI * 150 * t + 2) + 0.2 * (rnd() - 0.5); }
  } else if (kind === 'speech') {
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const f0 = 160 + 50 * Math.sin(2 * Math.PI * 0.7 * t) + 25 * Math.sin(2 * Math.PI * 2.3 * t + 1);
      ph += (2 * Math.PI * f0) / RATE;
      const syll = Math.max(0, Math.sin(2 * Math.PI * 3.5 * t)) ** 2;
      let v = 0;
      for (let k = 1; k <= 8; k++) v += Math.sin(k * ph) / k;
      noise[i] = v * syll + 0.1 * (rnd() - 0.5);
    }
  }
  const sig = rmsOf(x, 0, Math.min(x.length, 2 * RATE)), g = kind === 'clean' ? 0 : (sig / rmsOf(noise, 0, n)) * Math.pow(10, -snrDb / 20);
  for (let i = 0; i < n; i++) out[i] = (i >= LEAD ? x[i - LEAD] : 0) + g * noise[i];
  return out;
}

const dir = path.join(__dirname, '..', 'test-audio');
const singles = { 'A2_+0c': 110, 'D3_+0c': 146.38, 'E2_-40c': T.STRINGS[0].hz * Math.pow(2, -40 / 1200), 'E2_weakfund_+0c': T.STRINGS[0].hz };
const cases = [['clean', 0], ['white', 20], ['white', 10], ['white', 3], ['white', 0], ['hum', 6], ['speech', 6], ['speech', 0]];
const only = process.argv[2];

console.log('single string: shown% of note frames | median error | worst error (cents) | false readings in the noise-only second');
for (const [kind, snr] of cases) {
  let line = `${(kind + (kind === 'clean' ? '' : ' ' + snr + ' dB')).padEnd(13)}`;
  for (const name of Object.keys(singles)) {
    if (only && !name.includes(only)) continue;
    const x = mix(readWav(path.join(dir, name + '.wav')), kind, snr);
    const an = DSP.createAnalyzer(RATE), tr = DSP.createTracker(T.STRINGS, T.IN_TUNE_CENTS);
    const hop = RATE / 30, buf = new Float32Array(an.inputSize);
    const errs = []; let frames = 0, falsePos = 0, hintHz = null;
    for (let end = hop; end <= x.length; end += hop) {
      buf.fill(0);
      const start = Math.max(0, end - an.inputSize);
      for (let i = start; i < end; i++) buf[an.inputSize - (end - i)] = x[i];
      const note = tr.push(an.process(buf, hintHz).hz, end / RATE);
      hintHz = note ? note.hz : null;
      const shown = note && !note.held;
      if (end <= LEAD) { if (shown) falsePos++; continue; }
      if (end > LEAD + 3.5 * RATE) break; // the first 3.5 s of the note
      frames++;
      if (shown) errs.push(1200 * Math.log2(note.hz / singles[name]));
    }
    const abs = errs.map(Math.abs).sort((a, b) => a - b);
    const med = errs.slice().sort((a, b) => a - b)[errs.length >> 1];
    line += ` | ${name.slice(0, 11).padEnd(11)} ${String(Math.round((100 * errs.length) / frames)).padStart(3)}% ${med == null ? '   -  ' : med.toFixed(2).padStart(6)} ${abs.length ? abs[abs.length - 1].toFixed(1).padStart(6) : '   -  '} fp${falsePos}`;
  }
  console.log(line);
}

console.log('\nstrum (true: D3 +25, E4 -15, rest 0) and chord G, 2.5 s after the pluck');
for (const [kind, snr] of [['clean', 0], ['white', 20], ['white', 10], ['white', 3], ['speech', 6]]) {
  let line = `${(kind + (kind === 'clean' ? '' : ' ' + snr + ' dB')).padEnd(13)}`;
  for (const name of ['strum_D3+25_E4-15', 'chord_G']) {
    const x = mix(readWav(path.join(dir, name + '.wav')), kind, snr);
    const poly = DSP.createPolyAnalyzer(RATE, T.STRINGS, T.IN_TUNE_CENTS);
    const end = LEAD + Math.round(2.5 * RATE), buf = new Float32Array(poly.inputSize);
    const start = Math.max(0, end - poly.inputSize);
    for (let i = start; i < end; i++) buf[poly.inputSize - (end - i)] = x[i];
    const r = poly.process(buf);
    if (!r) { line += ' | (nothing)'; continue; }
    line += name.startsWith('strum')
      ? ` | strum=${r.strum ? 'Y' : 'n'} ${r.open.map((p, i) => p ? (p.cents >= 0 ? '+' : '') + p.cents.toFixed(1) : '--').join(' ')}`
      : ` | chord=${r.chord ? r.chord.name : '-'} [${r.chordPitches.map(q => q.hz.toFixed(1)).join(' ')}]`;
  }
  console.log(line);
}
