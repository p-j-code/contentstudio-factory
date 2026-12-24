# ContentStudio Content Factory

The first part of ContentStudio, a set of three services for small-business marketing. It turns a topic into a finished reel, carousel or story: it writes the script, records the voice, draws the pictures, renders the video, writes the captions, and puts everything into a folder that the social poster picks up.

The other two: the [social poster](https://github.com/p-j-code/contentstudio-poster), which publishes it, and the [outreach agent](https://github.com/p-j-code/contentstudio-outreach), which links new leads to posts.

The sample setup is a made-up company, "Acme", selling software to independent bakeries in Pune. All names, prices and texts in this repository are invented.

> **It is safe to clone and run.** As shipped it uses canned AI answers and placeholder pictures, calls no outside service, and needs no paid account. It never publishes anything by itself: the social poster does that.

![Six frames of a sample reel and its cover](docs/images/reel.jpg)

*Frames of the reel that `npm run make` produces in mock mode, with its cover on the right. The blurred pictures are placeholders; with a stock photo key they become real footage.*

![The five cards of a sample carousel](docs/images/carousel.jpg)

## What it does

- **Suggests topics** on an idea board and scores their opening lines.
- **Writes** a plan first and the text second. A flat opening or a monotonous storyboard gets one more try, with the reason.
- **Renders video from HTML.** Chrome draws every frame of 15 animated card types, stock footage and word-by-word captions; ffmpeg encodes them. The same input gives the same frames.
- **Cuts to the sound.** Scenes get the length of their recorded voice, cuts move to the next beat of the music, and the music gets quieter while someone speaks.
- **Checks the result.** A video that is silent, black, or the wrong length is never handed over.
- **Waits for approval** by default. A piece can also run unattended, or stop as a draft.
- **Runs series** on a schedule, for example a carousel every weekday at nine.
- **Survives crashes.** SQLite stores each step together with its result, so a restart carries on where it stopped, even if Redis lost its data.

## How it fits with the other two services

```mermaid
flowchart LR
    F["Content factory<br>this repository"] -->|"zip with _metadata.json, media and captions"| P["Social poster<br>asks for approval, publishes posts"]
    P -->|"control API: order, retry, series"| F
    P -->|"signed POST /webhook/content-posted"| O["Outreach agent<br>links leads to posts"]
```

The three services run on their own. This one works without the other two: you find the finished files in `output/`. The exact contract is in [docs/integration.md](docs/integration.md).

## The way of a piece

```mermaid
flowchart LR
    T[Topic] --> B[brief] --> D[derive] --> A[assets] --> V[audio] --> H[thumbnail] --> C[captions] --> Q{qa}
    Q -->|fails| W1[Waits for a new version]
    Q -->|passes| W2{Approved?} --> R[render] --> K[post] --> Z[Folder for the poster]
```

More detail, and why it is built this way: [docs/architecture.md](docs/architecture.md).

## Run it in mock mode

You need Node.js 22 or later, [ffmpeg](https://ffmpeg.org) with ffprobe, and `zip`. `npm ci` also downloads a Chrome for the renderer (a few hundred MB).

```bash
npm ci
npm run make -- --format CAROUSEL --topic "How to store bread overnight"   # a few seconds
npm run make -- --format REEL                                              # about a minute
```

The last lines of the output say where the files are. With `--hand-over` the piece also goes to `content/PENDING`, as a zip for the social poster.

In mock mode every piece tells the same short story about storing bread, whatever the topic. It shows how a piece is built, not how well a model writes. The voice is a quiet hum.

### Run it as a service

The service adds queues, series and the control API. It needs Redis.

```bash
cp .env.example .env      # then set FACTORY_CONTROL_SECRET to 16 characters or more
docker run --rm -d -p 6379:6379 redis:7-alpine
npm start
```

```bash
curl http://localhost:4700/health
curl -X POST http://localhost:4700/generate \
  -H 'X-ContentStudio-Control-Secret: <your secret>' \
  -d '{"topic": "How to store bread overnight", "format": "CAROUSEL"}'
```

The answer has the id of the piece. It now waits for approval; `POST /pieces/<id>/approve` with the same header renders it and hands it over. All routes are in [docs/control-api.md](docs/control-api.md).

### Use real providers

Set `AI_PROVIDER_MODE=live` and the keys you have in `.env`:

| For | Providers, in this order |
|---|---|
| Text | Anthropic, Groq, Google |
| Photos and footage | Pexels, Pixabay; then a picture from Google's image model |
| Voice | A text-to-speech proxy that you run (`TTS_PROXY_URL`) |

If a provider fails or is busy, the next one is asked and the first one gets a pause. Calls may cost money. The factory counts tokens for each piece but does not limit spending.

### Your own brand

Copy `config/brands/acme.json`, change it, and pass `--brand <id>`. A brand is one JSON file: colours, voice, topics, hashtags, and where to publish. Mistakes in it are reported with the name of the field.

## Tests

```bash
npm test
npm run typecheck
npm run lint
```

The tests need no keys and no Redis. Two of them render a real carousel and a real reel with Chrome and ffmpeg, at three frames per second.

## Limits

- It is a personal project, built for one operator and one machine. This copy was cut down and largely rewritten from a larger private version, so it has little running time of its own.
- The live providers are only tested against stand-ins here. Expect to adjust model names and to review what the models write.
- There is no text-to-speech service included. The proxy has to answer as described in [docs/integration.md](docs/integration.md#4-speech-proxy).
- The quality check finds broken pieces, not boring or wrong ones. The score for an opening line is a rule of thumb about wording and does not predict views. Keep a person in the approval step.
- A reel of 28 seconds takes about a minute to render on a recent laptop, one at a time by default.
- Times are India time, and captions can be English, Hindi or Hinglish. No Devanagari font is included, so on-screen Hindi in Devanagari depends on the fonts of the machine.
- Approving a piece before it is rendered has no screen of its own. It is a request to the control API.
- There is no user management. One shared secret opens the control API, which listens on this machine only by default. Keep it off the public internet.
- `npm audit` reported no known advisories for the versions in `package-lock.json` on 24 December 2026. That says nothing about advisories published later or about this project's own code.

## Project layout

| Path | Contents |
|---|---|
| `config/brands/` | One JSON file per brand |
| `src/pipeline/` | The steps of a piece, and how it moves through them |
| `src/ideation/`, `src/derive/`, `src/captions/` | Topics, scripts and captions |
| `src/ai/` | Provider chain, pauses for failed providers, canned answers |
| `src/assets/` | Stock photos, footage and placeholders |
| `src/audio/` | Voice, music, and fitting scenes to sound |
| `src/render/` | HTML cards, camera, captions, transitions, video export and its checks |
| `src/qa/`, `src/post/` | Check before rendering; folder and zip for the poster |
| `src/queues/`, `src/series/` | BullMQ workers, recovery, schedules |
| `src/server/` | Control API |
| `src/state/` | SQLite tables and stores |
| `assets/audio/` | Music and effects, all made by `scripts/generate-audio.ts` |

Tests are next to the code they cover.

## Licence

[MIT](LICENSE). The renderer is adapted from ReelChain. Licences of third-party code and fonts are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
