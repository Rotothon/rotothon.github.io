// Guitar tunings and small helpers for the display. Targets are derived from the reference A4
// (default 440 Hz, adjustable) and the selected tuning (standard or Drop D).

// Semitones from A4 for each string, thickest (6) first.
const TUNINGS = {
  standard: { label: 'Vakio (E A D G H E)', strings: [
    ['E2', 'E', -29], ['A2', 'A', -24], ['D3', 'D', -19], ['G3', 'G', -14], ['B3', 'H', -10], ['E4', 'e', -5]] },
  dropD: { label: 'Drop D (D A D G H E)', strings: [
    ['D2', 'D', -31], ['A2', 'A', -24], ['D3', 'D', -19], ['G3', 'G', -14], ['B3', 'H', -10], ['E4', 'e', -5]] },
};

let A_REF = 440;
let TUNING = 'standard';
const STRINGS = []; // mutated in place so every module keeps the same array

function setTuning(aRef, tuning) {
  if (aRef >= 400 && aRef <= 480) A_REF = aRef;
  if (TUNINGS[tuning]) TUNING = tuning;
  STRINGS.length = 0;
  TUNINGS[TUNING].strings.forEach(([name, fi, semi], i) => {
    STRINGS.push({ name, fi, num: 6 - i, hz: Math.round(A_REF * Math.pow(2, semi / 12) * 100) / 100 });
  });
}
function getARef() { return A_REF; }
function getTuning() { return TUNING; }
setTuning(440, 'standard');

// "In tune" window in cents.
const IN_TUNE_CENTS = 3;

// Cents between a frequency and a target: positive = sharp, negative = flat.
function centsOff(hz, targetHz) {
  return 1200 * Math.log2(hz / targetHz);
}

function nearestString(hz) {
  return STRINGS.reduce((best, s) =>
    Math.abs(centsOff(hz, s.hz)) < Math.abs(centsOff(hz, best.hz)) ? s : best);
}

// Centre frequency of an FFT bin.
function binToHz(bin, fftSize, sampleRate) {
  return (bin * sampleRate) / fftSize;
}

if (typeof module !== 'undefined') {
  module.exports = { STRINGS, TUNINGS, IN_TUNE_CENTS, centsOff, nearestString, binToHz, setTuning, getARef, getTuning };
}
