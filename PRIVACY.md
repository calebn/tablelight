# Tablelight privacy guide

Tablelight writes session files to a folder you choose in Chrome or your configured downloads directory in Firefox. It has no analytics or upload service. Choose a local folder outside shared or cloud-synced directories. Get the table's consent before capture.

## Chrome access

| Permission | Purpose |
| --- | --- |
| `activeTab` | Access the game tab when you click Tablelight. |
| `tabCapture` | Preview the tab's video and capture the selected area. Audio is disabled. |
| `scripting` | Measure the canvas, observe chat and inspect image request metadata in the game tab. |
| `https://files.d20.io/*` | Request matching artwork and animation files without credentials. The image host receives these requests. |

The preview starts when you invoke Tablelight on the game. The full tab is available to the extension before cropping. Anything inside the crop, including popups or GM details, can appear in saved screenshots. Use player view and close private overlays.

## Firefox access

Firefox uses `activeTab`, `scripting` and the artwork host above. It uses `downloads` to write each file and check completion. Download history can expose filenames and paths. Clear that history separately after a session if needed.

Firefox requires the broad optional `<all_urls>` permission for `tabs.captureTab` to take screenshots while the game is in the background. This grants the extension the technical ability to read and change other sites. Tablelight requests it when you invoke the toolbar action on the Roll20 editor. Capture checks the game tab URL before and after taking a screenshot and stops when the URL changes. Firefox can retain this grant after recording ends. You can revoke it in the extension’s permissions in `about:addons`.

## What stays on disk

Session files may contain player names, chat, map and token positions, timestamps and images. Tablelight checks message IDs against the session start, ignores undated entries and filters recognized private messages. Changes to Roll20's page can cause missed messages or misclassification. Inspect the files before sharing.

Artwork detection uses medium, max and original requests. Source animations may contain their own audio. Visual matches store estimated positions, timestamps and frame references locally. A request can come from a library thumbnail or an earlier scene. The max image may reveal areas hidden on the board. The artwork index stores IDs and file metadata without source URLs. Only collect images you are authorized to keep.

The browser remembers the capture size choice locally. Ending the session stops collection and leaves saved files in place. Delete session folders and manual exports to remove recordings. Removing the extension alone leaves those files on disk.
