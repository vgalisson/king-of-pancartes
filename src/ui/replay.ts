import L from 'leaflet';
import type { Crossing, Sign, Track } from '../types';
import { haversine } from '../geo';
import { replayWindow, interpolatePosition, crossingOrder, speedKmh } from '../replay';
import { formatClock } from './format';

const DEFAULT_LEAD_IN_MS = 30_000;
const TAIL_MS = 5_000;
const LEAD_IN_PRESETS_MS = [10_000, 30_000, 60_000];
const SPEEDS = [1, 2, 4];

export type ReplayDeps = {
  map: L.Map;
  tracks: Track[];            // clock-synced
  sign: Sign;
  crossings: Crossing[];      // this sign's crossings (ascending)
  colorByRider: Map<string, string>;
  nameById: Map<string, string>;
  onExit: () => void;         // called after the user closes the replay
};

export class ReplayController {
  private readonly d: ReplayDeps;
  private readonly order: { riderId: string; timeMs: number }[];

  private leadInMs = DEFAULT_LEAD_IN_MS;
  private startMs = 0;
  private endMs = 0;
  private currentMs = 0;
  private playing = false;
  private speed = 1;
  private rafId: number | null = null;
  private lastTs = 0;

  private layer = L.layerGroup();
  private dots = new Map<string, L.CircleMarker>();
  private rows = new Map<string, { dist: HTMLElement; speed: HTMLElement; stamp: HTMLElement }>();

  private bar!: HTMLElement;
  private readout!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private scrubber!: HTMLInputElement;
  private timeLabel!: HTMLElement;
  private speedBtns: { s: number; el: HTMLButtonElement }[] = [];
  private leadBtns: { ms: number; el: HTMLButtonElement }[] = [];
  private readonly keyHandler: (e: KeyboardEvent) => void;

  constructor(deps: ReplayDeps) {
    this.d = deps;
    this.order = crossingOrder(deps.crossings);

    this.computeWindow();
    this.currentMs = this.startMs;

    this.buildDots();
    this.buildBar();
    this.buildReadout();
    this.layer.addTo(this.d.map);

    this.keyHandler = (e) => { if (e.key === 'Escape') this.exit(); };
    document.addEventListener('keydown', this.keyHandler);

    this.updateScene();
  }

  private computeWindow(): void {
    const w = replayWindow(this.d.crossings, this.d.tracks, this.leadInMs, TAIL_MS);
    this.startMs = w.startMs;
    this.endMs = w.endMs;
  }

  private buildDots(): void {
    for (const t of this.d.tracks) {
      const color = this.d.colorByRider.get(t.riderId) ?? '#888';
      // No name label on the dot — the readout panel already lists each rider.
      const marker = L.circleMarker([0, 0], {
        radius: 7, color: '#222', weight: 2, fillColor: color, fillOpacity: 1,
      });
      this.dots.set(t.riderId, marker);
    }
  }

  private buildBar(): void {
    const bar = document.createElement('div');
    bar.className = 'kp-replay-bar';

    this.playBtn = document.createElement('button');
    this.playBtn.textContent = '▶';
    this.playBtn.onclick = () => this.togglePlay();

    this.scrubber = document.createElement('input');
    this.scrubber.type = 'range';
    this.scrubber.className = 'kp-replay-scrub';
    this.scrubber.min = String(this.startMs);
    this.scrubber.max = String(this.endMs);
    this.scrubber.step = '100';
    this.scrubber.value = String(this.currentMs);
    this.scrubber.oninput = () => this.scrubTo(Number(this.scrubber.value));

    this.timeLabel = document.createElement('span');
    this.timeLabel.className = 'kp-replay-time';

    const speeds = document.createElement('span');
    speeds.className = 'kp-replay-speeds';
    for (const s of SPEEDS) {
      const b = document.createElement('button');
      b.textContent = `${s}×`;
      b.onclick = () => this.setSpeed(s);
      this.speedBtns.push({ s, el: b });
      speeds.append(b);
    }

    const lead = document.createElement('span');
    lead.className = 'kp-replay-lead';
    lead.append(document.createTextNode('lead-in'));
    for (const ms of LEAD_IN_PRESETS_MS) {
      const b = document.createElement('button');
      b.textContent = `${ms / 1000}s`;
      b.onclick = () => this.setLeadIn(ms);
      this.leadBtns.push({ ms, el: b });
      lead.append(b);
    }

    const exit = document.createElement('button');
    exit.textContent = '✕';
    exit.onclick = () => this.exit();

    bar.append(this.playBtn, this.scrubber, this.timeLabel, speeds, lead, exit);
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.disableScrollPropagation(bar);
    this.d.map.getContainer().append(bar);
    this.bar = bar;

    this.markActive();
  }

  private buildReadout(): void {
    const panel = document.createElement('div');
    panel.className = 'kp-replay-readout';

    const title = document.createElement('div');
    title.className = 'kp-replay-readout-title';
    title.textContent = this.d.sign.name ?? this.d.sign.type;
    panel.append(title);

    for (const t of this.d.tracks) {
      const row = document.createElement('div');
      row.className = 'kp-replay-row';

      const sw = document.createElement('span');
      sw.className = 'kp-swatch';
      sw.style.background = this.d.colorByRider.get(t.riderId) ?? '#888';

      const name = document.createElement('span');
      name.className = 'kp-replay-name';
      name.textContent = this.d.nameById.get(t.riderId) ?? t.riderId;

      const dist = document.createElement('span');
      dist.className = 'kp-replay-dist';

      const speed = document.createElement('span');
      speed.className = 'kp-replay-kmh';

      const stamp = document.createElement('span');
      stamp.className = 'kp-replay-stamp';

      row.append(sw, name, dist, speed, stamp);
      panel.append(row);
      this.rows.set(t.riderId, { dist, speed, stamp });
    }

    L.DomEvent.disableClickPropagation(panel);
    this.d.map.getContainer().append(panel);
    this.readout = panel;
  }

  private markActive(): void {
    for (const { s, el } of this.speedBtns) el.classList.toggle('active', s === this.speed);
    for (const { ms, el } of this.leadBtns) el.classList.toggle('active', ms === this.leadInMs);
  }

  private updateScene(): void {
    for (const t of this.d.tracks) {
      const pos = interpolatePosition(t, this.currentMs);
      const marker = this.dots.get(t.riderId)!;
      if (pos) {
        marker.setLatLng([pos.lat, pos.lon]);
        if (!this.layer.hasLayer(marker)) this.layer.addLayer(marker);
      } else if (this.layer.hasLayer(marker)) {
        this.layer.removeLayer(marker);
      }
      const row = this.rows.get(t.riderId)!;
      row.dist.textContent = pos ? `${Math.round(haversine(pos, this.d.sign))} m` : '—';
      const kmh = speedKmh(t, this.currentMs);
      row.speed.textContent = kmh === null ? '—' : `${Math.round(kmh)} km/h`;
    }

    for (const o of this.order) {
      const row = this.rows.get(o.riderId);
      if (row) row.stamp.textContent = this.currentMs >= o.timeMs ? `✓ ${formatClock(o.timeMs)}` : '';
    }

    this.scrubber.value = String(this.currentMs);
    this.timeLabel.textContent = formatClock(this.currentMs);
  }

  private togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  private play(): void {
    if (this.currentMs >= this.endMs) this.currentMs = this.startMs; // replay from the top
    this.playing = true;
    this.playBtn.textContent = '⏸';
    this.lastTs = 0;
    this.rafId = requestAnimationFrame((ts) => this.frame(ts));
  }

  private pause(): void {
    this.playing = false;
    this.playBtn.textContent = '▶';
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private frame(ts: number): void {
    if (!this.playing) return;
    if (this.lastTs === 0) this.lastTs = ts;
    this.currentMs += (ts - this.lastTs) * this.speed;
    this.lastTs = ts;
    if (this.currentMs >= this.endMs) {
      this.currentMs = this.endMs;
      this.updateScene();
      this.pause();
      return;
    }
    this.updateScene();
    this.rafId = requestAnimationFrame((t) => this.frame(t));
  }

  private scrubTo(ms: number): void {
    this.pause();
    this.currentMs = ms;
    this.updateScene();
  }

  private setSpeed(s: number): void {
    this.speed = s;
    this.markActive();
  }

  private setLeadIn(ms: number): void {
    this.leadInMs = ms;
    this.computeWindow();
    this.currentMs = Math.min(Math.max(this.currentMs, this.startMs), this.endMs);
    this.scrubber.min = String(this.startMs);
    this.scrubber.max = String(this.endMs);
    this.markActive();
    this.updateScene();
  }

  private exit(): void {
    this.destroy();
    this.d.onExit();
  }

  // Remove all replay artefacts and stop the loop, restoring the pre-replay map.
  destroy(): void {
    this.pause();
    document.removeEventListener('keydown', this.keyHandler);
    this.d.map.removeLayer(this.layer);
    this.layer.clearLayers();
    this.bar.remove();
    this.readout.remove();
  }
}
