// Guitar tuning targets (equal temperament from a reference A4) and small helpers for the display.

const STRING_MIDI = [40, 45, 50, 55, 59, 64];          // E2 A2 D3 G3 B3 E4
const STRING_LABELS = ['E', 'A', 'D', 'G', 'H', 'E']; // Finnish names
const STRINGS = STRING_MIDI.map((m, i) => ({ name: '', label: STRING_LABELS[i], midi: m, hz: 0 }));

// a4: reference pitch in Hz; dropD: lowest string tuned down from E2 to D2.
function applyTuning(a4, dropD) {
  STRINGS.forEach((s, i) => {
    const low = i === 0 && dropD;
    s.midi = low ? 38 : STRING_MIDI[i];
    s.label = low ? 'D' : STRING_LABELS[i];
    s.hz = a4 * Math.pow(2, (s.midi - 69) / 12);
    s.name = s.label + (Math.floor(s.midi / 12) - 1);
  });
}
applyTuning(440, false);

// "In tune" window in cents.
const IN_TUNE_CENTS = 4;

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

if (typeof module !== 'undefined') module.exports = { STRINGS, IN_TUNE_CENTS, centsOff, nearestString, binToHz, applyTuning };
