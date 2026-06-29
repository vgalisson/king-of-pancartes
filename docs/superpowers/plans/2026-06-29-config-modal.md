# Configuration Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the header's inline GPX file input and rider-rename fields with an upfront configuration modal that adds/removes GPX files one-by-one, renames each rider, and starts the analysis on an explicit Process step.

**Architecture:** A new `ConfigModal` UI class (`src/ui/config.ts`) owns a backdrop + dialog and a revertible draft list of `{ track, fileName }` entries. It parses files on add via the existing `parseGpx`, exposes `open`/`close`/`onProcess`/`setStatus`, and reports a `ridesChanged` flag. `src/main.ts` wires it: opens it on load, reopens from a ⚙️ gear button, runs the pipeline inside `onProcess`, and makes the header rider list read-only.

**Tech Stack:** Browser-only TypeScript + Vite + Vitest (jsdom) + Leaflet. No new dependencies.

## Global Constraints

- No new runtime or dev dependencies — browser-only TS + Vite + Vitest + Leaflet only.
- Pure logic is unit-tested; DOM/Leaflet UI glue is verified manually (the convention `map.ts` and `replay.ts` follow). `ConfigModal` is UI glue → manual verification + `tsc` typecheck; do not add a unit test for it.
- The existing Vitest suite must stay green (`npm test`) and `npm run build` must typecheck clean after every task.
- Rider name default resolution is `parseGpx`'s job (GPX `<trk><name>` → document `<name>` → filename) — do not reimplement it.
- Color is assigned by row position via `riderColor(index)` from `src/ui/colors.ts` — no per-rider stored color.
- Reverting on cancel means editing a **copy** of the committed tracks, never the live `tracks` array, until Process commits.

---

### Task 1: `ConfigModal` component + styles

**Files:**
- Create: `src/ui/config.ts`
- Modify: `src/ui/styles.css` (append modal + gear rules)

**Interfaces:**
- Consumes:
  - `parseGpx(xml: string, fallbackName: string): Track` from `../parser`.
  - `riderColor(index: number): string` from `./colors`.
  - `Track` from `../types` (`{ riderId, riderName, points }`).
- Produces (used by Task 2):
  - `class ConfigModal` with constructor `constructor(host: HTMLElement)` (host element the backdrop is appended to — `document.body`).
  - `open(currentTracks: Track[]): void` — snapshot the tracks into a fresh draft (deep-enough copy: new entry objects with `{ ...track }`), reset the dirty flag, render, and show.
  - `close(): void` — hide and clear the draft.
  - `onProcess(cb: (tracks: Track[], ridesChanged: boolean) => Promise<void>): void` — register the commit handler.
  - `setStatus(text: string): void` — write a message into the log area.
  - `isOpen(): boolean` — whether the modal is currently shown (Task 2 uses it to avoid double-open).

**Notes for the implementer:**
- `parseGpx` throws on invalid GPX; catch per-file and surface the message inline, do not abort the whole add.
- A draft entry is `{ track: Track; fileName: string }`. Renaming sets `entry.track.riderName`. Because `open` copies each track with `{ ...track }`, editing a draft entry's `riderName` never touches the caller's array until Process passes the committed list back.
- The Process handler is `async`: disable the button + show "Processing…", `await this.processCb(tracks, this.dirty)`. If it resolves, call `close()`. If it throws, re-enable the button and show the error message in the log area (`String(err.message ?? err)`) — keep the modal open.
- `ridesChanged` (the `dirty` flag) starts `false` in `open`, flips to `true` on any add or remove, and is **not** changed by rename.
- The backdrop click closes (cancel) only when the click target is the backdrop itself, not a child (`if (e.target === backdrop) this.close()`).
- Process is disabled whenever the draft list is empty.

- [ ] **Step 1: Create the `ConfigModal` skeleton with show/hide and draft state**

Create `src/ui/config.ts`:

```ts
import type { Track } from '../types';
import { parseGpx } from '../parser';
import { riderColor } from './colors';

type DraftEntry = { track: Track; fileName: string };

export class ConfigModal {
  private host: HTMLElement;
  private backdrop: HTMLElement;
  private dialog!: HTMLElement;
  private listEl!: HTMLElement;
  private logEl!: HTMLElement;
  private processBtn!: HTMLButtonElement;
  private fileInput!: HTMLInputElement;

  private draft: DraftEntry[] = [];
  private dirty = false;
  private shown = false;
  private processCb: (tracks: Track[], ridesChanged: boolean) => Promise<void> =
    async () => {};

  constructor(host: HTMLElement) {
    this.host = host;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'kp-modal-backdrop';
    this.backdrop.style.display = 'none';
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.buildDialog();
    this.host.append(this.backdrop);
  }

  isOpen(): boolean {
    return this.shown;
  }

  onProcess(cb: (tracks: Track[], ridesChanged: boolean) => Promise<void>): void {
    this.processCb = cb;
  }

  setStatus(text: string): void {
    this.logEl.textContent = text;
    this.logEl.classList.remove('kp-config-error');
  }

  open(currentTracks: Track[]): void {
    this.draft = currentTracks.map((t) => ({
      track: { ...t },
      fileName: t.riderName,
    }));
    this.dirty = false;
    this.logEl.textContent = '';
    this.logEl.classList.remove('kp-config-error');
    this.renderList();
    this.backdrop.style.display = 'flex';
    this.shown = true;
  }

  close(): void {
    this.backdrop.style.display = 'none';
    this.shown = false;
    this.draft = [];
  }

  private buildDialog(): void {
    // filled in next steps
  }

  private renderList(): void {
    // filled in next steps
  }
}
```

- [ ] **Step 2: Build the dialog DOM (title, list, add button, process button, log area)**

Implement `buildDialog()`:

```ts
  private buildDialog(): void {
    const dialog = document.createElement('div');
    dialog.className = 'kp-modal';

    const title = document.createElement('h2');
    title.textContent = 'Configure ride';

    this.listEl = document.createElement('div');
    this.listEl.className = 'kp-config-list';

    const addBtn = document.createElement('button');
    addBtn.className = 'kp-config-add';
    addBtn.type = 'button';
    addBtn.textContent = '+ Add GPX';
    addBtn.onclick = () => this.fileInput.click();

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.gpx';
    this.fileInput.multiple = true;
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => this.addFiles());

    this.processBtn = document.createElement('button');
    this.processBtn.className = 'kp-config-process';
    this.processBtn.type = 'button';
    this.processBtn.textContent = 'Process';
    this.processBtn.onclick = () => this.process();

    this.logEl = document.createElement('div');
    this.logEl.className = 'kp-config-log';

    dialog.append(title, this.listEl, addBtn, this.fileInput, this.processBtn, this.logEl);
    this.backdrop.append(dialog);
    this.dialog = dialog;
  }
```

- [ ] **Step 3: Implement `renderList()` — one row per draft entry**

Add to the class:

```ts
  private renderList(): void {
    this.listEl.innerHTML = '';
    this.draft.forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = 'kp-config-row';

      const swatch = document.createElement('span');
      swatch.className = 'kp-swatch';
      swatch.style.background = riderColor(i);

      const name = document.createElement('input');
      name.className = 'kp-config-name';
      name.value = entry.track.riderName;
      name.setAttribute('aria-label', `Rider ${i + 1} name`);
      name.addEventListener('input', () => { entry.track.riderName = name.value; });

      const file = document.createElement('span');
      file.className = 'kp-config-file';
      file.textContent = entry.fileName;

      const remove = document.createElement('button');
      remove.className = 'kp-config-remove';
      remove.type = 'button';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', `Remove ${entry.fileName}`);
      remove.onclick = () => {
        this.draft.splice(i, 1);
        this.dirty = true;
        this.renderList();
      };

      row.append(swatch, name, file, remove);
      this.listEl.append(row);
    });
    this.processBtn.disabled = this.draft.length === 0;
  }
```

- [ ] **Step 4: Implement `addFiles()` — parse picked files, append or show inline error**

Add to the class:

```ts
  private async addFiles(): Promise<void> {
    const files = Array.from(this.fileInput.files ?? []);
    this.fileInput.value = ''; // allow re-picking the same file later
    if (files.length === 0) return;

    const errors: string[] = [];
    for (const file of files) {
      try {
        const track = parseGpx(await file.text(), file.name);
        this.draft.push({ track, fileName: file.name });
        this.dirty = true;
      } catch (e) {
        errors.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    this.renderList();
    if (errors.length) {
      this.logEl.textContent = errors.join(' | ');
      this.logEl.classList.add('kp-config-error');
    }
  }
```

- [ ] **Step 5: Implement `process()` — commit, await host, close on success / stay open on error**

Add to the class:

```ts
  private async process(): Promise<void> {
    if (this.draft.length === 0) return;
    const tracks = this.draft.map((e) => e.track);
    const ridesChanged = this.dirty;

    this.processBtn.disabled = true;
    this.processBtn.textContent = 'Processing…';
    try {
      await this.processCb(tracks, ridesChanged);
      this.close();
    } catch (e) {
      this.logEl.textContent = (e as Error).message ?? String(e);
      this.logEl.classList.add('kp-config-error');
    } finally {
      this.processBtn.disabled = this.draft.length === 0;
      this.processBtn.textContent = 'Process';
    }
  }
```

- [ ] **Step 6: Append modal + gear styles to `styles.css`**

Append to `src/ui/styles.css`:

```css
.kp-gear { background: #2a2a2a; color: #fff; border: 1px solid #555; border-radius: 4px;
  font-size: 15px; line-height: 1; padding: 4px 8px; cursor: pointer; }
.kp-gear:hover { background: #3a3a3a; }
.kp-modal-backdrop { position: fixed; inset: 0; z-index: 2000; display: flex;
  align-items: center; justify-content: center; background: rgba(0,0,0,0.5); }
.kp-modal { background: #fff; border-radius: 10px; padding: 18px 20px; width: 460px;
  max-width: calc(100vw - 32px); max-height: calc(100vh - 64px); overflow-y: auto;
  box-shadow: 0 10px 40px rgba(0,0,0,0.3); }
.kp-modal h2 { font-size: 18px; margin: 0 0 12px; }
.kp-config-list { display: flex; flex-direction: column; gap: 6px; }
.kp-config-row { display: flex; align-items: center; gap: 8px; padding: 4px 0;
  border-bottom: 1px solid #eee; }
.kp-config-name { flex: 1 1 auto; min-width: 0; padding: 4px 6px; font-size: 14px;
  border: 1px solid #bbb; border-radius: 4px; }
.kp-config-file { flex: 0 1 auto; font-size: 12px; color: #888; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; max-width: 130px; }
.kp-config-remove { flex: 0 0 auto; border: none; background: none; color: #b00;
  font-size: 14px; cursor: pointer; padding: 2px 6px; }
.kp-config-add { margin-top: 10px; padding: 6px 12px; cursor: pointer; }
.kp-config-process { display: block; width: 100%; margin-top: 14px; padding: 9px;
  font-size: 15px; font-weight: 600; color: #fff; background: #2a7; border: none;
  border-radius: 6px; cursor: pointer; }
.kp-config-process:disabled { background: #aaa; cursor: default; }
.kp-config-log { margin-top: 10px; font-size: 13px; color: #555; min-height: 18px; }
.kp-config-log.kp-config-error { color: #b00; }
```

- [ ] **Step 7: Typecheck**

Run: `npm run build`
Expected: `tsc` passes with no errors and `vite build` completes. (No unit test for this UI-glue class, per Global Constraints — manual verification happens end-to-end in Task 2.)

- [ ] **Step 8: Commit**

```bash
git add src/ui/config.ts src/ui/styles.css
git commit -m "feat: ConfigModal component for ride configuration"
```

---

### Task 2: Wire the modal into `main.ts` and make the header read-only

**Files:**
- Modify: `src/main.ts`

**Interfaces:**
- Consumes from Task 1: `ConfigModal` (`new ConfigModal(document.body)`, `.open(tracks)`, `.close()`, `.onProcess(cb)`, `.setStatus(text)`, `.isOpen()`).
- The existing pipeline functions are unchanged: `parseGpx` (now only called inside the modal), `getOsmData(tracks, [])`, `synchronizeTracks`, `computeResults`, `computeLeaderboard`, `resolvePhotoFinish`, and the module-level `recomputeAndRender()`.

**Notes for the implementer:**
- The modal now produces parsed `Track[]`; `main.ts` no longer parses files itself. Remove the header `fileInput` and its `change` listener entirely.
- `recomputeAndRender()` already calls `synchronizeTracks` + `computeResults` against the module `signs`/`places` and resets `shownOnMap` — reuse it as-is. The only new responsibility in `onProcess` is fetching OSM signs **only when `ridesChanged`**, then committing `tracks` and calling `recomputeAndRender()`.
- `onProcess` must throw on a fatal pipeline error so the modal stays open. "Fatal" = no usable tracks. Since the modal guarantees ≥1 parsed track before calling, the realistic failure is the OSM fetch. Match today's behavior: an OSM failure is **not** fatal (it falls back to zero signs and still renders the map), so surface it via `config.setStatus(...)` but let `onProcess` resolve so the modal closes onto the map.
- Keep `signs`/`places` across a rename-only Process (when `!ridesChanged`) by not refetching.
- `renderRiders()` becomes read-only: swatch + a `<span>` name (no `<input>`, no `input` listener). The clock-sync badge logic stays.
- Open the modal on load instead of relying on a header input. The map is still constructed first (so Leaflet initializes at full width under `kp-no-data`).

- [ ] **Step 1: Replace `buildLayout` header — drop file input, add gear button**

In `src/main.ts`, change the `buildLayout` return type and header construction. Replace the `fileInput` creation and the `header.append(...)` line. New header section:

```ts
function buildLayout(): {
  mapEl: HTMLElement;
  panelEl: HTMLElement;
  ridersEl: HTMLElement;
  gearBtn: HTMLButtonElement;
  status: HTMLElement;
} {
  const app = document.getElementById('app')!;
  app.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'kp-header';
  const h1 = document.createElement('h1');
  h1.textContent = '👑 King of Pancartes';
  const gearBtn = document.createElement('button');
  gearBtn.className = 'kp-gear';
  gearBtn.type = 'button';
  gearBtn.textContent = '⚙️';
  gearBtn.setAttribute('aria-label', 'Configure ride');
  const status = document.createElement('span');
  status.className = 'kp-status';
  const ridersEl = document.createElement('div');
  ridersEl.className = 'kp-riders';
  header.append(h1, gearBtn, status, ridersEl);

  const mapEl = document.createElement('div');
  mapEl.id = 'map';

  const panelEl = document.createElement('div');
  panelEl.className = 'kp-panel';

  app.append(header, mapEl, panelEl);
  return { mapEl, panelEl, ridersEl, gearBtn, status };
}
```

Update the destructuring line accordingly:

```ts
const { mapEl, panelEl, ridersEl, gearBtn, status } = buildLayout();
```

- [ ] **Step 2: Update imports — add `ConfigModal`**

At the top of `src/main.ts`, add the import alongside the other `./ui/*` imports:

```ts
import { ConfigModal } from './ui/config';
```

(`parseGpx` is still imported because `main.ts` keeps no other use — verify after wiring; if `parseGpx` becomes unused, remove its import to keep the typecheck clean.)

- [ ] **Step 3: Make `renderRiders()` read-only**

Replace the `<input>` block inside `renderRiders()` (the `const input = document.createElement('input'); … wrap.append(swatch, input);` portion) with a read-only span. The full replacement for the body of the `tracks.forEach(...)` callback:

```ts
  tracks.forEach((track, i) => {
    const wrap = document.createElement('label');
    wrap.className = 'kp-rider';

    const swatch = document.createElement('span');
    swatch.className = 'kp-swatch';
    swatch.style.background = riderColor(i);

    const name = document.createElement('span');
    name.className = 'kp-rider-name';
    name.textContent = track.riderName;

    wrap.append(swatch, name);

    const sync = syncs.find((s) => s.riderId === track.riderId);
    if (sync) {
      const badge = document.createElement('span');
      badge.className = 'kp-sync';
      badge.textContent = syncBadge(sync);
      badge.title = sync.reference
        ? 'Reference clock — other riders are aligned to this one'
        : sync.matched
          ? `Clock offset corrected by ${(sync.appliedMs / 1000).toFixed(0)}s to match the reference rider`
          : 'No shared route with the reference rider — clock not corrected';
      wrap.append(badge);
    }

    ridersEl.append(wrap);
  });
```

Note: `.kp-rider-name` is now a `<span>`. The existing input-oriented CSS (`width`, `background`, `:focus`) is harmless on a span; leave it.

- [ ] **Step 4: Instantiate the modal, wire `onProcess`, gear, and open-on-load**

Replace the entire `fileInput.addEventListener('change', …)` block at the bottom of `src/main.ts` with the modal wiring:

```ts
const config = new ConfigModal(document.body);

config.onProcess(async (newTracks, ridesChanged) => {
  tracks = newTracks;

  if (ridesChanged) {
    try {
      config.setStatus('Fetching signs from OpenStreetMap…');
      const osm = await getOsmData(tracks, []);
      signs = osm.signs;
      places = osm.places;
    } catch (e) {
      // Non-fatal: fall back to no signs and still render the map.
      signs = [];
      places = [];
      config.setStatus(`Sign lookup failed: ${(e as Error).message}`);
    }
  }

  recomputeAndRender();
  status.textContent = `${tracks.length} riders · ${signs.length} signs`;
});

gearBtn.addEventListener('click', () => {
  if (!config.isOpen()) config.open(tracks);
});

config.open(tracks); // open on load over the empty map
```

- [ ] **Step 5: Typecheck and run the existing suite**

Run: `npm run build`
Expected: `tsc` passes, `vite build` completes. If `tsc` reports `parseGpx` is unused in `main.ts`, remove its import line and re-run.

Run: `npm test`
Expected: the full existing Vitest suite passes (no test files changed; this is a regression gate).

- [ ] **Step 6: Manual verification in the browser**

Run: `npm run dev` and open the printed URL.

Verify each:
1. On load the **Configure ride** modal is open over an empty full-width map.
2. **+ Add GPX** → pick one `.gpx` → a row appears with swatch, editable name, filename, ✕. Add a second file separately → it **appends** (the first row stays).
3. Editing a name in a row updates the field; removing a row with ✕ drops it.
4. Adding an invalid/non-GPX file shows a red error in the log area and does not add a row.
5. **Process** is disabled with an empty list; with ≥1 file it shows "Processing…", fetches signs, then closes onto the map with the timeline/leaderboard populated and the header showing read-only rider names + "N riders · M signs".
6. Click the **⚙️ gear** → the modal reopens pre-filled with the current files/names. Change a name only and Process → map updates, no network refetch needed (names update in header/panel).
7. Reopen, click the **backdrop** (outside the dialog) → modal closes with no changes applied (edits discarded).

- [ ] **Step 7: Commit**

```bash
git add src/main.ts
git commit -m "feat: drive ride configuration from the modal; read-only header riders"
```

---

## Self-Review

**Spec coverage:**
- Modal with file list (swatch, editable name, filename, ✕ remove) → Task 1 Step 3. ✓
- "+ Add GPX" appends, parses, inline per-row/log error → Task 1 Steps 2, 4. ✓
- Process: disabled when empty, "Processing…", commit + pipeline + close on success → Task 1 Step 5, Task 2 Step 4. ✓
- Status/log under Process; stays open on error → Task 1 Steps 2, 5. ✓
- Backdrop / ✕ cancel discards edits, reverts to committed state (copy-on-open) → Task 1 Steps 1, 5; Global Constraints. ✓ (✕ is the backdrop click in this design; there is no separate ✕ glyph — the backdrop is the cancel affordance. Acceptable per the chosen "Process or backdrop-cancel" option.)
- Top bar: gear + read-only rider swatches/names → Task 2 Steps 1, 3. ✓
- Open on load over empty map → Task 2 Step 4. ✓
- Re-process always recomputes (via `recomputeAndRender`), OSM refetch only when `ridesChanged`, header keeps summary → Task 2 Step 4. ✓
- Manual photo-finish picks/toggles discarded on Process → `recomputeAndRender` already resets `shownOnMap` and rebuilds `results`. ✓

**Note on the chosen close affordance:** the spec mentions "✕" and "backdrop". This plan implements cancel as a backdrop click (the simplest form of the approved "Process or backdrop-cancel" option) and does not add a separate ✕ button. If a visible ✕ is wanted, it is a one-line addition in Task 1 Step 2; flagged here so the reviewer treats its absence as intentional, not a gap.

**Placeholder scan:** none — every code step contains complete code.

**Type consistency:** `ConfigModal` method names (`open`, `close`, `onProcess`, `setStatus`, `isOpen`) match between Task 1 (definition) and Task 2 (use). `onProcess` signature `(tracks: Track[], ridesChanged: boolean) => Promise<void>` matches the `config.onProcess(async (newTracks, ridesChanged) => …)` call. `buildLayout` return object adds `gearBtn`, drops `fileInput`; destructuring updated to match.
