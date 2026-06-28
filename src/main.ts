import 'leaflet/dist/leaflet.css';
import './ui/styles.css';
import { parseGpx } from './parser';
import { getOsmData } from './signProvider';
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
  fileInput: HTMLInputElement;
  status: HTMLElement;
} {
  const app = document.getElementById('app')!;
  app.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'kp-header';
  const h1 = document.createElement('h1');
  h1.textContent = '👑 King of Pancartes';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.gpx';
  fileInput.multiple = true;
  const status = document.createElement('span');
  status.className = 'kp-status';
  const ridersEl = document.createElement('div');
  ridersEl.className = 'kp-riders';
  header.append(h1, fileInput, status, ridersEl);

  const mapEl = document.createElement('div');
  mapEl.id = 'map';

  const panelEl = document.createElement('div');
  panelEl.className = 'kp-panel';

  app.append(header, mapEl, panelEl);
  return { mapEl, panelEl, ridersEl, fileInput, status };
}

const { mapEl, panelEl, ridersEl, fileInput, status } = buildLayout();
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
  panel.render(ordered, board, nameById(), shownOnMap);
}

// Signs drawn on the map: every contested sign, plus any not-passed sign the
// user has explicitly toggled on.
function renderMap(): void {
  const visible = results.filter((r) => r.status !== 'no-contest' || shownOnMap.has(r.sign.id));
  raceMap.render(tracks, visible);
}

// Editable name field per rider, with a color swatch matching the map.
function renderRiders(): void {
  ridersEl.innerHTML = '';
  tracks.forEach((track, i) => {
    const wrap = document.createElement('label');
    wrap.className = 'kp-rider';

    const swatch = document.createElement('span');
    swatch.className = 'kp-swatch';
    swatch.style.background = riderColor(i);

    const input = document.createElement('input');
    input.className = 'kp-rider-name';
    input.value = track.riderName;
    input.setAttribute('aria-label', `Rider ${i + 1} name`);
    input.addEventListener('input', () => {
      track.riderName = input.value;
      renderPanel();
    });

    wrap.append(swatch, input);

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

panel.onReplay((signId) => {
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
});

fileInput.addEventListener('change', async () => {
  const files = Array.from(fileInput.files ?? []);
  if (files.length === 0) return;

  status.textContent = 'Parsing rides…';
  const errors: string[] = [];
  const newTracks: Track[] = [];
  for (const file of files) {
    try {
      newTracks.push(parseGpx(await file.text(), file.name));
    } catch (e) {
      errors.push(`${file.name}: ${(e as Error).message}`);
    }
  }
  tracks = newTracks;

  if (tracks.length === 0) {
    status.textContent = errors.join(' | ') || 'No valid GPX files.';
    signs = [];
    places = [];
    results = [];
    recomputeAndRender();
    return;
  }

  try {
    status.textContent = 'Fetching signs from OpenStreetMap…';
    const osm = await getOsmData(tracks, []);
    signs = osm.signs;
    places = osm.places;
    status.textContent = `${tracks.length} riders · ${signs.length} signs` +
      (errors.length ? ` · ${errors.length} file error(s)` : '');
  } catch (e) {
    signs = [];
    places = [];
    status.textContent = `Sign lookup failed: ${(e as Error).message}`;
  }

  recomputeAndRender();
});
