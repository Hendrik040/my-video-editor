# Cutroom

A small, local video review studio. Play edits, leave comments on a moment or range, mark what to keep or change, and carry feedback into the next cut.

## Open the studio

On this Mac, double-click **Start Studio.command**. It starts the studio and opens **http://127.0.0.1:4317**. Opening it again reuses the running studio.

On a fresh machine, install **Node.js 22.13 or later** and **FFmpeg** (including ffprobe), then:

```sh
npm ci
npm run build
npm start
```

For development, `npm run dev` serves the API and Vite together on port 4317. Rebuild after changing source code before reopening the production launcher.

## Review a cut

- Choose a video in **All cuts**. Press **Space** to play/pause, arrows to move 5 seconds, and Shift + arrows to move a frame.
- Press **C** or **Add comment** to pause and pin a note to the playhead.
- Choose **Draw on frame** to mark the paused picture with a yellow, red, or white pen. Use **Undo stroke** or **Clear drawing**, then **Done drawing** to write and post the note. A drawing pins its note to that exact moment; **Show drawing** returns to the marked frame.
- Use **Add reference** to attach up to five web links with optional titles. Drawings and reference links stay with their comment after reloading, editing, or resolving it. Unposted drawings and references stay in this browser when you switch cuts.
- **Paste a screenshot** (Cmd/Ctrl + V) into the comment box to attach it, or use **Attach image**. Up to ten PNG, JPEG, WebP or GIF images per note; they pin to a single frame, show as thumbnails on the posted note, and open full size in a new tab. Attachments live in `data/attachments/` and are included in exported feedback.
- Choose **Note**, **Keep this**, or **Change**. Enable **Time range** to mark an entire section.
- Click a note’s timestamp or timeline marker to jump back. Reply, edit, resolve/reopen, or delete notes.
- Use **Review status** to mark a cut approved or request changes.
- **Export feedback** downloads Markdown with cut names, original video paths, timecodes, replies, and resolution states.
- The profile control changes the name on future comments. Enter posts a comment; Shift + Enter adds a new line. Cmd/Ctrl + Enter also posts. Unposted drafts survive switching cuts in this browser.

## Review the transcript

Expand **Transcript** below the player. **Generate transcript** runs faster-whisper locally against the reviewed video. It uses uv, Python 3.12 and FFmpeg. The first run downloads the speech model. Completed word timings stay with that version in the studio database.

The transcript follows the playhead during playback and scrubbing. Click a word to seek. Drag over a passage, Shift-click the last word, or use **Choose end word**. Use **Save comment** to attach a note or **Mark for cut** to queue a removal with an optional note. Each appears in Review notes with the quote and exact range. **Export Premiere timeline** downloads an XML sequence with the open cut marks removed. Overlapping ranges are combined and cut boundaries are rounded to video frames. Import the XML in Premiere with the reviewed media available at its linked path.

## Add another project or edit

Use **New project** and **Add video**. Choose a file to copy it into the studio, or use **Link local file** to reference an existing file without duplication. Adding a cut leaves all older cuts and comments intact. An H.264 MP4 is the safest browser preview; this app does not transcode or destructively edit camera originals.

Agents can add revisions directly:

```sh
npm run import -- --project "Walk & talk" --file "/absolute/path/new-cut.mp4" --title "07 — Revised opening" --description "Shorter hook, softer lighting"
npm run feedback
```

Importing the same file path through the CLI is idempotent. Give each new render a new filename so older notes continue to refer to the exact reviewed version. Linked files must remain at their original paths. Uploaded files are managed under `data/media/`.

## Versions

Every cut belongs to a **version stack**, like Frame.io. A fresh cut is a stack of one. To add a revision as a new version, choose **Add as → New version of …** in **Add video**, or press **Add new version** on the version switcher. Stacked versions show as a single card in **All cuts** with a `V2` badge; the **version switcher** above the player lists them newest-on-top so you can step up and down between them. Each version keeps its own comments and review status, so notes always refer to the exact render you were watching.

The import CLI stacks a version with `--version-of <cut id or title>`:

```sh
npm run import -- --project "Secure update" --file "/absolute/path/render-9.mp4" --title "Graphics animatic · render 9" --version-of "Graphics animatic · render 8"
```

## Where feedback lives

Everything persistent is in `data/`, excluded from Git:

- `studio.sqlite`: authoritative project, cut and comment database (WAL mode).
- `feedback.json`: atomically updated, readable feedback snapshot after every change. Codex can read this file directly when you ask for a new edit. Snapshot timecodes refer to the rendered video, not raw camera timecodes.
- Visual feedback includes the reference URLs and normalized drawing coordinates in JSON and Markdown exports. Coordinates refer to the video picture, excluding letterbox space, so the marks stay aligned when the player resizes. Saved feedback uses snapshot schema version 2; existing notes migrate automatically.
- `feedback.md`: generated by `npm run feedback`.
- `media/`: uploaded video copies; `thumbnails/`: generated previews.
- `studio.log`: launcher logs.

The source repo deliberately contains no videos, comments, local paths or credentials. Back up the entire `data/` folder while the app is stopped, plus any externally linked videos. The GitHub repository backs up code, not review data.

## Scope and privacy

This is a single-user studio bound to `127.0.0.1`. It persists across browser restarts, has local timecoded links, and rejects cross-origin mutations. It does not expose a public review link, synchronize between computers, or provide cloud accounts. The running app is independent from the GitHub repository. Do not expose this server through a public tunnel without adding authentication and a storage/deployment plan.

To stop it, find the process with `lsof -iTCP:4317 -sTCP:LISTEN`, then terminate that Node process; opening the launcher starts it again. `PORT` and `STUDIO_DATA_DIR` can override the defaults. No background login item is installed.

## Checks

```sh
npm test         # persistence, validation, replies, exports, local-origin and range serving
npm run build    # TypeScript and production bundle
npm run test:e2e # isolated browser workflow; creates its own test database and small video
```

Browser tests use the locally installed Google Chrome channel; change the Playwright configuration if needed. The project uses React/Vite, Express, and Node’s built-in SQLite module. API reference: [Node SQLite](https://nodejs.org/api/sqlite.html), [Express](https://expressjs.com/en/5x/api/).

## Raw DJI recordings

```sh
npm run import:dji -- --project "Raw Footage Analysis" --directory "/absolute/path/DJI_001"
```

Pairs each 4K HEVC MP4 with its matching H.264 LRF camera preview. The browser copy combines the camera preview picture with the original MP4 audio by stream copying; it does not trim, retime, grade or re-encode either stream. Pairs must match start time and duration. Each recording gets one review entry, with both original formats linked and source paths included in feedback exports. Original media remain untouched. Rerunning the import skips existing source paths.

Raw recording projects use a searchable thumbnail grid. **With keep flags** shows recordings with Keep this comments; **No feedback yet** helps you work through the remaining takes. Use a time range to flag the exact portion you want to keep. Review copies use the source recording clock; ordinary edited videos still use the edit's output clock.

## Section reviews

Use separate projects to compare topic snippets. A recommended pick is an editorial suggestion in its title; it does not change the review status or approve it on your behalf. **Keep this**, comments and time ranges work on each snippet independently.

For a single continuous excerpt, an importer can supply `sourcePath`, `sourceIn` and `sourceOut` to `createStore().addAsset()`. The range uses half-open original-recording seconds. The player shows the original time alongside the snippet, and Markdown feedback exports both clocks. JSON retains the source range and comments on the snippet clock: `originalTime = comment.time + asset.sourceIn`. Use a separate edit map for an assembly containing multiple source intervals.
