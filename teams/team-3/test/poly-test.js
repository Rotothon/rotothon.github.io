// Node tests for poly.js: node test/poly-test.js
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const AUDIO = path.join(ROOT, 'test-audio');

// Use the real dsp.js if it exists, otherwise a tiny private radix-2 FFT for the tests.
let usingRealDsp = false;
if (fs.existsSync(path.join(ROOT, 'dsp.js'))) {
  const d = require(path.join(ROOT, 'dsp.js'));
  if (d && typeof d.fft === 'function') { globalThis.DSP = d; usingRealDsp = true; }
}
if (!usingRealDsp) {
  globalThis.DSP = {
    fft(re, im) {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let len = 2; len <= n; len <<= 1) {
        const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
          let cr = 1, ci = 0;
          for (let k = 0; k < len / 2; k++) {
            const a = i + k, b = a + len / 2;
            const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
            re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
            const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
          }
        }
      }
    },
  };
}
const { STRINGS } = require(path.join(ROOT, 'tuning.js'));
const POLY = require(path.join(ROOT, 'poly.js'));

let fails = 0;
function check(cond, msg) { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; }

function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') data = { off: p + 8, size: Math.min(size, b.length - p - 8) };
    p += 8 + size + (size & 1);
  }
  const bps = fmt.bits / 8, frames = Math.floor(data.size / (bps * fmt.ch));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const o = data.off + i * bps * fmt.ch;
    if (fmt.format === 3) out[i] = b.readFloatLE(o);
    else if (fmt.bits === 16) out[i] = b.readInt16LE(o) / 32768;
    else if (fmt.bits === 24) out[i] = (b.readIntLE(o, 3)) / 8388608;
    else if (fmt.bits === 32) out[i] = b.readInt32LE(o) / 2147483648;
  }
  return { sr: fmt.sr, x: out };
}

// Deterministic PRNG.
let seed = 12345;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }

// Decaying harmonic tone with slight inharmonicity, added into buf from sample `at`.
function addTone(buf, sr, at, f0, amp, opts = {}) {
  const nh = opts.nh || 8, B = opts.B != null ? opts.B : 5e-5, fundGain = opts.fundGain != null ? opts.fundGain : 1;
  for (let k = 1; k <= nh; k++) {
    const fk = k * f0 * Math.sqrt(1 + B * k * k);
    if (fk > sr / 2 - 100) break;
    let a = amp / k * (k === 1 ? fundGain : 1);
    const tau = 2.5 / (1 + 0.3 * k), ph = rnd() * 2 * Math.PI, w = 2 * Math.PI * fk / sr;
    for (let i = at; i < buf.length; i++) {
      const t = (i - at) / sr;
      buf[i] += a * Math.exp(-t / tau) * Math.min(1, t * 200) * Math.sin(w * (i - at) + ph);
    }
  }
}
function addNoise(buf, level) { for (let i = 0; i < buf.length; i++) buf[i] += level * (rnd() * 2 - 1); }
function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function windowEnd(x, sr, endSec, lenSec) {
  const e = Math.min(x.length, Math.round(endSec * sr)), s = Math.max(0, e - Math.round(lenSec * sr));
  return x.subarray(s, e);
}
function fmtStrum(r) {
  return r.map(s => `${s.name}:${s.cents == null ? '--' : (s.cents >= 0 ? '+' : '') + s.cents.toFixed(1)}`).join(' ');
}

// ------------------------------------------------------------ real files
console.log(`DSP: ${usingRealDsp ? 'dsp.js' : 'test fallback FFT'}`);
console.log('\n[strum_D3+25_E4-15.wav]');
{
  const { sr, x } = readWav(path.join(AUDIO, 'strum_D3+25_E4-15.wav'));
  const expect = { E2: 0, A2: 0, D3: 25, G3: 0, B3: 0, E4: -15 };
  for (const endS of [0.5, 1.0, 1.5, 2.0, x.length / sr]) {
    const r = POLY.analyzeStrum(windowEnd(x, sr, endS, 1.4), sr);
    const err = Math.max(...r.map(s => s.cents == null ? 99 : Math.abs(s.cents - expect[s.name])));
    check(err < 3, `end ${endS.toFixed(2)} s: ${fmtStrum(r)}  max err ${err.toFixed(1)} c`);
  }
}
console.log('\n[chord_G.wav]');
{
  const { sr, x } = readWav(path.join(AUDIO, 'chord_G.wav'));
  for (const endS of [0.5, 1.0, 2.0, x.length / sr]) {
    const c = POLY.detectChord(windowEnd(x, sr, endS, 1.4), sr);
    check(c && c.name === 'G', `end ${endS.toFixed(2)} s: ${c ? c.name + ' ' + c.notes.join(',') + ' score ' + c.score.toFixed(2) + ' hzs ' + c.hzs.map(h => h.toFixed(1)).join(',') : 'null'}`);
  }
}
console.log('\n[beat files]');
{
  const { sr, x } = readWav(path.join(AUDIO, 'beat_A2_1Hz.wav'));
  for (const [endS, len] of [[x.length / sr, 4], [x.length / sr, 3], [3.5, 3]]) {
    const b = POLY.analyzeBeat(windowEnd(x, sr, endS, len), sr);
    check(b.hz != null && Math.abs(b.hz - 1.0) < 0.1, `beat_A2_1Hz end ${endS.toFixed(1)} len ${len}: hz ${b.hz && b.hz.toFixed(3)} strength ${b.strength.toFixed(2)}`);
  }
  for (const f of ['A2_+0c.wav', 'D3_+0c.wav', 'E2_-40c.wav', 'E2_weakfund_+0c.wav']) {
    const w = readWav(path.join(AUDIO, f));
    const c = POLY.detectChord(windowEnd(w.x, w.sr, 1.5, 1.4), w.sr);
    check(c === null, `${f}: detectChord on a single string -> ${c ? c.name : 'null'}`);
    const b = POLY.analyzeBeat(windowEnd(w.x, w.sr, w.x.length / w.sr, 4), w.sr);
    check(b.hz == null || b.strength < 0.2, `${f}: hz ${b.hz && b.hz.toFixed(2)} strength ${b.strength.toFixed(2)}`);
  }
}

// ------------------------------------------------------------ synthetic chords
console.log('\n[synthetic chords]');
const VOICINGS = {
  Em: ['E2', 'B2', 'E3', 'G3', 'B3', 'E4'], G: ['G2', 'B2', 'D3', 'G3', 'B3', 'G4'], D: ['D3', 'A3', 'D4', 'F#4'],
  C: ['C3', 'E3', 'G3', 'C4', 'E4'], A: ['A2', 'E3', 'A3', 'C#4', 'E4'], Am: ['A2', 'E3', 'A3', 'C4', 'E4'],
  E: ['E2', 'B2', 'E3', 'G#3', 'B3', 'E4'],
};
const PCN = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
function noteMidi(n) { const m = n.match(/^([A-G]#?)(\d)$/); return 12 * (+m[2] + 1) + PCN[m[1]]; }
const SR = 48000;
for (const [name, notes] of Object.entries(VOICINGS)) {
  for (const weakFund of [false, true]) {
    const buf = new Float32Array(Math.round(2.6 * SR));
    const onset = Math.round(0.5 * SR);
    notes.forEach((n, i) => addTone(buf, SR, onset + i * 240, midiHz(noteMidi(n)) * Math.pow(2, (rnd() - 0.5) * 40 / 1200), 0.12, { fundGain: weakFund && i === 0 ? 0.2 : 1 }));
    addNoise(buf, 0.002);
    const got = [];
    for (const after of [0.3, 0.8, 1.5]) {
      const c = POLY.detectChord(windowEnd(buf, SR, 0.5 + after, 1.4), SR);
      got.push(c ? c.name : 'null');
    }
    check(got.every(g => g === name), `${name}${weakFund ? ' (weak bass fund.)' : ''}: ${got.join(' / ')}  (0.3/0.8/1.5 s)`);
  }
}

// ------------------------------------------------------------ synthetic strums
console.log('\n[synthetic strums, random detune +-50 c]');
let worst = 0;
const errs = { 0.3: [], 0.8: [], 1.5: [] };
for (let trial = 0; trial < 30; trial++) {
  const buf = new Float32Array(Math.round(2.6 * SR));
  const onset = Math.round(0.5 * SR);
  const det = STRINGS.map(() => (rnd() * 2 - 1) * 50);
  STRINGS.forEach((s, i) => addTone(buf, SR, onset + i * 300, s.hz * Math.pow(2, det[i] / 1200), 0.1 * (0.6 + 0.8 * rnd()),
    { fundGain: i === 0 && trial % 3 === 0 ? 0.15 : 1, B: 3e-5 + 6e-5 * rnd() }));
  addNoise(buf, 0.002);
  for (const after of [0.3, 0.8, 1.5]) {
    const r = POLY.analyzeStrum(windowEnd(buf, SR, 0.5 + after, 1.4), SR);
    const e = Math.max(...r.map((s, i) => s.cents == null ? 99 : Math.abs(s.cents - det[i])));
    errs[after].push(e);
    if (after >= 0.8) worst = Math.max(worst, e);
    if (e > 3) console.log(`    trial ${trial} @${after}s err ${e.toFixed(1)}  det ${det.map(d => d.toFixed(0)).join(',')}  got ${fmtStrum(r)}`);
  }
}
for (const k of Object.keys(errs)) {
  const a = errs[k].slice().sort((x, y) => x - y);
  console.log(`  window ${k} s after onset: median max-err ${a[a.length >> 1].toFixed(2)} c, worst ${a[a.length - 1].toFixed(2)} c`);
}
check(worst < 3, `strum worst error at >=0.8 s: ${worst.toFixed(2)} c`);

{
  // Silence / noise only: nothing present, no chord.
  const buf = new Float32Array(Math.round(1.4 * SR)); addNoise(buf, 0.002);
  const r = POLY.analyzeStrum(buf, SR);
  check(r.every(s => !s.present), `noise only: no string present (${fmtStrum(r)})`);
  check(POLY.detectChord(buf, SR) === null, 'noise only: detectChord null');
  // Strum with the G string missing.
  const b2 = new Float32Array(Math.round(2 * SR));
  STRINGS.forEach((s, i) => { if (s.name !== 'G3') addTone(b2, SR, 0, s.hz, 0.1); });
  addNoise(b2, 0.002);
  const r2 = POLY.analyzeStrum(b2.subarray(Math.round(0.6 * SR)), SR);
  console.log(`  missing G3: ${r2.map(s => s.name + (s.present ? '' : '(absent)') + ' lvl ' + s.level.toFixed(2)).join(', ')}`);
}

// ------------------------------------------------------------ synthetic beats
console.log('\n[synthetic beats]');
for (const [f1, df] of [[110, 1], [110, 0.5], [146.83, 2.5], [196, 4], [82.41, 0.7]]) {
  const buf = new Float32Array(Math.round(4.5 * SR));
  addTone(buf, SR, 0, f1, 0.15); addTone(buf, SR, 0, f1 + df, 0.12);
  addNoise(buf, 0.002);
  const b = POLY.analyzeBeat(buf.subarray(Math.round(0.5 * SR)), SR);
  check(b.hz != null && Math.abs(b.hz - df) < 0.1, `${f1} + ${df} Hz: hz ${b.hz && b.hz.toFixed(3)} strength ${b.strength.toFixed(2)}`);
}
{
  const buf = new Float32Array(Math.round(4.5 * SR));
  addTone(buf, SR, 0, 110, 0.2); addNoise(buf, 0.002);
  const b = POLY.analyzeBeat(buf.subarray(Math.round(0.5 * SR)), SR);
  check(b.hz == null || b.strength < 0.2, `single synthetic 110 Hz: hz ${b.hz} strength ${b.strength.toFixed(2)}`);
}

// ------------------------------------------------------------ timing
console.log('\n[timing]');
{
  const buf = new Float32Array(Math.round(5 * SR));
  addTone(buf, SR, 0, 110, 0.2); addTone(buf, SR, 0, 111, 0.2);
  const strumIn = buf.subarray(0, Math.round(1.4 * SR));
  for (const [nm, fn, inp] of [['analyzeStrum', POLY.analyzeStrum, strumIn], ['detectChord', POLY.detectChord, strumIn], ['analyzeBeat', POLY.analyzeBeat, buf]]) {
    for (let i = 0; i < 3; i++) fn(inp, SR);
    const t0 = process.hrtime.bigint(), N = 20;
    for (let i = 0; i < N; i++) fn(inp, SR);
    console.log(`  ${nm}: ${(Number(process.hrtime.bigint() - t0) / 1e6 / N).toFixed(2)} ms/call (input ${(inp.length / SR).toFixed(1)} s)`);
  }
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
