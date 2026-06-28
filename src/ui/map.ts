import L from 'leaflet';
import type { Track, SignResult } from '../types';
import { riderColor } from './colors';

const GRAY = '#9e9e9e';

export class RaceMap {
  private map: L.Map;
  private layer = L.layerGroup();
  private colorByRider = new Map<string, string>();
  private signLatLng = new Map<string, L.LatLngTuple>();
  private clickCb: (signId: string) => void = () => {};

  constructor(container: HTMLElement) {
    this.map = L.map(container).setView([48.1, -1.6], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(this.map);
    // Sign flags live in a pane below the overlay pane so replay rider dots
    // (circle markers in the overlay pane) always render on top of the flag.
    this.map.createPane('signFlags');
    this.map.getPane('signFlags')!.style.zIndex = '350';
    this.layer.addTo(this.map);
  }

  // Exposes the Leaflet map so the replay controller can animate on the same view.
  getMap(): L.Map {
    return this.map;
  }

  setRiderColors(riderIds: string[]): void {
    this.colorByRider.clear();
    riderIds.forEach((id, i) => this.colorByRider.set(id, riderColor(i)));
  }

  onSignClick(cb: (signId: string) => void): void {
    this.clickCb = cb;
  }

  render(tracks: Track[], results: SignResult[]): void {
    // The map column resizes when the side panel is shown/hidden; sync
    // Leaflet's cached size before fitting bounds so it uses the real width.
    this.map.invalidateSize();
    this.layer.clearLayers();
    this.signLatLng.clear();

    const allLatLngs: L.LatLngTuple[] = [];

    for (const t of tracks) {
      const color = this.colorByRider.get(t.riderId) ?? GRAY;
      const latlngs = t.points.map((p) => [p.lat, p.lon] as L.LatLngTuple);
      allLatLngs.push(...latlngs);
      L.polyline(latlngs, { color, weight: 4, opacity: 0.7 }).addTo(this.layer);
    }

    for (const res of results) {
      const { sign, winnerId } = res;
      const color = winnerId ? (this.colorByRider.get(winnerId) ?? GRAY) : GRAY;
      const latlng: L.LatLngTuple = [sign.lat, sign.lon];
      this.signLatLng.set(sign.id, latlng);
      allLatLngs.push(latlng);
      // A checkered finish flag on a disc tinted with the winner's color. The
      // flag floats ABOVE the sign point (pole tip at the point) so it never
      // hides a rider crossing; iconAnchor is the bottom-centre of the pole.
      const icon = L.divIcon({
        className: 'kp-sign-flag',
        html: `<span class="kp-sign-flag-disc" style="background:${color}">🏁</span>` +
          '<span class="kp-sign-flag-pole"></span>',
        iconSize: [24, 32],
        iconAnchor: [12, 32],
      });
      const marker = L.marker(latlng, { icon, pane: 'signFlags' }).addTo(this.layer);
      const label = document.createElement('span');
      label.textContent = sign.name ?? sign.type;
      marker.bindTooltip(label);
      marker.on('click', () => this.clickCb(sign.id));
    }

    if (allLatLngs.length > 0) {
      this.map.fitBounds(L.latLngBounds(allLatLngs).pad(0.1));
    }
  }

  focusSign(signId: string): void {
    const latlng = this.signLatLng.get(signId);
    if (latlng) this.map.setView(latlng, 16);
  }
}
