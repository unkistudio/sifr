# Sifr Visualiser

[![CI](https://github.com/unkistudio/sifr-visualiser/actions/workflows/ci.yml/badge.svg)](https://github.com/unkistudio/sifr-visualiser/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/unkistudio/sifr-visualiser)](https://github.com/unkistudio/sifr-visualiser/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20macOS-lightgrey)](#download)

A desktop app that turns one or more tracks, a background image and two lines of text
into an HD music visualiser video. Everything runs locally — no upload, no account, no
server.

<p align="center">
  <img src="docs/screenshots/app.webp" alt="Sifr Visualiser during playback: a neon spectrum ring around the spinning artwork, the now-playing title and waveform, the playlist and the style controls">
</p>

## Download

Grab the latest build from [Releases](https://github.com/unkistudio/sifr-visualiser/releases/latest).

| Platform | Asset | Notes |
| --- | --- | --- |
| Windows 10/11 (x64) | `Sifr-Visualiser-<version>-setup.exe` | Unsigned; SmartScreen may warn on first run. |
| Linux (x64) | `Sifr-Visualiser-<version>-x86_64.AppImage` | Needs FUSE 2 on Ubuntu 24.04; see [Linux](#linux). |
| macOS (Intel / Apple Silicon) | `Sifr-Visualiser-<version>-universal.dmg` | Unsigned universal build; see [macOS](#macos). |

Every release includes `SHA256SUMS.txt` for verifying downloads.

## What it does

1. Drop in one or more audio files (MP3, WAV, FLAC, M4A, OGG, Opus), a background image,
   and an optional transparent logo.
2. Each track's title and artist are read from its ID3 tags where available, and stay
   editable.
3. A neon spectrum ring is built from the audio: 64–256 mirrored ticks with bass-driven
   scale, onset pulses, peak-hold caps and bloom — or a single smooth waveform ring with
   no gaps. The artwork sits in the centre as a slowly rotating disc, washed through a
   filmic composite.
4. A now-playing block along the bottom carries the title, artist, track waveform and a
   glowing song timeline — all driven by the playhead — with an optional logo in any
   corner.
5. Build a mix in the playlist under the preview by adding, reordering and removing
   tracks, with a gap between tracks and a per-track title/artist that fades in and
   out automatically.
6. Run a manual **Check AI** on any track — a small local model estimates whether it
   came from Suno, Udio or a similar generator.
7. Preview it live, then export the whole mix to MP4 (or WebM) at 1080p, 30 or
   60 fps. Copy a chapter-ready YouTube description and generate a 1280×720 thumbnail.

## Requirements

- Windows 10 or 11 (x64), a 64-bit Linux distribution via the AppImage, or macOS 12+
  (Intel or Apple Silicon)
- WebGL 2 and WebCodecs, both of which ship with Electron's Chromium
- No bundled media binaries. WebM export uses WebCodecs and mediabunny; Linux MP4
  export can use an FFmpeg installed on your system.

## Commands

Node 24 is required to build (see `.nvmrc`).

```
npm ci
npm run dev        # Electron + Vite with hot reload
npm run typecheck  # tsc --noEmit
npm run build      # build main, preload and renderer into out/
npm run dist       # package for the current OS
npm run dist:win   # Windows NSIS installer in release/
npm run dist:linux # Linux AppImage in release/
npm run dist:mac   # macOS universal DMG/ZIP in release/ (run on macOS)
```

## Linux

`npm run dist:linux` writes an AppImage to `release/`:

```
chmod +x release/Sifr-Visualiser-*.AppImage
./release/Sifr-Visualiser-*.AppImage
```

On Ubuntu 24.04 the AppImage runtime needs FUSE 2 (`sudo apt install libfuse2t64`).
Without it, run `./release/Sifr-Visualiser-*.AppImage --appimage-extract-and-run`.

Chromium on Linux normally exposes VP9 and Opus encoders but not H.264 or AAC, so
Sifr Visualiser's built-in encoder produces WebM on Linux. For an Instagram/TikTok-compatible
H.264/AAC MP4, Sifr Visualiser can use an FFmpeg you install yourself:

```
sudo apt install ffmpeg        # Ubuntu/Debian
sudo dnf install ffmpeg        # Fedora, after enabling RPM Fusion
sudo pacman -S ffmpeg          # Arch
```

The binary must include `libx264` and `aac`. Sifr Visualiser ships no FFmpeg; if it is missing or
lacks those encoders, MP4 is disabled and Sifr Visualiser exports WebM. The dock shows an install
hint when that happens.

## macOS

`npm run dist:mac` produces a universal DMG and ZIP in `release/` that run on both
Intel and Apple Silicon Macs. The published builds are unsigned and not notarised, so
macOS blocks the first launch. Right-click the app and choose **Open**, or clear the
quarantine flag:

```
xattr -dr com.apple.quarantine "/Applications/Sifr Visualiser.app"
```

H.264 and AAC encoding use the WebCodecs implementation in Electron's Chromium, so MP4
export works without a system FFmpeg.

## Single tracks and mixes

Use the **Single / Mix** switch at the top of the Tracks section on the left. Single
mode is the original one-track workflow; Mix mode adds the playlist. Switching keeps
both sides, and a single track is carried into the mix (and vice versa) when the other
side is empty.

In Mix mode, add several tracks with the **Add tracks** area on the left, using
multi-select or drag/drop. The playlist sits under the preview: drag rows or use the
arrow buttons to reorder, click a row to edit its title and artist, and adjust the gap
and loudness in the left rail. The overlay switches to each track's title/artist with a
short fade, and the timeline marks the track boundaries. The background image, logo and
visual style are shared by the whole mix. Loudness normalisation is available as a
toggle (off by default) to even out volume differences between tracks. Use the playlist
chevron to collapse it when you want more room for the preview, or the expand control to
grow it to three-quarters of the stage while reordering.

![Mix playlist with three tracks, the transport bar and per-track reorder controls](docs/screenshots/mix-playlist.webp)

Mixes are limited to **90 minutes in total**, including gaps. A warning appears
above **60 minutes** because every track is decoded and kept in memory for instant
seeking and export. Tracks that would cross the hard limit are rejected. Single mode
keeps the normal per-file size limit.

## AI check

Each track has a **Check AI** action — in the track editor, or the small **AI** button
on a mix row. It runs locally on the first five minutes of the track and never uploads
anything.

The detector is a 3,585-weight logistic regression over a *fakeprint*: the average
1–8 kHz spectrum with its lower envelope removed. Neural vocoders used by Suno and Udio
leave regular peaks there, which human recordings do not.

Results are shown as:

- **AI %** — likely AI-generated
- **AI? %** — possible, inconclusive
- **No signal** — no AI signature found
- **Too short** — under ten seconds

The check is manual and cached for the session; saving a project keeps the result. It
only recognises generators whose decoder architecture resembles the training data
(Suno through v5 and Udio through v1.5). It can be wrong on heavily processed,
remastered or solo-acoustic human music. Treat it as an estimate, never as proof of
authorship.

![AI check result in the track editor showing "No signal"](docs/screenshots/ai-check.webp)

## Projects

**Save** writes the whole session — tracks, artwork, logo, mix order, titles, style
and export settings — to a single `.sfr` file. The media is embedded, so a project
still opens after the originals have moved, and nothing is written anywhere except
the path you pick in the dialog.

**Open** restores a project by re-decoding and re-analysing the audio with the usual
progress overlay. You can also open one with `Ctrl/Cmd+O`, by dragging a `.sfr` onto
the window, or by double-clicking a `.sfr` once the packaged app has registered the
file type. `Ctrl/Cmd+S` saves.

## YouTube

The YouTube section in the left rail has two tools.

**Copy YouTube description** copies a chapter-ready tracklist:

```
0:00 Artist - Title
4:08 Artist - Title
7:30 Artist - Title
```

Timestamps come first so YouTube can turn them into clickable chapters. The optional
**Include name** checkbox adds the mix name as a header. A hint appears when the
mix will not meet YouTube's 3-chapter / 10-second chapter rules.

**Generate thumbnail** builds a 1280×720 JPEG from the current artwork, logo and
title — the track title in Single mode, the mix name in Mix mode. It uses
a blurred, dimmed artwork background with the logo top-left and the title bottom-left.
The preview can be saved or copied to the clipboard, and its background blur, logo size
and title size can be adjusted before saving.

![YouTube thumbnail generator preview showing the mix name, track count and logo](docs/screenshots/thumbnail.webp)

## Output

| Setting | Value |
| --- | --- |
| Aspect | 16:9 (1920×1080), 9:16 (1080×1920), 1:1 (1080×1080) |
| Frame rate | 30 or 60 fps |
| Video | H.264 High profile via WebCodecs, or libx264 via system FFmpeg on Linux (VP9 fallback) |
| Audio | AAC via WebCodecs or FFmpeg (Opus fallback), streamed from the decoded source |
| Container | MP4 (native or via system FFmpeg), with WebM as the fallback |
| Length | One video for the whole mix, up to 90 minutes |

Bitrate scales with pixel rate, so 1080p30 lands near 9 Mbps and the portrait and square
outputs keep the same quality per pixel.

![Portrait 9:16 preview showing the visualiser laid out for vertical video](docs/screenshots/portrait.webp)

Codecs are negotiated at export time, not assumed. Every rung is verified with
`VideoEncoder.isConfigSupported` / `AudioEncoder.isConfigSupported` using the exact
resolution, frame rate and bitrate that will be encoded — including the AAC bitrate ladder
(320 → 256 → 192 → 160 kbps) and the H.264 profile/level ladder. On Linux, where Chromium
usually lacks H.264 and AAC, Sifr Visualiser checks for a system FFmpeg and renders WebM before
transcoding it to H.264/AAC MP4. The FFmpeg path uses H.264 High, `yuv420p`, CRF 18,
AAC-LC at 128 kbps/48 kHz and `+faststart` so the result fits Instagram's limits. The
dock shows the path that will be used.

## How it works

The whole product rests on one rule: **every frame is a pure function of its timestamp.**
There is no `requestAnimationFrame` clock in the render path and no random number without
a fixed seed, so the preview and the exported file agree exactly.

```
audio file
  └─ decode (Web Audio, 48 kHz) ──► mono PCM
        └─ analysis (offline, once)
              ├─ FFT 2048 / hop 512 → 72 log bands
              ├─ attack/release smoothing + decaying peaks
              ├─ spectral flux → onset envelope
              ├─ bass band energy
              └─ peak waveform (400 buckets, for the timeline)
                    │
artwork ── palette (k-means) ──┤
                              ▼
   scene pass (HDR target): background · disc · ring · particles
                              │
                              ├─ bright pass ── ½ res ── blur H/V
                              │                     └─ downsample ── ¼ res ── blur H/V
                              ▼
   composite: scene + bloom · chromatic aberration · vignette · grain
                              │
                              ▼
   2D composite: waveform · timeline · title & artist (crisp, unbloomed)
```

The overlay is painted after post-processing on purpose — bloom and aberration never touch
the type, so it stays sharp while everything behind it glows.

A 3½ minute track is about 12,600 frames at 60 fps. Frames stream one at a time into the
encoder, so video memory stays flat regardless of length. For mixes, the decoded
audio for every track stays in memory so seeking is instant; that is why the total length
is capped.

## Layout

```
src/
  main/            window, dialogs, IPC, positioned file writes
  preload/         contextBridge surface (no node in the renderer)
  shared/          IPC types shared by both sides
  renderer/src/
    core/audio/    decode, FFT, analysis, ID3 tags, timeline, playlist playback
    core/audio/ai/ fakeprint extraction and the AI-check model
    core/artwork/  image loading, k-means palette extraction
    core/render/   shaders, framebuffers, scene orchestration, overlay typography
    core/export/   codec probing, frame loop, muxing
    core/project/  .sfr manifest and media container
    components/    the single-window UI
    store.ts       application state (zustand)
```

## Privacy

Files are read only after you pick them: the main process keeps an allow-list of paths
returned by the open and save dialogs, and refuses everything else. Nothing leaves the
machine.

## Releasing

Releases are tag-driven. The release workflow checks that the tag matches the version
in `package.json`, builds Windows, Linux and macOS, and attaches the installers,
`latest*.yml` metadata and `SHA256SUMS.txt` to a GitHub Release.

```
npm run release:patch   # or release:minor / release:major
git push --follow-tags
```

For the first public release the version is already `0.1.0`, so tag it directly:

```
git tag -a v0.1.0 -m "Release v0.1.0"
git push origin v0.1.0
```

## Contributing

Bug reports and pull requests are welcome. Run `npm ci`, `npm run typecheck` and
`npm run build` before opening a PR. There is no automated test suite yet.

## License

Sifr Visualiser is released under the [MIT License](LICENSE). Third-party components, their
licences and the full OFL/MPL texts are listed in [NOTICE.md](NOTICE.md) and
[`licenses/`](licenses/).
