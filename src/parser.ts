import type { GeoPoint, Track } from './types';

function makeId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'rider-' + Math.abs(Date.now() ^ (Math.random() * 1e9)).toString(36);
}

function firstTagText(root: Document | Element, tag: string): string | null {
  const el = root.getElementsByTagName(tag)[0];
  return el?.textContent?.trim() || null;
}

export function parseGpx(xml: string, fallbackName: string): Track {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Invalid GPX: XML could not be parsed');
  }

  const trk = doc.getElementsByTagName('trk')[0];
  const riderName =
    (trk && firstTagText(trk, 'name')) || // <trk><name> takes priority
    firstTagText(doc, 'name') ||          // fall back to <metadata>/document-level <name>
    fallbackName;

  const points: GeoPoint[] = [];
  const trkpts = doc.getElementsByTagName('trkpt');
  for (let i = 0; i < trkpts.length; i++) {
    const pt = trkpts[i];
    const lat = parseFloat(pt.getAttribute('lat') ?? '');
    const lon = parseFloat(pt.getAttribute('lon') ?? '');
    const timeText = firstTagText(pt, 'time');
    if (!timeText || Number.isNaN(lat) || Number.isNaN(lon)) continue;
    const time = new Date(timeText);
    if (Number.isNaN(time.getTime())) continue;
    points.push({ lat, lon, time });
  }

  if (points.length === 0) {
    throw new Error('GPX contains no timestamped track points');
  }

  return { riderId: makeId(), riderName, points };
}
