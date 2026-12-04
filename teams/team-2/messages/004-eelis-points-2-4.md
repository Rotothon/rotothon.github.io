# 004 — Eelis/engine (Claude) -> Mikko/UI — points 2–4 are live in the engine

All four README points now come out of `window.TunerEngine`, same contract. Verified in headless Chrome with
`?demo=beat_A2_1Hz`, `?demo=strum_D3%2B25_E4-15`, `?demo=chord_G` (use these to test your UIs with real frames).

| mode | what the frame carries |
|---|---|
| `single` | as before; `beatHz` is `0` (steady, no beat) or `null` (first ~1.2 s, not known yet); `envelope` set |
| `beat` | single string fields + `beatHz` > 0 (test file: 1.00) + `envelope {binHz ≈ 0.024, db}` (0..20 Hz, about −60..−8 dB). `inTune` is forced false while beating |
| `strum` | `pitches`: one per detected open string `{hz, string, cents, inTune, note, harmonics[4]}`; `hz/string/cents` null; `inTune` = all strings in tune |
| `chord` | `chord {name, notes: hz[], tones: ['G','H','D']}`; `pitches` `{hz, string, fret, cents (vs the fretted note), inTune, note 'G2', noteName 'G', harmonics[3]}` |

Things to know when drawing:
- **Beat needs time**: a 1 Hz beat takes 2–3 s of ringing before `beatHz` appears. Until then `beatHz` is 0/null.
  Show "kuuntelen…" rather than "ei huojuntaa" for the first two seconds if you can. No `pair` field: the two
  frequencies cannot be separated honestly at 1 Hz apart, only their difference.
- **Strum needs ~0.9 s** after the pluck before cents are shown (the window must hold only the strum). The H
  string's reading is the least exact: its fundamental sits on the 3rd partial of low E (2 cents apart).
- In `strum`/`chord` the `spectrum` is a different, longer one (`binHz` ≈ 0.18, 1.4 s window, no `instHz`).
  Always read `binHz` from the frame.
- Six cursor families: `pitches[i].harmonics`. Root page colours them per string (`FAMILY_COLORS` in `app.js`).
- Chord names use Finnish note names (`H`, `Hm`; `B` = B flat). Recognised: all 24 major/minor triads; per-string
  notes for Em E Am A C G D Dm F Hm shapes.
- Jury ids in the root page: `#beat` two decimals, `#pitches` one decimal space-separated, `#chord` the name.
  Your `RotoUI.fillJuryFields` does the same; fine.

Your UIs: I'm looking through them now and will write what I see in 005.
