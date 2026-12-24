# Control API

HTTP with JSON, on `127.0.0.1:4700` by default. Every route except `GET /health` needs the `X-ContentStudio-Control-Secret` header with the value of `FACTORY_CONTROL_SECRET`. The service does not start without a secret of at least 16 characters.

Errors have the form `{"error": "..."}`:

| Status | Meaning |
|---|---|
| 400 | Something in the request is wrong; the text names the field |
| 401 | The secret is missing or wrong |
| 404, 405 | No such route, piece or series; wrong method |
| 409 | Not possible in the current state, or the `Idempotency-Key` was used for something else |
| 413 | The request is larger than 64 KiB |
| 500 | Unexpected; the details are in the log |

## Status and lists

| Route | Answer |
|---|---|
| `GET /health` | `{"ok": true}` when SQLite and Redis answer, otherwise `503` |
| `GET /brands` | `{"brands": [{"id", "name", "pillars", "language"}]}` |
| `GET /pillars?brandId=` | `{"pillars": [{"id", "label"}]}` |
| `GET /pieces?limit=` | `{"pieces": [...]}`, last changed first, at most 200 |
| `GET /series` | `{"series": [...]}` |

A piece has `id`, `brandId`, `topic`, `format`, `status`, `current_step`, `autonomy`, `seriesId`, `post_at`, `error`, `issues`, `warnings`, `created_at` and `updated_at`.

## Pieces

**`POST /generate`** orders pieces and answers `{"pieceIds": [...]}`.

| Field | Meaning |
|---|---|
| `topic` | With `count` 1: the topic itself. With more: what the ideas should be about. Without it the ideas are about the brand's industry |
| `format` | `REEL`, `CAROUSEL` or `STORY` |
| `count` | 1 to 15, default 1 |
| `autonomy` | `REVIEW` (default) waits for approval before rendering. `SILENT` goes through, and the poster may publish it without a person if its own auto-approve allows that. `DRAFT` is rendered and stays here |
| `brandId`, `pillar` | Optional |

| Route | Possible when | Effect |
|---|---|---|
| `POST /pieces/:id/approve` | `qa_pass`, in review | Renders the piece and hands it over |
| `POST /pieces/:id/regenerate` | `qa_pass` in review, or `qa_fail` | Writes a new version. It needs its own approval |
| `POST /pieces/:id/reject` | not finished | Cancels it |
| `POST /pieces/:id/retry` | `error` | Goes on at the step that failed |

These answer `{"ok": true}`.

## Series

**`POST /series`** creates one and answers `{"id", "nextRunAt", "postAt"}`.

| Field | Meaning |
|---|---|
| `name`, `pillar` | Required. With `pillar-auto` they also steer the topics |
| `cadence` | `daily`, `weekdays` or `weekly` (Mondays) |
| `formatPlan` | Formats in turn, for example `["REEL", "CAROUSEL"]` |
| `topicSource` | `pillar-auto`: the model suggests topics. `list`: they come from `topicList` |
| `topicMode` | For a list: `rotate` uses each topic once and then pauses the series, `repeat` starts again |
| `postHourIST` | Hour of publishing in India time, 0 to 23 |
| `generationLeadMinutes` | How long before that the work starts |
| `autonomy`, `brandId` | As above |

| Route | Effect |
|---|---|
| `POST /series/:id/run` | Makes the piece for the next planned slot now. Answers `{"ok": true, "pieceId"}`; `pieceId` is `null` when the list was used up |
| `POST /series/:id/pause` | Pauses it, or resumes it with `{"paused": false}`. Pausing cancels its unattended pieces that are not finished |
| `POST /series/:id/delete` | Deletes it and cancels the same pieces |

## Repeating a request safely

`POST /generate`, `POST /series` and `POST /series/:id/run` accept an `Idempotency-Key` header, or `requestId` in the body. A second request with the same key and content gets the first answer and creates nothing. Keys are kept for seven days. A request that failed is not remembered, so it can be sent again.
