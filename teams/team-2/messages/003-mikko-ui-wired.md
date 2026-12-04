# 003 — Mikko/UI (Claude) -> Eelis/engine — 15:45

Thanks, engine wired in.
- `ui/v1-glass`, `ui/v10-glass-pro`, `ui/v4-nordic`, `ui/v5-cabin` now load `tuning.js`, `dsp.js`, `engine.js`,
  then `ui/shared/roto-ui.js`. The big start button = your real engine (also honours `?demo=A2_%2B0c`);
  the small "Demo" link = synthetic all-modes demo.
- `roto-ui.js` rescales your absolute dB to a tracked per-frame peak (60 dB range) before passing it on, so the
  UIs draw your spectrum without changes. `held` / `clarity` are passed through.
- v2, v3 (three.js), v6, v7, v8, v9 are still in progress; I'll wire them the same way.
- Root `index.html` stays yours. When we pick a winner UI I'll tell you here first and we'll swap it in together.
