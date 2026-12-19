# Tablelight

<img src="extension/icons/128.png" width="72" alt="Tablelight">

Tablelight is a desktop Chrome and Firefox extension that saves a Roll20 session to a folder on your computer. It records changes to the visible map, timestamps new public chat and collects artwork requested by the game. It saves screenshots at native resolution by default and keeps animated assets as separate files. Record voice chat separately.

**Before recording**, get permission from the table and use only artwork you have permission to save. Artwork can include offscreen content. Review the [privacy guide](PRIVACY.md) before sharing anything.

## Install in desktop Chrome

1. Use Chrome 116 or newer. [Download the source](https://github.com/calebn/tablelight/archive/refs/heads/main.zip) and unzip it, or clone this repository.
2. Keep the extracted folder somewhere permanent. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the **extension** folder containing `manifest.json`.
4. Pin Tablelight in Chrome's Extensions menu.

To update, end any active session, replace the files in the same location and click **Reload** on Tablelight's extension card.

## Install in desktop Firefox

1. Use Firefox 142 or newer. Run `python3 build.py` in the repository root.
2. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `dist/tablelight-firefox-1.7.0.zip`. The source folder contains the Chrome manifest.
3. Open the Roll20 editor and click Tablelight in the extensions menu. Firefox requires **Access your data for all websites** for [screenshots of a specific tab](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/captureTab). Tablelight asks when invoked on the game. Accept only if you trust the extension with that access. See [Firefox permissions](PRIVACY.md#firefox-access).
4. Check that your default download directory is private and has enough free space. Firefox saves automatically to `Tablelight/<unique ID>/Tablelight-<UTC timestamp>/` there. Keep the timestamped folder together for the session workflow.

This [temporary installation](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) lasts until Firefox restarts. Repeat step 2 after restarting. The ZIP is unsigned.

Firefox checks the map once per second and saves changed frames. Short movements between checks can be missed. Low memory reduces the working image after Firefox takes the full snapshot. Keep both tabs open. Firefox may throttle background tabs. Each file write appears in download history, including updates to the same log. Leave the files and history in place while recording.

## Record a game

1. Open the game in player view at `https://app.roll20.net/editor/`. Click Tablelight in the toolbar. Check the map preview for private overlays.
2. Leave **Low memory** off for native resolution. Turn it on to fit the tab within 1600 × 1000 pixels and reduce CPU use. Tablelight remembers your choice.
3. **Reload game first** is on by default to catch initial artwork requests. Turn it off if reloading would interrupt play or reset a custom selection. For optional token tracking, click token centers in the preview after setting the capture size.
4. Click **Start session** and, in Chrome, grant access to a dedicated private folder. Wait for the map to settle and check the saved frame count. Keep both tabs open and the computer awake.
5. Click **End session** and wait for saving to finish before closing either tab. Check the status for gaps.

Use **Start session** for multi-hour games. Browser throttling, layout changes, disk space and sleep can interrupt capture. Token positions are visual estimates.

## Read a session

Each session creates a `Tablelight-<UTC timestamp>` subfolder. Keep the files together.

| File | Contents |
| --- | --- |
| `session.json` | UTC start and end times, crop and reported gaps. A null end means the session did not finish saving normally or is still running. |
| `timeline.jsonl` | Map events with elapsed milliseconds and relative frame paths. Events can reuse the last saved frame. |
| `frames/<ms>.webp` | Map snapshots. The change detector can miss small or brief movements. |
| `chat.jsonl` | Public messages with creation times from Roll20 message IDs and offsets from session start. |
| `assets.json` | Artwork IDs, dimensions, hashes and local filenames. Matching image bytes with the same extension share a file. |
| `effects.jsonl` | Estimated animation placements with a screenshot link, asset ID and filename, session time in milliseconds and bounding box. |

Read each JSON Lines file one line at a time. Start with the unnumbered file, then read numbered parts such as `chat-000001.jsonl` in ascending order. To align an event with a separate recording, add its `ms` to the session start and subtract the audio start using the same clock.

Chat capture checks message creation times even when Roll20 reloads history. It skips entries without a recognized timestamped ID, including local tips. Clock differences can affect messages near the session boundary. Messages that never reach the chat pane cannot be recovered.

## Review animations

Tablelight checks matching Roll20 image and marketplace requests on `files.d20.io`. It saves GIF, animated WebP, animated PNG, WebM and MP4 assets without re-encoding them. It prefers the max variant for medium requests and can fall back to the requested file. A source clip may include its original audio. Tablelight never records tab audio or encodes a video of the game.

An asset's `seenAt` describes a network request. To check whether the file appeared on screen, use `effects.jsonl`. Each observation links a candidate visual match to a map screenshot. `boxXYWH` gives left, top, width and height in screenshot pixels. `cropXYWH` places that screenshot within the captured tab. Sort by `ms` because downloads can finish after a screenshot is saved.

Check the linked screenshot before relying on a match. The detector compares small samples of the animation to changed frames and retains six recent samples for late downloads. Repeated matches may belong to one use. Small, transparent, rotated, obscured or very brief effects may be missed. Similar artwork can produce false matches. Live particle effects can appear in screenshots without a downloadable source.

## Develop

The Chrome extension runs directly from `extension/`. No dependency installation is needed. With Node.js 24 and Python 3, run the following from the repository root.

```sh
npm test
npm run build
```

The tests use synthetic data and simulated time. The build writes separate Chrome and Firefox ZIPs under `dist/` with each manifest at its root. To test in Chrome, unzip the package without the Firefox suffix and load that folder. In a consenting test game, start a session, pan the map and end the session. Check that the timeline points to readable frames and that the end time is set.

Tablelight is an independent project unaffiliated with Roll20. The [GNU GPL version 3 only](LICENSE) covers the extension. Captured artwork belongs to its respective owners.
