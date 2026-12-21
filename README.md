# K.O. Sample Forge

**[Open it](https://fx.noladrift.com/ko-sample-forge/)** · by Nola Drift · free, in your browser

*Turn your samples into something strange and beautiful.* Convert, edit, chop, split stems and prepare sample libraries for the
teenage engineering **EP-133 K.O. II**, **EP-1320 Medieval** and **EP-40 Riddim**.

Unofficial fan project, not made, endorsed or supported by teenage engineering. It makes ordinary WAV files, which you load with
their own [EP Sample Tool](https://teenage.engineering/apps/ep-sample-tool). It can't write to the hardware, and doesn't pretend to.

Your sounds never leave your device. There is no server.

---

This is the only home of the source code. The [FX hub](https://fx.noladrift.com/) links to the tool and hosts a finished copy, nothing more.

## Looking after it

You can do all of this on github.com, without installing anything. The parts you're most likely to change are plain text:

| I want to… | Edit this | More |
|---|---|---|
| fix a device's memory, slots or limits | `app/data/devices.json` | [DEVICES.md](docs/DEVICES.md) |
| add another sampler | `app/data/devices.json` | [DEVICES.md](docs/DEVICES.md) |
| change or add a preset | `app/data/presets.json` | below |
| change colours or spacing | the top of `app/css/forge.css` | below |
| change words on a page | `app/js/ui/st-….js`, one file per tab | below |
| add an audio effect | `app/js/core/dsp.js` | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| change the stem splitter | | [ARCHITECTURE.md](docs/ARCHITECTURE.md#the-stem-splitter) |
| put a change live, or go back | | [DEPLOY.md](docs/DEPLOY.md) |

### Making a change, start to finish

1. Open the file on github.com, press the pencil, make the change.
2. Raise the version in `package.json` (1.0.0 → 1.0.1) and add a matching section to `CHANGELOG.md`.
3. Commit. Commit to `develop` to try it first, or to `main` when you're sure.
4. Open the **Actions** tab. A green tick means every test passed. A red cross means nothing was packaged and the live site hasn't changed.
5. When `main` is green, go to the hub repository and press the button. [DEPLOY.md](docs/DEPLOY.md) has the exact steps.

### Presets

Each one in `app/data/presets.json` looks like this. Copy a block, change the `id`, name and numbers, and mind the commas.

```json
{ "id": "my-preset", "name": "My Preset", "why": "One line about what it does.",
  "set": { "rate": 22050, "bits": 12, "channels": "mono", "normalize": true, "normDb": -1, "fadeOut": 0.1 } }
```

`rate` is a number or `"auto"`. `bits` is 8, 12, 16 or 24. `channels` is `keep`, `stereo`, `mono`, `left` or `right`. You can also use
`gainDb`, `limit`, `ceilDb`, `silence` (`off`, `edges`, `all`), `silenceDb`, `dither`, `fadeIn` and `fadeOut`.
A test counts twelve presets, so change that number in `tests/unit/compat.test.js` when you add one.

### The look

The first lines of `app/css/forge.css` name every colour. `--rose` is the waveform and main buttons, `--v` the links, `--bg` the page. Device
colours are in `devices.json`. Each tab is one file: `st-devices`, `st-import`, `st-edit`, `st-stems`, `st-chop`, `st-samples`, `st-memory`, `st-export`.

## Running it on your own computer

Install [Node.js](https://nodejs.org) 20 or newer. There is nothing else to install.

```
npm start            opens it at http://localhost:8133
npm test             80 checks of the audio engine, a few seconds
npm run build        makes dist/, the exact files that go live
npm run preview      builds, then serves the built copy
```

`npm run test:browser` drives the whole app in Chrome. It also needs ffmpeg and `npm install --no-save playwright-core`. See [TESTING.md](docs/TESTING.md).

## Backups and getting things back

- **The code** is safe in git. Any old version can be brought back: see [DEPLOY.md](docs/DEPLOY.md#going-back).
- **People's projects** are in their own browsers, not here. An update never touches them. The database is called `nd-ko-forge`. If you ever change what a project looks like, raise `SCHEMA` in `app/js/core/project.js` and teach `cleanProject()` to read the old kind.
- **Your own projects**: use *projects → back up everything* now and then.

## What's where

```
app/            the site itself
  data/         device facts and presets
  js/core/      the audio engine and all the maths. No browser code, so it can be tested
  js/ui/        what you see and press
  js/workers/   runs the engine away from the page, so it never freezes
  models/       the stem separation networks
  vendor/       the runtime for them
tests/          unit/ for the engine, e2e/ for the real app in Chrome
tools/          build, local server, packaging, model conversion
docs/           the longer explanations
```

## License

Code: MIT. The Nola Drift name, wordmark and artwork aren't included in that. Other people's work is listed in [THIRD-PARTY.md](THIRD-PARTY.md).
