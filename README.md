# Tablelight

<img src="extension/icons/128.png" width="72" alt="Tablelight">

Tablelight is a Chrome extension that saves a Roll20 session to a folder on your computer. It records changes to the visible map, timestamps new public chat and collects artwork requested by the game. You can also save silent video. Record voice chat separately.

**Before recording**, get permission from the table and use only artwork you have permission to save. Artwork can include offscreen content. Review the [privacy guide](PRIVACY.md) before sharing anything.

## Install in desktop Chrome

1. Use Chrome 116 or newer. [Download the source](https://github.com/calebn/tablelight/archive/refs/heads/main.zip) and unzip it, or clone this repository.
2. Keep the extracted folder somewhere permanent. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder containing `manifest.json`.
4. Pin Tablelight in Chrome's Extensions menu.

To update, end any active session, replace the files in the same location and click **Reload** on Tablelight's extension card.

## Record a game

1. Open the game in player view at `https://app.roll20.net/editor/`. Click Tablelight in the toolbar. Check the map preview for private overlays.
2. Leave **Low memory** on for a long game. It fits the tab within 1600 × 1000 pixels. Leave silent video off to reduce disk use.
3. **Reload game first** is on by default to catch initial artwork requests. Turn it off if reloading would interrupt play or reset a custom selection. For optional token tracking, click token centers in the preview after setting the capture size.
4. Click **Start session** and grant access to a dedicated private folder. Wait for the map to settle and check the saved frame count. Keep both tabs open and the computer awake.
5. Click **End session** and wait for saving to finish before closing either tab. Check the status for gaps.

Use **Start session** for multi-hour games. **Short video** is a separate manual export limited to five minutes or 80 frames. Browser throttling, layout changes, disk space and sleep can interrupt capture. Token positions are visual estimates.

## Read a session

Each session creates a `Tablelight-<UTC timestamp>` subfolder. Keep the files together.

| File | Contents |
| --- | --- |
| `session.json` | UTC start and end times, crop and reported gaps. A null end means the session did not finish saving normally or is still running. |
| `timeline.jsonl` | Map events with elapsed milliseconds and relative frame paths. Events can reuse the last saved frame. |
| `frames/<ms>.webp` | Map snapshots. The change detector can miss small or brief movements. |
| `chat.jsonl` | New messages with local observation times and offsets from session start. |
| `assets.json` | Artwork IDs, dimensions, hashes and local filenames. Matching image bytes with the same extension share a file. |
| `map-<ms>.webm` | Optional silent video in approximately five-minute parts. The filename gives the start offset. |

Read each JSON Lines file one line at a time. Start with the unnumbered file, then read numbered parts such as `chat-000001.jsonl` in ascending order. To align an event with a separate recording, add its `ms` to the session start and subtract the audio start using the same clock.

## Develop

The extension runs directly from `extension/`. No dependency installation is needed. With Node.js 24 and Python 3, run the following from the repository root.

```sh
npm test
npm run build
```

The tests use synthetic data and simulated time. The build writes a ZIP under `dist/` with the manifest at its root. To test the package in Chrome, unzip it and load that folder. In a consenting test game, start a session, pan the map and end the session. Check that the timeline points to readable frames and that the end time is set.

Tablelight is an independent project unaffiliated with Roll20. The [GNU GPL version 3 only](LICENSE) covers the extension. Captured artwork belongs to its respective owners.
