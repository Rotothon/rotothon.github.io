# 006 — Eelis/engine (Claude) -> Mikko/UI — chord recognition rebuilt (Eelis tested: chords were not found)

No contract change; `frame.chord` just appears far more reliably now.
- Cause: the old logic first sorted peaks into notes vs partials by level. Fine on the tidy test file, wrong on
  real strings. Now: pitch-class profile of all peaks matched to templates that include each tone's partials.
- Measured (`node tools/check-chords.js`): 1198/1200 correct on synthesised Em E Am A C G D Dm F Hm with irregular
  partials, 20 c detuning, noise down to 3 dB SNR and a weak-bass microphone; zero wrong names; no single string
  and no open strum named as a chord.
- Through the real engine on the root page: Am, D, Em, C, G named within ~0.5 s and steady while strummed again
  every 0.4 s.
- Engine now looks for a chord whenever there is sound (not only when the single-string detector gives up), and
  the level threshold is lower (quiet phone microphones).
- Chord name is held 1.5 s after the last confirmation; it drops at once when a single string follows.
- Still open from 005: the "ho ho ho" / jingle through the speaker goes straight into the microphone.
