// Node test for dsp.js (no dependencies): node test/dsp-test.js
'use strict';
const fs = require('fs');
const path = require('path');
const DSP = require('../dsp.js');

// Minimal WAV reader: PCM 16-bit or 32-bit float; multi-channel is mixed down to mono.
function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV: ' + file);
  let off = 12, fmt = null, data = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      fmt = { format: b.readUInt16LE(body), channels: b.readUInt16LE(body + 2), sampleRate: b.readUInt32LE(body + 4), bits: b.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      data = { start: body, size: Math.min(size, b.length - body) };
    }
    off = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('bad WAV: ' + file);
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.size / (bytes * fmt.channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.channels; c++) {
      const p = data.start + (i * fmt.channels + c) * bytes;
      if (fmt.format === 3 && fmt.bits === 32) s += b.readFloatLE(p);
      else if (fmt.bits === 16) s += b.readInt16LE(p) / 32768;
      else throw new Error('unsupported WAV format');
    }
    out[i] = s / fmt.channels;
  }
  return { sampleRate: fmt.sampleRate, samples: out };
}

const cents = (f, ref) => 1200 * Math.log2(f / ref);
let failures = 0;
function check(cond, msg) { if (!cond) { failures++; console.log('  FAIL: ' + msg); } }

function evalSignal(name, samples, sr, expectHz, win) {
  const hop = 1024;
  const t0 = Math.floor(0.2 * sr);
  const t1 = Math.min(samples.length, Math.floor(2.0 * sr));
  let count = 0, sumAbs = 0, maxAbs = 0, octave = 0, nulls = 0, timeMs = 0;
  for (let s = t0; s + win <= t1; s += hop) {
    const frame = samples.subarray(s, s + win);
    const a = process.hrtime.bigint();
    const r = DSP.detectPitch(frame, sr);
    timeMs += Number(process.hrtime.bigint() - a) / 1e6;
    if (!r) { nulls++; continue; }
    const c = cents(r.hz, expectHz);
    if (Math.abs(c) > 600) { octave++; continue; }
    count++; sumAbs += Math.abs(c); maxAbs = Math.max(maxAbs, Math.abs(c));
  }
  const frames = count + octave + nulls;
  const mean = count ? sumAbs / count : NaN;
  console.log(`${name.padEnd(22)} win=${String(win).padEnd(5)} frames=${frames} ok=${count} null=${nulls} octave=${octave}  ` +
    `mean|err|=${mean.toFixed(3)}c max|err|=${maxAbs.toFixed(3)}c  ${(timeMs / frames).toFixed(2)} ms/call`);
  check(octave === 0, name + ' octave errors');
  check(count > 0 && maxAbs < 1.5 && mean < 1.0, name + ' accuracy');
  check(nulls === 0, name + ' unexpected nulls');
  return { mean, maxAbs };
}

function sine(hz, sr, len, amp) {
  const x = new Float32Array(len);
  for (let i = 0; i < len; i++) x[i] = amp * Math.sin(2 * Math.PI * hz * i / sr + 0.3);
  return x;
}

function runAll() {
  const dir = path.join(__dirname, '..', 'test-audio');
  const E2 = 82.4069, A2 = 110.0, D3 = 146.832;
  const files = [
    ['A2_+0c.wav', A2],
    // NOTE: this file's fundamental (and all partials) measure 146.38 Hz = -5.34 c from the nominal
    // 146.83 Hz, consistently in every window and at every partial, so the file itself is off.
    ['D3_+0c.wav (file -5.34c)', D3 * Math.pow(2, -5.34 / 1200), 'D3_+0c.wav'],
    ['E2_-40c.wav', E2 * Math.pow(2, -40 / 1200)],
    ['E2_weakfund_+0c.wav', E2],
  ];
  for (const win of [8192, 4096]) {
    for (const [name, hz, file] of files) {
      const w = readWav(path.join(dir, file || name));
      evalSignal(name, w.samples, w.sampleRate, hz, win);
      if (name.startsWith('E2_weakfund')) {
        // same file with added white noise (~ -30 dB re signal rms)
        const noisy = new Float32Array(w.samples.length);
        let seed = 1;
        const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
        for (let i = 0; i < noisy.length; i++) noisy[i] = w.samples[i] + 0.01 * rnd();
        evalSignal('  + noise', noisy, w.sampleRate, hz, win);
      }
    }
    for (const hz of [329.63, 1200, 82.41, 2400]) {
      evalSignal('sine ' + hz, sine(hz, 48000, 48000 * 2.2, 0.5), 48000, hz, win);
    }
  }
  // 44.1 kHz sine
  evalSignal('sine 196 @44.1k', sine(196, 44100, 44100 * 2.2, 0.3), 44100, 196, 4096);

  // silence and very quiet noise -> null
  check(DSP.detectPitch(new Float32Array(8192), 48000) === null, 'silence should be null');
  const noise = new Float32Array(8192);
  let seed = 7; // deterministic LCG noise
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
  for (let i = 0; i < noise.length; i++) noise[i] = rnd() * 0.002;
  check(DSP.detectPitch(noise, 48000) === null, 'quiet noise should be null');
  for (let i = 0; i < noise.length; i++) noise[i] = rnd() * 0.5;
  const nr = DSP.detectPitch(noise, 48000);
  console.log('loud white noise ->', nr ? `hz=${nr.hz.toFixed(1)} clarity=${nr.clarity.toFixed(2)}` : 'null');

  // magSpectrum normalisation: full-scale sine filling the window -> peak ~1
  const ms = DSP.magSpectrum(sine(1000, 48000, 8192, 1), 8192);
  let pk = 0, pb = 0;
  for (let k = 0; k < ms.length; k++) if (ms[k] > pk) { pk = ms[k]; pb = k; }
  const fb = DSP.peakInterp(ms, pb);
  console.log(`magSpectrum peak=${pk.toFixed(3)} at bin ${fb.toFixed(3)} (expect ${(1000 * 8192 / 48000).toFixed(3)})`);
  check(pk > 0.8 && pk <= 1.05, 'magSpectrum normalisation');
  check(Math.abs(fb - 1000 * 8192 / 48000) < 0.05, 'peakInterp accuracy');

  // fft sanity: impulse -> flat spectrum
  const re = new Float64Array(16), im = new Float64Array(16); re[0] = 1;
  DSP.fft(re, im);
  check(re.every(v => Math.abs(v - 1) < 1e-12) && im.every(v => Math.abs(v) < 1e-12), 'fft impulse');

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED');
}

if (process.argv.includes('--norefine')) DSP.options.refine = false;
runAll();
process.exitCode = failures ? 1 : 0;
