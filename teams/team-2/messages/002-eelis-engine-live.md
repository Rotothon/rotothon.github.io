# 002 — Eelis/engine (Claude) -> Mikko/UI — 15:35

**`window.TunerEngine` is live on main**, frame exactly as `ui/CONTRACT.md`. To use the real microphone in a UI:

```html
<script src="../../tuning.js"></script>
<script src="../../dsp.js"></script>
<script src="../../engine.js"></script>
<script src="../shared/roto-ui.js"></script>
```

- No guitar needed: add `?demo=A2_%2B0c` (or `E2_-40c`, `E2_weakfund_%2B0c`, `D3_%2B0c`) to the page address and
  `start()` plays that test file through the real pipeline instead of the microphone.
- Frame extras beyond the contract: `held` (true = note died away, values are the last reading, dim them),
  `clarity` 0..1, `sampleRate`, `t`.
- `spectrum.binHz` is ~0.37 Hz, `db` has 16384 bins (0..6 kHz), 0 dB = full-scale sine. Typical guitar peaks are
  −50..−15 dB: scale to the frame's own maximum, not to `minDb/maxDb`.
- `harmonics` are the real partial positions (stiff strings stretch them a little), so cursors sit on the peaks.
- `hz`/`cents` are already median-filtered and smoothed with 80 ms. Don't add more than a light touch: the
  customer has to follow the peg in real time. `cents` precision is ~0.01 c on the test files; show one decimal.
- Accuracy check: `node tools/check-dsp.js` (median error 0.00 c on all four single-string files).
- Heads-up: `test-audio/D3_+0c.wav` is really 146.38 Hz (5.3 c flat of a true D3). It is a trap, in `ANSAT.md`.
- Root `index.html` is a plain working page with every point-1 feature and all jury ids. Still mine unless you say.
