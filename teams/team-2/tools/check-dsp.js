// Offline accuracy check: node tools/check-dsp.js
// Feeds each test file through the same analyzer + tracker the page uses, at 30 frames per second.
const fs = require('fs');
const path = require('path');
const DSP = require('../dsp.js');
const T = require('../tuning.js');

function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, rate = 48000, data = null;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') rate = b.readUInt32LE(p + 12);
    if (id === 'data') { data = b.subarray(p + 8, p + 8 + size); break; }
    p += 8 + size + (size & 1);
  }
  const x = new Float32Array(data.length / 2);
  for (let i = 0; i < x.length; i++) x[i] = data.readInt16LE(2 * i) / 32768;
  return { rate, x };
}

const expected = {
  'A2_+0c': 110, 'D3_+0c': 146.38, // the file is not a true D3 (146.83): it carries the same swapped digits as the planted table
   'E2_-40c': T.STRINGS[0].hz * Math.pow(2, -40 / 1200),
  'E2_weakfund_+0c': T.STRINGS[0].hz,
};
const dir = path.join(__dirname, '..', 'test-audio');
const gain = Number(process.argv[2] || 1); // e.g. 0.01 to test a quiet microphone
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.wav')).sort()) {
  const { rate, x } = readWav(path.join(dir, f));
  const an = DSP.createAnalyzer(rate);
  const tr = DSP.createTracker(T.STRINGS, T.IN_TUNE_CENTS);
  const hop = Math.round(rate / 30);
  const buf = new Float32Array(an.inputSize);
  const shown = [], raw = [];
  let first = null, t0 = process.hrtime.bigint(), frames = 0, partials = [];
  for (let end = hop; end <= x.length; end += hop) {
    buf.fill(0);
    const start = Math.max(0, end - an.inputSize);
    for (let i = start; i < end; i++) buf[an.inputSize - (end - i)] = x[i] * gain;
    const r = an.process(buf);
    frames++;
    const note = tr.push(r.hz, end / rate);
    if (note && !note.held) { if (first == null) first = end / rate; shown.push(note.hz); raw.push(r.hz); }
    if (end / rate > 1 && end / rate < 1.05) partials = r.partials;
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / frames;
  const name = f.replace('.wav', '');
  const sorted = shown.slice().sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1];
  const want = expected[name];
  const c = v => (1200 * Math.log2(v / want)).toFixed(2);
  const s = med ? T.nearestString(med) : null;
  console.log(`${name.padEnd(20)} first ${first == null ? '-' : first.toFixed(2) + ' s'}  frames ${shown.length}/${frames}  ` +
    `median ${med ? med.toFixed(3) : '-'} Hz` +
    (want ? `  error ${c(med)} c  (worst ${c(sorted[0])} .. ${c(sorted[sorted.length - 1])} c)` : '') +
    (s ? `  -> ${s.note} ${T.centsOff(med, s.hz).toFixed(1)} c` : '') + `  ${ms.toFixed(2)} ms/frame`);
  console.log('   partials at 1 s: ' + partials.map(p => `${p.k}x ${(p.hz / p.k).toFixed(3)} (${p.db.toFixed(0)} dB)`).join('  '));
}

// ---- points 2-4: beat, strum, chord ----
console.log('');
for (const f of ['beat_A2_1Hz', 'A2_+0c', 'E2_-40c', 'D3_+0c', 'E2_weakfund_+0c']) {
  const { rate, x } = readWav(path.join(dir, f + '.wav'));
  const an = DSP.createAnalyzer(rate), env = DSP.createEnvelope(rate), tr = DSP.createTracker(T.STRINGS, T.IN_TUNE_CENTS);
  const hop = Math.round(rate / 30), buf = new Float32Array(an.inputSize);
  let f0 = null; const seen = [];
  for (let end = hop; end <= x.length; end += hop) {
    env.feed(x.subarray(end - hop, end), f0);
    buf.fill(0);
    const start = Math.max(0, end - an.inputSize);
    for (let i = start; i < end; i++) buf[an.inputSize - (end - i)] = x[i];
    const note = tr.push(an.process(buf).hz, end / rate);
    f0 = note && !note.held ? note.hz : null;
    if ((end / hop) % 15 === 0) { const b = env.analyze(); seen.push(b.beatHz == null ? '-' : b.beatHz.toFixed(2)); }
  }
  const b = env.analyze();
  console.log(`${f.padEnd(20)} beat over time: ${seen.join(' ')}  | final ${b.beatHz == null ? '-' : b.beatHz.toFixed(3)} Hz, depth ${b.depth.toFixed(2)}`);
}
for (const f of ['strum_D3+25_E4-15', 'chord_G', 'A2_+0c']) {
  const { rate, x } = readWav(path.join(dir, f + '.wav'));
  const poly = DSP.createPolyAnalyzer(rate, T.STRINGS, T.IN_TUNE_CENTS);
  for (const sec of [0.3, 0.6, 1.0, 1.5, 2.5, 3.5]) {
    const end = Math.round(sec * rate), buf = new Float32Array(poly.inputSize);
    const start = Math.max(0, end - poly.inputSize);
    for (let i = start; i < end; i++) buf[poly.inputSize - (end - i)] = x[i];
    const t0 = process.hrtime.bigint();
    const r = poly.process(buf);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (!r) { console.log(`${f.padEnd(20)} ${sec.toFixed(1)} s  (too soon after the pluck)`); continue; }
    console.log(`${f.padEnd(20)} ${sec.toFixed(1)} s  strum=${r.strum} chord=${r.chord ? r.chord.name + ' ' + r.chord.score.toFixed(2) : '-'}  ` +
      `open: ${r.open.map((p, i) => p ? `${T.STRINGS[i].note}${p.cents >= 0 ? '+' : ''}${p.cents.toFixed(1)}` : '--').join(' ')}  ` +
      `notes: ${r.notes.map(n => n.name + n.octave).join(' ')}` + (r.chord ? `  chord pitches: ${r.chordPitches.map(q => q.hz.toFixed(1)).join(' ')}` : '') + `  ${ms.toFixed(1)} ms`);
  }
}
