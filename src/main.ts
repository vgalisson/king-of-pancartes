import 'leaflet/dist/leaflet.css';
import './ui/styles.css';
import { getOsmData } from './signProvider';
import { ConfigModal } from './ui/config';
import { computeResults, orderByTime } from './pipeline';
import { synchronizeTracks } from './sync';
import type { RiderSync } from './sync';
import { computeLeaderboard } from './scorer';
import { resolvePhotoFinish } from './resolver';
import { RaceMap } from './ui/map';
import { SidePanel } from './ui/panel';
import { riderColor } from './ui/colors';
import { ReplayController } from './ui/replay';
import { DEFAULT_RADIUS_M, DEFAULT_SCORING } from './types';
import type { Place, Sign, SignResult, Track } from './types';

let tracks: Track[] = [];
let signs: Sign[] = [];
let places: Place[] = [];
let results: SignResult[] = [];
let syncs: RiderSync[] = []; // per-rider clock-offset correction applied before scoring
// Not-passed signs the user has opted to draw on the map (by sign id).
let shownOnMap = new Set<string>();
let syncedTracks: Track[] = []; // clock-synced tracks, reused by the replay
let replay: ReplayController | null = null;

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
  const logo = document.createElement('img');
  logo.className = 'kp-logo';
  logo.src = 'logo_256_64.png'; // relative so it resolves under the Pages subpath too
  logo.alt = 'King of Pancarte';
  h1.append(logo);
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

const { mapEl, panelEl, ridersEl, gearBtn, status } = buildLayout();
const appEl = document.getElementById('app')!;

// The right panel is only meaningful once rides are loaded; hide it otherwise.
function updatePanelVisibility(): void {
  appEl.classList.toggle('kp-no-data', tracks.length === 0);
}
// Apply before the map is created so Leaflet initializes at the full width.
updatePanelVisibility();

const raceMap = new RaceMap(mapEl);
const panel = new SidePanel(panelEl);

function nameById(): Map<string, string> {
  return new Map(tracks.map((t) => [t.riderId, t.riderName]));
}

// Same rider→color mapping the map flags use (by track order).
function colorById(): Map<string, string> {
  return new Map(tracks.map((t, i) => [t.riderId, riderColor(i)]));
}

// Short clock-sync indicator shown next to a rider's name.
function syncBadge(sync: RiderSync): string {
  if (sync.reference) return '⏱ ref';
  if (!sync.matched) return '⏱ unsynced';
  const sec = Math.round(sync.appliedMs / 1000);
  return sec === 0 ? '⏱ ±0s' : `⏱ ${sec > 0 ? '+' : ''}${sec}s`;
}

// Re-render only the name-dependent views (timeline + leaderboard).
// Used after a rider rename so the map is NOT re-fit/zoomed and the
// pipeline is NOT recomputed (which would wipe manual photo-finish results).
function renderPanel(): void {
  const ordered = orderByTime(results);
  const board = computeLeaderboard(results, tracks);
  panel.render(ordered, board, nameById(), colorById(), shownOnMap);
}

// Signs drawn on the map: every contested sign, plus any not-passed sign the
// user has explicitly toggled on.
function renderMap(): void {
  const visible = results.filter((r) => r.status !== 'no-contest' || shownOnMap.has(r.sign.id));
  raceMap.render(tracks, visible);
}

// Color swatch + in-place editable name per rider, with a clock-sync badge.
// Renaming here only re-renders the panel (timeline + leaderboard) — it does
// NOT recompute the pipeline or re-fetch signs, so no reprocessing is needed.
function renderRiders(): void {
  ridersEl.innerHTML = '';
  tracks.forEach((track, i) => {
    const wrap = document.createElement('span');
    wrap.className = 'kp-rider';

    const swatch = document.createElement('span');
    swatch.className = 'kp-swatch';
    swatch.style.background = riderColor(i);

    const name = document.createElement('span');
    name.className = 'kp-rider-name';
    name.textContent = track.riderName;
    name.contentEditable = 'true';
    name.spellcheck = false;
    name.title = 'Click to rename';
    // Commit on blur/Enter; Escape reverts. Empty name falls back to the old one.
    const commit = (): void => {
      const next = (name.textContent ?? '').trim();
      if (!next) {
        name.textContent = track.riderName;
        return;
      }
      if (next !== track.riderName) {
        track.riderName = next;
        renderPanel();
      }
    };
    name.addEventListener('blur', commit);
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); name.blur(); }
      else if (e.key === 'Escape') { name.textContent = track.riderName; name.blur(); }
    });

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
}

function recomputeAndRender(): void {
  // Align devices onto one clock before scoring, so per-device clock skew
  // (often ~10s) can't decide "who was first". Positions are unchanged, so the
  // map and rider list still use the original tracks.
  if (replay) { replay.destroy(); replay = null; } // a recompute invalidates the open replay
  const synced = synchronizeTracks(tracks);
  syncs = synced.syncs;
  syncedTracks = synced.tracks;
  results = computeResults(synced.tracks, signs, places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
  shownOnMap = new Set(); // signs differ per upload; drop stale map toggles
  raceMap.setRiderColors(tracks.map((t) => t.riderId));
  renderMap();
  updatePanelVisibility();
  renderRiders();
  renderPanel();
}

panel.onSelectSign((signId) => raceMap.focusSign(signId));

panel.onResolve((signId, winnerId) => {
  if (replay) { replay.destroy(); replay = null; }
  results = results.map((r) =>
    r.sign.id === signId ? resolvePhotoFinish(r, winnerId, DEFAULT_SCORING) : r,
  );
  renderMap();
  renderPanel();
});

panel.onDismiss((signId) => {
  if (replay) { replay.destroy(); replay = null; }
  results = results.map((r) =>
    r.sign.id === signId
      ? { ...r, status: 'no-contest', winnerId: null, points: 0, lowConfidence: false }
      : r,
  );
  renderMap();
  renderPanel();
});

panel.onToggleMap((signId, show) => {
  if (replay) { replay.destroy(); replay = null; }
  if (show) shownOnMap.add(signId);
  else shownOnMap.delete(signId);
  renderMap();
  renderPanel(); // flip the show/hide label and re-sync the master toggle
});

panel.onToggleMapAll((signIds, show) => {
  if (replay) { replay.destroy(); replay = null; }
  for (const id of signIds) {
    if (show) shownOnMap.add(id);
    else shownOnMap.delete(id);
  }
  renderMap();
  renderPanel(); // re-sync the individual checkboxes
});

// Open the on-map replay for a contested sign. Shared by the side-panel
// replay control and clicking the sign's flag on the map.
function startReplay(signId: string): void {
  if (replay) { replay.destroy(); replay = null; }
  const result = results.find((r) => r.sign.id === signId);
  if (!result || result.crossings.length === 0) return;
  raceMap.focusSign(signId);
  const colorByRider = new Map(tracks.map((t, i) => [t.riderId, riderColor(i)]));
  replay = new ReplayController({
    map: raceMap.getMap(),
    tracks: syncedTracks,
    sign: result.sign,
    crossings: result.crossings,
    colorByRider,
    nameById: nameById(),
    onExit: () => { replay = null; },
  });
}

panel.onReplay(startReplay);
raceMap.onSignClick(startReplay);

const config = new ConfigModal(document.body);

config.onProcess(async (newTracks, ridesChanged) => {
  // Fetch signs before committing any state. If the fetch fails we throw,
  // which keeps the modal open (ConfigModal shows the message) and leaves the
  // previously processed ride intact so the user can retry or cancel cleanly.
  if (ridesChanged) {
    config.setStatus('Fetching signs from OpenStreetMap…');
    try {
      const osm = await getOsmData(newTracks, []);
      signs = osm.signs;
      places = osm.places;
    } catch (e) {
      throw new Error(`Sign lookup failed: ${(e as Error).message}`);
    }
  }

  tracks = newTracks;
  recomputeAndRender();
  status.textContent = `${tracks.length} riders · ${signs.length} signs`;
});

// Renaming an existing rider in the modal applies live, like the top-bar edit:
// update the live track and re-render the name-dependent views only (no
// recompute, no OSM re-fetch). New files not yet processed have no match here.
config.onRename((riderId, newName) => {
  const t = tracks.find((tr) => tr.riderId === riderId);
  if (!t || t.riderName === newName) return;
  t.riderName = newName;
  renderRiders();
  renderPanel();
});

gearBtn.addEventListener('click', () => {
  if (!config.isOpen()) config.open(tracks);
});

config.open(tracks); // open on load over the empty map
