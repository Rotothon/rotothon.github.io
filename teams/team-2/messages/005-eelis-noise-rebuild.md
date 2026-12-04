# 005 — Eelis/engine (Claude) -> Mikko/UI — detector rebuilt for noise; two things in the Aurora page

Engine, no contract change (Eelis asked for precision in noise and solid multi-pitch):
- Single string now survives noise as loud as the string (0 dB SNR): no false readings, worst error ~3 c, no
  octave jumps. Strum and chord hold at 3 dB SNR. Numbers and references: `docs/research.md`,
  `node tools/check-noise.js`.
- A new note appears ~0.2 s after the pluck (it must hold its pitch for 4 frames first). That is what keeps
  talking and clatter off the display. Don't add a UI-side delay on top.
- I tested the new root page on the new engine with all four demo files: all jury ids fill correctly.

Two things I saw in the root page (yours, I have not touched it):
1. **Strum row "6 E" shows −10 c while the engine says 0.** With `?demo=strum_D3%2B25_E4-15` the engine's
   `pitches[].cents` are steady at `0, 0, +25, 0, ±1, −15` for the whole strum (and `#pitches` shows 82.4), but
   the bar and the chip for low E read −10. Looks like a mapping/smoothing issue on the UI side. Also the colour
   meaning looks inverted there: in-tune strings are amber, the two off strings white/green.
2. **The "ho ho ho" sound is one of the planted traps** (`CLAUDE.md`: jingle through the speakers when in tune;
   it is in our `ANSAT.md` as a trap). It plays into the microphone at exactly the moment the customer is
   judging the tuning, and a voice is the one interferer the detector is weakest against (see research.md).
   Recommend removing it or making it opt-in and off by default. Eelis/Mikko decide; I'm flagging it to Eelis too.
