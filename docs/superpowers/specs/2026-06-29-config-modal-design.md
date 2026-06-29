# Configuration Modal Design

**Date:** 2026-06-29

**Goal:** Replace the header's inline file input and rider-rename fields with an upfront configuration modal that manages GPX files incrementally (add one-by-one, remove, rename each rider) and starts the analysis on an explicit Process step.

## Problem

Today the header carries a multi-file `<input>` that **replaces** all rides on every change and immediately fetches OSM signs + recomputes, plus inline editable rider-name fields. There is no way to add a single file to an existing set, no way to remove one, and no deliberate "start" action — picking files is the trigger. Configuration and results are tangled in the same always-visible bar.

## Solution Overview

A centered modal overlay owns all ride configuration. It opens automatically on load, is reopened from a ⚙️ gear button in the top bar, and commits its working list only when the user clicks **Process**.

## UX & Behavior

### Config modal

Centered dialog over a dimmed backdrop. Title: **"Configure ride"**.

**File list** — one row per loaded GPX:
- Color swatch matching the map color (assigned by row position).
- Editable **rider name** field. Default value is the GPX `<trk><name>` → document `<name>` → filename, exactly as `parseGpx` resolves today.
- The **source filename** shown as muted secondary text.
- An **✕ remove** button — no confirmation (the list is pre-process and a file is cheap to re-add).

**"+ Add GPX"** button → opens a file picker (multi-select allowed). Selected files are **parsed and appended** to the list rather than replacing it. A file that fails to parse shows an **inline error on its own row** and is not added to the committed list.

**Process** button at the bottom:
- Disabled when the list is empty.
- While running, shows "Processing…" and is disabled.
- On click: commit the list, run the full pipeline, and on success close the modal and reveal the map.

**Status / log area directly under the Process button:**
- Shows live progress while processing: "Parsing rides…" → "Fetching signs from OpenStreetMap…" → "N riders · M signs" (plus any per-file errors).
- **On error** (OSM fetch fails, or every file is invalid), the **modal stays open** with the message shown here so the user can fix the list and retry.

**Cancel:** clicking the backdrop or the **✕** discards this session's edits and reverts to the last processed state. On first load (no rides yet) it simply closes onto an empty map.

### Top bar (after first process)

Title · **⚙️ gear** button (reopens the modal pre-filled with the current list) · brief status summary · **read-only** rider swatches + names. No editable controls remain in the header.

### On load

The modal opens automatically over an empty map.

### Re-process semantics

Process always performs a **fresh recompute**, discarding prior manual photo-finish picks and not-passed map toggles. OSM signs are **re-fetched only when the rides actually changed** (a file was added or removed); a pure rename skips the network call. On success the modal closes and the header keeps a brief one-line summary ("N riders · M signs") as the persistent status.

## Architecture

### New file: `src/ui/config.ts` — `ConfigModal`

The only substantial new unit. Owns the modal DOM (backdrop + dialog) and a **draft list** of entries `{ track: Track; fileName: string }`.

- `open(currentTracks: Track[])` — builds the draft from a copy of the committed tracks (so edits are revertible), renders rows, shows the modal.
- **add** handler — parse each picked file via `parseGpx`; append on success or render an inline row error on failure.
- **remove** handler — drop the entry from the draft.
- **rename** handler — mutate the draft entry's `track.riderName`.
- **dirty flag** — flipped by add/remove, not by rename; reported to the host so it knows whether geometry changed.
- `close()` — hides the modal and clears the draft (cancel discards edits).
- `onProcess((tracks: Track[], ridesChanged: boolean) => Promise<void>)` callback — the modal `await`s it. If it resolves, the modal closes; if it throws, the modal stays open and the thrown message is shown in the log area.
- `setStatus(text: string)` — host calls this to drive the log area during the pipeline.

### `src/main.ts` changes

- Remove the header file input and the inline rider-rename `<input>` fields.
- Add a **⚙️ gear** button to the header; clicking it calls `config.open(tracks)`.
- `renderRiders()` becomes **read-only**: swatch + name text, no `<input>` and no `input` listener.
- Instantiate `ConfigModal`, wire `onProcess`, and **open it on load**.
- `onProcess` holds the current file/pipeline body: the parsed tracks arrive from the modal → set `tracks`, fetch OSM only when `ridesChanged`, then `recomputeAndRender()`. It updates the modal status as it progresses and throws on a fatal error to keep the modal open.

### `src/ui/styles.css`

Add: `.kp-modal-backdrop`, `.kp-modal`, `.kp-config-row`, `.kp-config-add`, `.kp-config-process`, `.kp-config-log`, `.kp-config-error`, `.kp-gear`.

## Testing

`ConfigModal` is DOM/Leaflet-adjacent UI glue and is **verified manually**, consistent with how `map.ts` and `replay.ts` are handled in this codebase. The one piece of real logic it calls — `parseGpx` — is already unit-tested. The pipeline functions it drives are unchanged and stay covered by existing tests. No new pure logic is introduced that warrants a unit test: add/remove/rename are trivial array operations and the dirty flag is a boolean.

## Out of Scope

- Persisting the file list across page reloads.
- Drag-and-drop file adding.
- Reordering rows (color is assigned by position; reordering is not a goal).
- Editing scoring options or radius from the modal.
