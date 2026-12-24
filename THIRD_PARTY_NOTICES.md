# Third-party notices

## Code adapted for this repository

| Project | Licence | Files |
|---|---|---|
| [ReelChain](https://github.com/p-j-code/reelchain-studio) | MIT, by the same copyright holder as this repository, see [LICENSE](LICENSE) | Parts of `src/render/` |

## Media in this repository

There are no stock photos, recordings or font files here.

- The music and effects in `assets/audio/` are synthesised from sine waves and noise by `scripts/generate-audio.ts`.
- The pictures in `docs/images/` are output of this program in mock mode.

## Fonts

npm installs the fonts, and they are embedded in the pictures and videos that the program renders.

| Font | Package | Licence |
|---|---|---|
| [Inter](https://github.com/rsms/inter), copyright 2016 The Inter Project Authors | @fontsource/inter | SIL Open Font License 1.1 |
| [Anton](https://github.com/googlefonts/AntonFont), copyright 2020 The Anton Project Authors | @fontsource/anton | SIL Open Font License 1.1 |

The licence text is in each package. It allows use in videos and pictures.

## Packages installed by npm

These are not included here. npm downloads them, and each package contains its own licence.

| Package | Licence |
|---|---|
| better-sqlite3, bullmq, ioredis, zod | MIT |
| puppeteer, sharp | Apache-2.0 |
| Development only: @eslint/js, @types/better-sqlite3, @types/node, eslint, tsx, typescript-eslint | MIT |
| Development only: typescript | Apache-2.0 |

`sharp` installs a prebuilt [libvips](https://github.com/libvips/libvips) under the LGPL-3.0-or-later. `puppeteer` downloads Chrome for Testing from Google, under Google's own terms. ffmpeg is not included; its licence depends on how your copy was built.

## Services

The code can call Anthropic, Groq, Google, Pexels and Pixabay. Their names belong to their owners, and this project is not connected with or endorsed by them. Your use of each service follows its own terms, including what you may do with their photos and footage.
