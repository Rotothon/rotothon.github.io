// Standard guitar tuning (equal temperament, A4 = 440 Hz) and small helpers.
// Shape of a string matches ui/CONTRACT.md: {index, name (Finnish letter), note, hz, label (string number)}.

const A4_HZ = 440;

function midiToHz(midi) {
  return A4_HZ * Math.pow(2, (midi - 69) / 12);
}

const STRINGS = [
  { index: 0, name: 'E', note: 'E2', midi: 40, label: '6' },
  { index: 1, name: 'A', note: 'A2', midi: 45, label: '5' },
  { index: 2, name: 'D', note: 'D3', midi: 50, label: '4' },
  { index: 3, name: 'G', note: 'G3', midi: 55, label: '3' },
  { index: 4, name: 'H', note: 'B3', midi: 59, label: '2' },
  { index: 5, name: 'E', note: 'E4', midi: 64, label: '1' },
].map(s => Object.assign(s, { hz: midiToHz(s.midi) })); // 82.41 110.00 146.83 196.00 246.94 329.63

// "In tune" window in cents. A good ear hears ~5 c on a guitar; the detector is steady to well under 1 c.
const IN_TUNE_CENTS = 3;

// Cents from a target to a frequency: positive = sharp (too high), negative = flat (too low).
function centsOff(hz, targetHz) {
  return 1200 * Math.log2(hz / targetHz);
}

function nearestString(hz) {
  return STRINGS.reduce((best, s) =>
    Math.abs(centsOff(hz, s.hz)) < Math.abs(centsOff(hz, best.hz)) ? s : best);
}

// Centre frequency of an FFT bin. The sample rate is never assumed: always pass the real one.
function binToHz(bin, fftSize, sampleRate) {
  return (bin * sampleRate) / fftSize;
}

if (typeof module !== 'undefined') module.exports = { A4_HZ, STRINGS, IN_TUNE_CENTS, centsOff, nearestString, binToHz, midiToHz };
