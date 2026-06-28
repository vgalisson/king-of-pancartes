import 'leaflet/dist/leaflet.css';
import './ui/styles.css';
import { parseGpx } from './parser';
import { getOsmData } from './signProvider';
import { computeResults, orderByTime } from './pipeline';
import { computeLeaderboard } from './scorer';
import { resolvePhotoFinish } from './resolver';
import { RaceMap } from './ui/map';
import { SidePanel } from './ui/panel';
import { riderColor } from './ui/colors';
import { DEFAULT_RADIUS_M, DEFAULT_SCORING } from './types';
import type { Place, Sign, SignResult, Track } from './types';

let tracks: Track[] = [];
let signs: Sign[] = [];
let places: Place[] = [];
let results: SignResult[] = [];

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
const raceMap = new RaceMap(mapEl);
const panel = new SidePanel(panelEl);

function nameById(): Map<string, string> {
  return new Map(tracks.map((t) => [t.riderId, t.riderName]));
}

// Re-render only the name-dependent views (timeline + leaderboard).
// Used after a rider rename so the map is NOT re-fit/zoomed and the
// pipeline is NOT recomputed (which would wipe manual photo-finish results).
function renderPanel(): void {
  const ordered = orderByTime(results);
  const board = computeLeaderboard(results, tracks);
  panel.render(ordered, board, nameById());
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
    ridersEl.append(wrap);
  });
}

function recomputeAndRender(): void {
  results = computeResults(tracks, signs, places, DEFAULT_RADIUS_M, DEFAULT_SCORING);
  raceMap.setRiderColors(tracks.map((t) => t.riderId));
  raceMap.render(tracks, results);
  renderRiders();
  renderPanel();
}

panel.onSelectSign((signId) => raceMap.focusSign(signId));

panel.onResolve((signId, winnerId) => {
  results = results.map((r) =>
    r.sign.id === signId ? resolvePhotoFinish(r, winnerId, DEFAULT_SCORING) : r,
  );
  raceMap.render(tracks, results);
  renderPanel();
});

panel.onDismiss((signId) => {
  results = results.map((r) =>
    r.sign.id === signId
      ? { ...r, status: 'no-contest', winnerId: null, points: 0, lowConfidence: false }
      : r,
  );
  raceMap.render(tracks, results);
  renderPanel();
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
