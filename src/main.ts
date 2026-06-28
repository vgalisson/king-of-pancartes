import 'leaflet/dist/leaflet.css';
import './ui/styles.css';
import { parseGpx } from './parser';
import { getSigns } from './signProvider';
import { computeResults, orderByTime } from './pipeline';
import { computeLeaderboard } from './scorer';
import { resolvePhotoFinish } from './resolver';
import { RaceMap } from './ui/map';
import { SidePanel } from './ui/panel';
import { DEFAULT_RADIUS_M, DEFAULT_SCORING } from './types';
import type { Sign, SignResult, Track } from './types';

let tracks: Track[] = [];
let signs: Sign[] = [];
let results: SignResult[] = [];

function buildLayout(): { mapEl: HTMLElement; panelEl: HTMLElement; fileInput: HTMLInputElement; status: HTMLElement } {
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
  header.append(h1, fileInput, status);

  const mapEl = document.createElement('div');
  mapEl.id = 'map';

  const panelEl = document.createElement('div');
  panelEl.className = 'kp-panel';

  app.append(header, mapEl, panelEl);
  return { mapEl, panelEl, fileInput, status };
}

const { mapEl, panelEl, fileInput, status } = buildLayout();
const raceMap = new RaceMap(mapEl);
const panel = new SidePanel(panelEl);

function nameById(): Map<string, string> {
  return new Map(tracks.map((t) => [t.riderId, t.riderName]));
}

function recomputeAndRender(): void {
  results = computeResults(tracks, signs, DEFAULT_RADIUS_M, DEFAULT_SCORING);
  const ordered = orderByTime(results);
  const board = computeLeaderboard(results, tracks);
  raceMap.setRiderColors(tracks.map((t) => t.riderId));
  raceMap.render(tracks, results);
  panel.render(ordered, board, nameById());
}

panel.onSelectSign((signId) => raceMap.focusSign(signId));

panel.onResolve((signId, winnerId) => {
  results = results.map((r) =>
    r.sign.id === signId ? resolvePhotoFinish(r, winnerId, DEFAULT_SCORING) : r,
  );
  const ordered = orderByTime(results);
  const board = computeLeaderboard(results, tracks);
  raceMap.render(tracks, results);
  panel.render(ordered, board, nameById());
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
    results = [];
    recomputeAndRender();
    return;
  }

  try {
    status.textContent = 'Fetching signs from OpenStreetMap…';
    signs = await getSigns(tracks, []);
    status.textContent = `${tracks.length} riders · ${signs.length} signs` +
      (errors.length ? ` · ${errors.length} file error(s)` : '');
  } catch (e) {
    signs = [];
    status.textContent = `Sign lookup failed: ${(e as Error).message}`;
  }

  recomputeAndRender();
});
