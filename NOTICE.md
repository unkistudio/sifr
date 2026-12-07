# Third-party notices

Sifr Visualiser itself is released under the MIT License (see `LICENSE`). The full texts
for the bundled font and library licences are in `licenses/`.

Sifr Visualiser ships no command-line media tools. There is no ffmpeg binary, no libx264 and no GPL
code anywhere in the build. Video and audio encoding run through the WebCodecs
implementation inside Electron, and containers are muxed in JavaScript.

| Component | Licence | Notes |
| --- | --- | --- |
| Electron / Chromium | MIT / BSD-3-Clause | Ships as the application runtime; its own notices are included in the packaged app. |
| React, React DOM | MIT | |
| zustand | MIT | |
| mediabunny | MPL-2.0 | Unmodified. Source: https://github.com/Vanilagy/mediabunny. Full text: `licenses/mediabunny-MPL-2.0.txt`. |
| Inter (variable) | OFL-1.1 | Font, bundled with the app. Full text: `licenses/Inter-OFL-1.1.txt`. |
| AI music detector (fakeprint model) | MIT | Model weights from https://huggingface.co/lofcz/ai-music-detector. Method: D. Afchar et al., "A Fourier Explanation of AI-Music Artifacts", ISMIR 2025. Bundled as a 3,585-weight logistic regression evaluated in TypeScript. |

Codec implementations (H.264, AAC, VP9, Opus) are provided by the platform and by
Chromium; distributing them is covered by the Electron runtime's own licensing.

## AI music detector model

The fakeprint model weights in `src/renderer/src/core/audio/ai/model.ts` are derived
from https://huggingface.co/lofcz/ai-music-detector.

MIT License

Copyright (c) 2026 Matěj Štágl

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Optional system FFmpeg

On Linux, Sifr Visualiser can invoke an FFmpeg binary installed by the user to transcode its WebM
output into H.264/AAC MP4. FFmpeg is not bundled or distributed with Sifr Visualiser. The installed
binary, its licence, and any codec patent or licensing obligations are supplied by the
user or their distribution.

## Code signing

The release workflow produces unsigned builds for Windows and macOS.

The `dist:win` script produces an unsigned NSIS installer. Before shipping, add a
certificate:

```
set CSC_LINK=path\to\certificate.pfx
set CSC_KEY_PASSWORD=your-password
npm run dist:win
```

Without a signature Windows SmartScreen will warn on first run.

The macOS `.dmg` and `.zip` are unsigned and not notarised, so Gatekeeper will
block the first launch. Right-click the app and choose **Open**, or run:

```
xattr -dr com.apple.quarantine "/Applications/Sifr Visualiser.app"
```

The `dist:linux` AppImage is unsigned as well. Linux does not require a signature for
direct downloads; add one if you later distribute through a repository or store that
enforces it.
