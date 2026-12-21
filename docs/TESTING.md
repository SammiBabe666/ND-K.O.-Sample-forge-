# Tests

`npm test`: 80 checks on the engine. Sample rates, bit depths, fades, limiter, silence, chopping, tempo, memory maths, device warnings, damaged files, ZIPs, stem maths.

`node tests/e2e/run.js [folder] [a song]`: opens the real app in Chrome, imports real files in every format, presses the buttons, then opens the exported files and measures them. It covers 300 samples at once, lengths around 20 and 40 seconds, a set too big for the EP-1320, saving and reopening, backups, a phone-sized screen, and the real stem networks. It also fails if the page contacts anything but its own site and Google Tag Manager.

Google's scripts are blocked during tests, so test runs never count as visitors.

GitHub runs both on every change, using the built copy.

## What a computer can't test

Do these by hand now and then:

- a real iPhone: import from Files, play with the silent switch on, export and share, split a short stem
- loading an export with the EP Sample Tool, and listening on the hardware
- whether the samplers read the loop points in a WAV
