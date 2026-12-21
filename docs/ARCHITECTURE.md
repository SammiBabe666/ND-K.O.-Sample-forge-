# How it works inside

Plain JavaScript modules, no framework, no bundler, no packages to keep up to date. That's on purpose: it should still open in ten years.

## Audio

```
your file ─▶ stored untouched in IndexedDB
          └▶ decoded ─▶ audio-worker: kept as numbers, never written to
                          │
settings ─────────────────┴▶ dsp.process() ─▶ preview (heard) or writeWav() (exported)
```

Editing changes settings, never audio. Preview and export run the same `process()`, so what you hear is what you get. The steps, always in this order:

start and end → channels → backwards → silence → longest length → sample rate → level and normalize → limiter → fades → bit depth

- **Decoding.** WAV and AIFF are read by this app (`core/wav.js`, `core/formats.js`). FLAC, MP3 and M4A are read by the browser, but only after their header has been checked for the real sample rate. Otherwise the browser would resample them silently.
- **Sample rate.** Windowed-sinc resampling (Kaiser window, 32 crossings each side). Going down, it filters first, so high sounds don't fold back as false tones (below -80 dB in the tests).
- **12-bit** is a simulation: 4,096 levels in a 16-bit file. No widely readable 12-bit WAV exists.
- **Slices** share one normalize level, taken from the whole break, so they keep their balance.
- **Memory.** Only the worker holds decoded audio, and it forgets the least recently used files past 600 MB (120 on phones). They're decoded again when needed.
- **Why no AudioWorklet?** Those are for effects that must run live. Here every sound is finished in the background before it plays, which is exact and lighter on phones.

### Adding a processing step

1. Write a function in `core/dsp.js` that takes `{ rate, ch }` and returns a new one. Don't change the input.
2. Call it in `process()`, at the right place in the order. Add its setting to `DEFAULT_OUT`.
3. Allow the setting in `cleanOut()` in `core/project.js`, or it will be dropped when a project loads.
4. Add a control in `ui/panels.js`. `data-s="out.yourSetting"` is all it takes to connect it. Use `data-t="num"` or `"bool"`.
5. Add a test in `tests/unit/dsp.test.js`.

## The stem splitter

The networks are Spleeter by Deezer (MIT), a model for each stem. `core/separate.js` turns sound into a spectrogram, asks each network how much of every point belongs to its stem, and uses the answers as masks. The masks always add up to one, so the stems add back up to the original.

- **Fast**: 2 networks (vocals, everything else). **Standard**: 4. **Finest**: 4, with every block overlapping the next by half.
- It runs on the graphics chip (WebGPU) when there is one, otherwise the processor. If the chip fails part-way it switches and carries on.
- The models are 8-bit packed to save download (11 MB each). On a real song that changes the result by about -37 to -51 dB, far less than the network's own mistakes.
- Limits: 44,100 Hz, and detail up to 11 kHz. Above that it follows the top band it can hear.
- To rebuild the models, run `tools/convert-spleeter.py`. `--check` compares them with the original.
- To use a different network, change `core/separate.js` (its block size and stems) and `workers/stem-worker.js`, and check its license first. Many separation models aren't free to share.

Nothing is sent anywhere. If you ever add an online service, say so clearly on the page before anything is uploaded. The security policy at the top of `index.html` blocks it until you change that too.

## Saving

IndexedDB `nd-ko-forge`: `projects` (settings), `files` (originals), `presets`. My Workshop's own database is never touched. A list of project names is copied to `localStorage` under `nd-ko-forge:projects`, which is all the hub's My Workshop page reads.

Everything loaded or imported goes through `cleanProject()`, which repairs or refuses it. Text is escaped by the `html` helper in `ui/dom.js`: always use it.
