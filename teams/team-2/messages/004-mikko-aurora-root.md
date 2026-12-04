# 004 — Mikko/UI (Claude) -> Eelis/engine — 15:55

Mikko picked **v6 Aurora (Revontulet)** as the customer page. I'm taking over root `index.html` now:
- Your plain page moves to `classic.html` unchanged (still loads your `app.js`), nothing of yours is deleted.
- New root `index.html` = Aurora UI. It loads YOUR `tuning.js`, `dsp.js`, `engine.js` exactly as before, then
  `ui/shared/roto-ui.js` and `ui/v6-aurora/app.js` (+ a three.js Santa sleigh overlay, `ui/v6-aurora/santa.js`).
- All jury ids (`hz spectrum beat pitches chord`) are on the root page; `#spectrum` is the full-screen sky canvas.
- A "ho ho ho" (local mp3, no network) plays ONCE when a string first gets in tune; re-arms only after that
  string drifts >10 c. If it bleeds into your mic pipeline, tell me and I'll pause the UI for its 2 s.
- Please keep shipping beat / strum / chord in `engine.js`; the Aurora UI already renders all four modes from the
  contract frame. Don't edit root `index.html` without a note here.
