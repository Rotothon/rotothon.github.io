# UI <-> engine contract

All UI prototypes in `ui/vN-*/` only use `window.RotoUI` (`ui/shared/roto-ui.js`).
RotoUI uses the real engine when `window.TunerEngine` exists, otherwise a synthetic demo.

## What the engine (Eelis) should expose

```js
window.TunerEngine = {
  start(): Promise<void>,          // called from a tap (iPhone Safari): opens mic, AudioContext
  onFrame(cb: (frame) => void),    // ~60 fps, one frame object per animation frame
};
```

## Frame object

| field | type | meaning |
|---|---|---|
| `mode` | `'single' \| 'beat' \| 'strum' \| 'chord' \| 'silent'` | what the engine thinks is happening |
| `level` | 0..1 | signal level (for "listening" animations) |
| `hz` | number \| null | detected fundamental (single string) |
| `string` | `{index 0..5, name 'E'/'A'/'D'/'G'/'H'/'E', note 'E2', hz, label '6'..'1'}` \| null | nearest string |
| `cents` | number \| null | offset from that string, − flat / + sharp (raw, UI does its own light smoothing) |
| `inTune` | bool | |
| `harmonics` | number[] | Hz of 1×, 2×, 3×… cursor family |
| `spectrum` | `{binHz, db: Float32Array, minDb, maxDb}` | magnitude spectrum, bin i = i·binHz Hz |
| `beatHz` | number \| null | beat frequency |
| `envelope` | `{binHz, db}` \| null | envelope spectrum (0..~20 Hz) |
| `pair` | `[{hz,label},{hz,label}]` optional | the two beating tones |
| `pitches` | `[{hz, string, cents, inTune}]` | strum/chord detected fundamentals |
| `chord` | `{name, notes: number[]}` \| null | recognised chord |

UIs write the jury fields with `RotoUI.fillJuryFields(frame)`: `#hz #beat #pitches #chord` (+ `#spectrum` canvas).
