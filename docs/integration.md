# Integration with the other ContentStudio services

- **Content factory**: this service. It makes posts and puts a tracking token in captions.
- **Social poster**: publishes the posts and reports them to the outreach agent.
- **Outreach agent**: links leads to posts.

The names below are shared between repositories. Changing one side only breaks the handoff, or the link between leads and posts, without an error on the other side.

## 1. Finished pieces: `CONTENT_ROOT/PENDING`

Factory and poster share one directory. A finished piece arrives there as `<brand>__<folder>.zip`. The factory writes the archive under another name first and then renames it, so the poster never sees half a file. The archive holds one folder with the same name:

```
acme__2026-01-15-bread-storage/
  _metadata.json
  video.mp4                 reel or story
  thumbnail.png             reel only
  card_1.png, card_2.png …  carousel only
  captions/
    instagram.txt
    facebook.txt
    linkedin.txt
    youtube_title.txt
    youtube_description.txt
    telegram.txt
```

The poster splits the name at the first `__`. A brand id has lowercase letters, digits and single hyphens. The factory uses the id of the piece as `<folder>`; the examples here use a readable one.

`_metadata.json`:

```json
{
  "id": "2026-01-15-bread-storage",
  "content_id": "2026-01-15-bread-storage",
  "title": "How to store bread overnight",
  "format": "REEL",
  "createdAt": "2026-01-15T04:00:00.000Z",
  "pillar": "education",
  "cta_token": "bread_storage_01"
}
```

| Optional field | Meaning |
|---|---|
| `auto_post_policy` | `"auto"`: the poster may publish without a person, if its own auto-approve allows that. Set only for pieces with autonomy `SILENT` |
| `post_at` | When to publish, as an ISO time in UTC |
| `account_key` | Which account of the brand to use, in lowercase with hyphens |
| `target_platforms` | Some of `ig`, `fb`, `linkedin`, `youtube` |
| `media.images` | The cards of a carousel, in order |

`account_key` and `target_platforms` come from `publish` in the brand file. `id` is unique for each brand, so the poster can refuse a piece that it already has. Carousel pictures are at most 8 MB, at least 320 pixels wide, and between 4:5 and 1.91:1.

## 2. Tracking token: `ref:<cta_token>`

Every caption file except `youtube_title.txt` has a line such as `ref:bread_storage_01`. The poster sends the same token to the outreach agent in `POST /webhook/content-posted`. When an incoming message contains the line, the outreach agent links the lead to that post. Generated tokens have only the letters a to f and digits.

The factory does not call the outreach agent, and the poster does not report back to the factory. For the factory a piece is `posted` when the archive is in `PENDING`.

## 3. Control API

The poster's dashboard orders pieces, retries failed ones and manages series through this service's HTTP API, with the shared secret in the `X-ContentStudio-Control-Secret` header. See [control-api.md](control-api.md).

The dashboard has no button for pieces that wait for approval here (autonomy `REVIEW`). They are approved, rejected or made again with a direct request to this API. Pieces ordered as `SILENT` go straight to the poster.

## 4. Speech proxy

In live mode the factory calls `POST <TTS_PROXY_URL>/api/tts-proxy` for each spoken line:

```json
{ "text": "Let it cool fully, then bag it.", "voiceId": "en-IN-NeerjaNeural" }
```

The answer is an MP3 file, or JSON with the file in base64 as `audio`, `audioContent` or `data`. The voice ids come from the brand file and mean whatever your proxy makes of them. This proxy is not part of ContentStudio.

## Shared settings

| Variable here | Set in the poster as |
|---|---|
| `CONTENT_ROOT` | the same directory |
| `FACTORY_CONTROL_SECRET` | the same variable and value |
| (this service's address) | `FACTORY_CONTROL_URL` |

`CONTENT_POSTED_WEBHOOK_URL` and `CONTENT_POSTED_WEBHOOK_SECRET` connect the poster with the outreach agent. This service does not read them.
