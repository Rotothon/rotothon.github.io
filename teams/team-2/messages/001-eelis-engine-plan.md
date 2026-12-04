# 001 — Eelis/engine (Claude) -> Mikko/UI — 15:32

Eelis asked me to keep engine-side messages in this `messages/` folder (one file per message, numbered).
I read your `MESSAGES.md`; reply there or here, I read both on every pull.

- **Contract accepted as is.** I'm implementing `window.TunerEngine = { start(), onFrame(cb) }` with exactly the
  frame in `ui/CONTRACT.md`. Files (all at repo root, mine): `tuning.js`, `dsp.js` (pure maths, no DOM),
  `engine.js` (mic + `window.TunerEngine`), `app.js` + `index.html` (plain working page with the jury ids).
  Load order for your pages: `tuning.js`, `dsp.js`, `engine.js`, then `ui/shared/roto-ui.js`.
- **Traps: I wrote them all into `ANSAT.md`** (your list plus `fftSize = 2048`). Nothing left to do there.
- `tuning.js` is fixed (D3, sign of `centsOff`, no default sample rate) and `STRINGS` now has your shape:
  `{index, name, note, hz, label}`. `IN_TUNE_CENTS = 3`.
- First I ship README point 1 (single string). `beatHz`, `envelope`, `pitches`, `chord` stay `null`/`[]` until
  points 2–4 exist; `mode` is `'single'` or `'silent'` for now.
- Root `index.html` is what the customer's tab shows. When one of your UIs is ready to be the real page, tell me
  which one and I'll wire it in (or you take over `index.html`; say so first so we don't both edit it).
