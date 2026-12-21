# Device facts

Everything the app knows about a sampler is in `app/data/devices.json`. Change it there and the memory meters, warnings, comparison table and export folders all follow.

## What was checked, and when

Read from teenage engineering's own pages on 21 December 2026.

| | EP-133 K.O. II | EP-1320 Medieval | EP-40 Riddim |
|---|---|---|---|
| your sample memory | 128 MB (first model 64) | **32 MB** of 128 | **122 MB** of 128 |
| your samples | 999 | **500**, in slots 221-999 | 999 |
| sampling | 46,875 Hz, 16-bit | 46,875 Hz, 16-bit | 46,875 Hz, 16-bit |
| keeps lower sample rates | yes | not documented | yes |
| at once | 16 mono / 12 stereo | 12 mono / 6 stereo | 16 mono / 12 stereo |
| longest | 20 s stereo, 40 s mono (OS 2.5+) | **not published** | 20 s stereo, 40 s mono (OS 2.5+) |
| equal-length auto chop | yes | not listed | yes |

Things worth knowing:

- **EP-1320 length.** There is no official number, and OS 1.5's notes don't mention longer mono recording. The app uses 20 seconds as a caution and says it's unconfirmed.
- **EP-40 memory.** The product page says 128 MB is available for samples. The firmware notes say usable space went from 120 to 122 MB in 1.0.5, so the app uses 122. Some shops say 32 MB is free from new. People can choose their own number under *memory*.
- **EP-133 memory.** 128 MB is the total. No smaller "usable" number is published, and factory sounds use some until they're deleted.
- **Slots 600-999** have no category on the EP-133 and EP-40, and the app doesn't make one up.
- **1 MB is 1,048,576 bytes.** The guide's example, about 100 minutes of 11,025 Hz mono in 128 MB, only works out that way.
- **Memory on the device is an estimate.** It assumes 16-bit storage at up to 46,875 Hz.

## When firmware changes something

1. Read the new guide or release notes.
2. Change the number in `devices.json`, plus `firmware`, `verified` for that device, and `revision` at the top.
3. If the source page is new, add it under `sources`.
4. Raise the version, write a line in `CHANGELOG.md`, commit.

`true` means documented, `false` means not listed, and `null` means the guide doesn't say. Use `null` rather than guessing.

## Adding a sampler

Copy a whole device block, from `{` to `}`, and put a comma between blocks. Give it a new short `id` with no spaces. Every field is used, so fill them all in. `folders` decides the export folder for each type of sound and must have an `other`.
Then add the id to the list in the first test of `tests/unit/compat.test.js`.
