import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseGpx } from '../src/parser';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sample = readFileSync(join(__dirname, './fixtures/sample.gpx'), 'utf-8');

describe('parseGpx', () => {
  it('reads the rider name from <trk><name>', () => {
    expect(parseGpx(sample, 'fallback').riderName).toBe('Alice');
  });

  it('falls back to the given name when no <name> present', () => {
    const noName = sample.replace('<name>Alice</name>', '');
    expect(parseGpx(noName, 'frombob.gpx').riderName).toBe('frombob.gpx');
  });

  it('prefers <trk><name> over a <metadata><name> activity title', () => {
    const withMetadata =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">' +
      '<metadata><name>Some Ride Title</name></metadata>' +
      '<trk><name>Alice</name><trkseg>' +
      '<trkpt lat="48.1000" lon="-1.6000"><time>2026-06-28T08:00:00Z</time></trkpt>' +
      '</trkseg></trk></gpx>';
    expect(parseGpx(withMetadata, 'x').riderName).toBe('Alice');
  });

  it('parses all timestamped points in order', () => {
    const t = parseGpx(sample, 'x');
    expect(t.points).toHaveLength(3);
    expect(t.points[0]).toMatchObject({ lat: 48.1, lon: -1.6 });
    expect(t.points[0].time.toISOString()).toBe('2026-06-28T08:00:00.000Z');
    expect(t.points[2].time.getTime()).toBeGreaterThan(t.points[0].time.getTime());
  });

  it('assigns a non-empty riderId', () => {
    expect(parseGpx(sample, 'x').riderId.length).toBeGreaterThan(0);
  });

  it('skips points that have no <time>', () => {
    const withUntimed = sample.replace(
      '<trkpt lat="48.1020" lon="-1.6000"><time>2026-06-28T08:00:20Z</time></trkpt>',
      '<trkpt lat="48.1020" lon="-1.6000"></trkpt>',
    );
    expect(parseGpx(withUntimed, 'x').points).toHaveLength(2);
  });

  it('throws on invalid XML', () => {
    expect(() => parseGpx('<gpx><trk', 'x')).toThrow('Invalid GPX');
  });

  it('throws when no timestamped points remain', () => {
    const empty = '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>e</name></trk></gpx>';
    expect(() => parseGpx(empty, 'x')).toThrow();
  });
});
