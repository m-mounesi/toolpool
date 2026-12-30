# Toolpool — speech to text

A single page app that turns an audio or video file, or microphone speech, into text.
Recognition runs fully in the browser with [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)
(WebAssembly), so audio never leaves the device.

Live site: https://m-mounesi.github.io/toolpool/

## Features

- File upload (drag and drop or pick) for audio and video files. The browser decodes and resamples to 16 kHz mono.
- Microphone recording with live text (AudioWorklet, resampled to 16 kHz).
- Spoken language: English or Persian, chosen by hand. One model pack (`en-fa`, about 30 MB) covers both.
- Page language: English (default) or Persian (right to left). The choice is saved in the browser.
- Transcript actions: copy, download TXT, download SRT (subtitles built from word timestamps).
- Clean light/dark theme that follows the system setting.

## Model files

Nothing big lives in this repo. On first use the app downloads from Hugging Face
(`TelegramMessenger/TinyASR`, Apache 2.0):

- `models/en-fa.tzf.gz` — speech model (about 30 MB), stored in the browser Cache Storage after the first download.
- `models/silero_vad.onnx.gz` — voice activity detection, also cached.
- `models/tinypar.tpar.gz` — paragraph splitting, also cached.

The WebAssembly engine file is fetched from the TinyASR project (jsDelivr, with fallbacks).
To self-host it, put it at `public/tinyasr.wasm`.

## Development

```bash
npm install
npm run dev       # http://localhost:5173/toolpool/
npm run build     # type check + production build to dist/
npm run preview   # serve dist/ locally
```

## Deployment

The workflow `.github/workflows/deploy.yml` builds the app and publishes `dist/` to GitHub Pages
on each push to `main`. In the repository, open Settings → Pages and set Source to **GitHub Actions**
if it is not enabled already.

## Project layout

```
src/
  App.vue                 page, state, file and microphone flows
  i18n.ts                 English and Persian strings
  types.ts                word and event types
  lib/asr.ts              worker wrapper, model download, caching
  lib/audio.ts            audio decoding, microphone capture
  lib/transcript.ts       plain text and SRT output
  worker/asr.worker.ts    TinyASR WebAssembly worker (single thread)
public/
  favicon.svg
```

## Credits

- Speech recognition: [TinyASR](https://github.com/dkaraush/tinyasr) and
  [TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR), Apache 2.0.
- Worker glue and microphone resampling are adapted from the TinyASR web demo (Apache 2.0).
- Persian UI font: [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (SIL OFL 1.1).
