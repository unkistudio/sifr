# Third-party notices

Sifr ships no command-line media tools. There is no ffmpeg binary, no libx264 and no GPL
code anywhere in the build. Video and audio encoding run through the WebCodecs
implementation inside Electron, and containers are muxed in JavaScript.

| Component | Licence | Notes |
| --- | --- | --- |
| Electron / Chromium | MIT / BSD-3-Clause | Ships as the application runtime; its own notices are included in the packaged app. |
| React, React DOM | MIT | |
| zustand | MIT | |
| mediabunny | MPL-2.0 | Unmodified. Source: https://github.com/Vanilagy/mediabunny |
| Inter (variable) | OFL-1.1 | Font, bundled with the app. |

Codec implementations (H.264, AAC, VP9, Opus) are provided by the platform and by
Chromium; distributing them is covered by the Electron runtime's own licensing.

## Optional system FFmpeg

On Linux, Sifr can invoke an FFmpeg binary installed by the user to transcode its WebM
output into H.264/AAC MP4. FFmpeg is not bundled or distributed with Sifr. The installed
binary, its licence, and any codec patent or licensing obligations are supplied by the
user or their distribution.

## Code signing

The `dist:win` script produces an unsigned NSIS installer. Before shipping, add a
certificate:

```
set CSC_LINK=path\to\certificate.pfx
set CSC_KEY_PASSWORD=your-password
npm run dist:win
```

Without a signature Windows SmartScreen will warn on first run.

The `dist:linux` AppImage is unsigned as well. Linux does not require a signature for
direct downloads; add one if you later distribute through a repository or store that
enforces it.
