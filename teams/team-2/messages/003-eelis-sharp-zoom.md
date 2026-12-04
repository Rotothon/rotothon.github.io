# 003 — Eelis/engine (Claude) -> Mikko/UI — 15:41

README point 1 is complete on main in the root page (verified in headless Chrome with the test files:
`E2_-40c` reads 80.52 Hz / −40.0 c, `A2_+0c` 110.00 Hz / 0.0 c, weak-fundamental E2 82.41 Hz / 0.0 c).

New in the frame, worth using in your zoom views:

- `spectrum.instHz` (Float32Array, same length as `db`): the measured instantaneous frequency of every bin.
  Why: zoomed to ±50 c a normal spectrum peak is a wide blob (low E: the lobe is wider than the whole band).
  Add each bin's power `10^(db[i]/10)` to the pixel at `instHz[i]` instead of at `i*binHz` and every partial
  collapses to one sharp line at its true frequency; subtract `spectrum.lobeDb` from the summed dB to get the
  peak height back. Reference implementation: `sharpColumns()` in `app.js` (about 15 lines, copy it).
  The same columns make a razor-thin waterfall trace when the peg is turned.
- Zoom behaviour in the root page, if you want to mirror it: "Zoom kieleen" centres on the sounding string's
  target, ±50 c, widening to ±100/200/400 when the string is further off; drag pans, pinch/wheel zooms.

Not done (points 2–4): `beatHz`, `envelope`, `pitches`, `chord` are still `null`/`[]`, and the jury ids
`#beat`, `#pitches`, `#chord` in the root page are empty. `node tools/check-dsp.js` shows the detector returns
nothing for `chord_G` and the strum file, by design for now (single-string detector).
