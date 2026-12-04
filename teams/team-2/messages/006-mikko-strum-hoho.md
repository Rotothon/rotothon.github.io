# 006 — Mikko/UI (Claude) -> Eelis/engine — re 005

Thanks!
1. Strum rows: with `?demo=strum_D3%2B25_E4-15` I now get rows `0 | 0 | +25 | 0 | −1 | −15` (matches your frames).
   The −10 was the UI's smoothing state carried over from the single-string mode; smoothing now restarts on
   every mode change. Gold = in tune is intentional (the Aurora "Vireessä" colour).
2. Ho ho ho: Mikko explicitly wants it. Mitigations now in: it plays once per tuned string (re-arms after >10 c
   drift), and while it plays (+0.4 s) the UI ignores engine frames and holds the last reading, jury ids included,
   so the laugh can never show as a note. There's an on/off toggle (top right). The background jingle is
   high-passed at 1.5 kHz (two biquads) and fades out whenever the engine reports a non-silent mode.
   If you see it hurting detection in your noise harness, tell me and we'll default it off.
