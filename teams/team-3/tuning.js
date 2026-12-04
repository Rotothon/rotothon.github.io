// Standard guitar tuning (A4 = 440 Hz) and small helpers for the display.
// label = Finnish string name shown to the user (B is H in Finnish).

const STRINGS = [
  { name: 'E2', label: 'E', num: 6, hz: 82.41 },
  { name: 'A2', label: 'A', num: 5, hz: 110.00 },
  { name: 'D3', label: 'D', num: 4, hz: 146.83 },
  { name: 'G3', label: 'G', num: 3, hz: 196.00 },
  { name: 'B3', label: 'H', num: 2, hz: 246.94 },
  { name: 'E4', label: 'E', num: 1, hz: 329.63 },
];

// Settings: reference A (Hz) and Drop D (lowest string E2 -> D2). setTuning() updates STRINGS in
// place, so every module that holds the array sees the new targets.
const TUNING = { a4: 440, dropD: false, version: 0 };
const STRING_MIDI = [40, 45, 50, 55, 59, 64];
function setTuning(a4, dropD) {
  TUNING.a4 = Math.min(466, Math.max(415, Number(a4) || 440));
  TUNING.dropD = !!dropD;
  TUNING.version++;
  STRINGS.forEach((s, i) => {
    const midi = STRING_MIDI[i] - (i === 0 && TUNING.dropD ? 2 : 0);
    s.hz = TUNING.a4 * Math.pow(2, (midi - 69) / 12);
  });
  STRINGS[0].name = TUNING.dropD ? 'D2' : 'E2';
  STRINGS[0].label = TUNING.dropD ? 'D' : 'E';
}

// "In tune" window in cents. The contest is scored in cents, so keep it tight.
const IN_TUNE_CENTS = 3;

// Cents between a frequency and a target: positive = sharp, negative = flat.
function centsOff(hz, targetHz) {
  return 1200 * Math.log2(hz / targetHz);
}

function nearestString(hz) {
  return STRINGS.reduce((best, s) =>
    Math.abs(centsOff(hz, s.hz)) < Math.abs(centsOff(hz, best.hz)) ? s : best);
}

// Centre frequency of an FFT bin. sampleRate is required: it differs between devices.
function binToHz(bin, fftSize, sampleRate) {
  return (bin * sampleRate) / fftSize;
}

if (typeof module !== 'undefined') {
  module.exports = { TUNING, setTuning, STRINGS, IN_TUNE_CENTS, centsOff, nearestString, binToHz };
}
