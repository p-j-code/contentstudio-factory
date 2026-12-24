# Architecture

## One piece, nine steps

| Step | What it does | Result |
|---|---|---|
| `brief` | Fills in the content pillar | brief |
| `derive` | Asks the model for a plan, then for scenes or cards | content |
| `assets` | Finds a photo, footage or a card for every scene | files |
| `audio` | Records the voice, sets the length of each scene, plans music and effects | voice files, mix |
| `thumbnail` | Draws the cover (reel only) | picture |
| `captions` | Writes one caption per platform | captions |
| `qa` | Looks for anything that would come out broken | issues, warnings |
| `render` | Draws the frames, encodes the video, checks the file | media |
| `post` | Builds the folder and moves the zip to `PENDING` | archive |

`runPiece` in `src/pipeline/pipeline.ts` is the whole engine. It loads the piece, runs its current step, and writes the result and the next step in one SQL statement. A normal run, a retry and a restart after a crash are therefore the same code.

A piece in review stops after `qa`, because rendering is the expensive step and nobody needs the video of a script they reject.

## SQLite holds the truth, Redis holds reminders

Three BullMQ queues (reasoning, render, post) keep slow renders from blocking the writing. A job contains only the id of a piece. Everything else, including an approval, is in SQLite.

At the start and once a minute, `src/queues/recovery.ts` adds a job for every unfinished piece. Job ids are derived from the piece, so adding one twice does nothing. That covers a crash between two steps, a Redis without its data, and a job that could not be added. Failed pieces are tried again up to three times, after 5, 10 and 20 minutes.

## Models are not trusted

Every answer is parsed into known values. Unknown layouts become a full-frame scene, unknown cards are replaced by one that suits the text, lines that are too long are cut at a sentence, and a chart without real numbers becomes a list. Text from a model is escaped before it reaches the page, and the page has no network access.

Only an answer with nothing usable in it is an error. The queue then tries again.

## Rendering

A scene is one HTML page with a function `setTime(ms)`. The exporter calls it for each frame and takes a screenshot. Nothing in the page runs on a clock of its own, so a slow machine gives the same video as a fast one.

The functions that draw cards, move the camera and place captions are ordinary TypeScript. Node uses them in tests, and their source text is pasted into the page. For that reason they may use only their arguments and each other.

Transitions are mixed afterwards from the captured frames, inside the time of the new scene. The number of frames never changes, so sound and picture cannot drift apart.

## Sound decides the length

The script only estimates how long a scene takes. After the voice is recorded, each scene gets the length of its line, and its end moves to the next half bar of the music if that is less than 0.7 seconds away. Time is only ever added, so no sentence is cut off.

If fewer than half of the spoken lines could be recorded, the piece stops. Otherwise a broken speech service would produce silent videos while every step reports success.
