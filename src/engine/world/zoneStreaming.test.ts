import { describe, expect, it } from 'vitest';

import { distanceToBox, ZoneStreamer, type ZoneBounds } from './zoneStreaming.ts';

/** Due zone di 100 × 100 m sul piano y = 0, una a ovest e una a est, a 400 m l'una dall'altra. */
const WEST: ZoneBounds = { min: [-300, 0, -50], max: [-200, 0, 50] };
const EAST: ZoneBounds = { min: [200, 0, -50], max: [300, 0, 50] };
const ZONES = [
  { id: 'west', bounds: WEST },
  { id: 'east', bounds: EAST },
];
const RADII = { loadRadius: 150, unloadRadius: 250 };

const at = (x: number, y = 0, z = 0) => ({ x, y, z });

describe('distanceToBox', () => {
  it('is zero inside the box and on its faces', () => {
    expect(distanceToBox(at(-250), WEST)).toBe(0);
    expect(distanceToBox(at(-200, 0, 50), WEST)).toBe(0);
  });

  it('measures along one axis or diagonally from an edge', () => {
    expect(distanceToBox(at(-100), WEST)).toBe(100);
    expect(distanceToBox(at(-250, 120), WEST)).toBe(120);
    // Dallo spigolo (−200, 0, 50): 30 m a est e 40 m a sud → 50 m.
    expect(distanceToBox(at(-170, 0, 90), WEST)).toBe(50);
  });
});

describe('ZoneStreamer', () => {
  it('rejects radii without a hysteresis band in the right direction', () => {
    expect(() => new ZoneStreamer(ZONES, { loadRadius: 200, unloadRadius: 100 })).toThrow(
      /Invalid streaming radii/,
    );
    expect(() => new ZoneStreamer(ZONES, { loadRadius: 0, unloadRadius: 100 })).toThrow();
    expect(() => new ZoneStreamer(ZONES, { loadRadius: Number.NaN, unloadRadius: 1 })).toThrow();
  });

  it('follows a simulated camera path with the expected sequence of events', () => {
    const streamer = new ZoneStreamer(ZONES, RADII);
    // La camera parte al centro, va verso ovest, poi attraversa tutto fino a est e torna.
    const path = [0, -60, -120, -400, -120, 0, 60, 120, 400, 0, -60];
    const events = path.flatMap((x) =>
      streamer
        .update(at(x))
        .map(({ zoneId, wanted }) => `${String(x)}: ${wanted ? '+' : '-'}${zoneId}`),
    );

    expect(events).toEqual([
      // A −60 la zona ovest è a 140 m (< 150): entra.
      '-60: +west',
      // A 60 la zona ovest è a 260 m: oltre i 250, esce. Quella est è a 140 m: entra.
      '60: -west',
      '60: +east',
      // Di nuovo al centro: la zona est è a 200 m, nella fascia d'isteresi, e resta. A −60
      // è a 260 m ed esce; la ovest rientra.
      '-60: +west',
      '-60: -east',
    ]);
    expect([...streamer.wanted]).toEqual(['west']);
  });

  it('does not flicker when the camera oscillates around the load radius', () => {
    const streamer = new ZoneStreamer(ZONES, RADII);
    // Avanti e indietro di 10 m intorno al confine di caricamento della zona ovest (x = −50).
    const changes = [-45, -55, -45, -55, -45, -55].map((x) => streamer.update(at(x)).length);

    // Un solo evento: l'ingresso al primo passaggio sotto i 150 m. Per uscire servirebbero 250.
    expect(changes).toEqual([0, 1, 0, 0, 0, 0]);
  });

  it('counts the height of the camera: from high above, nothing is near', () => {
    const streamer = new ZoneStreamer(ZONES, RADII);
    expect(streamer.update(at(-250, 200))).toEqual([]);
    expect(streamer.update(at(-250, 100))).toEqual([{ zoneId: 'west', wanted: true }]);
  });

  it('returns the same empty list on quiet frames, without allocating', () => {
    const streamer = new ZoneStreamer(ZONES, RADII);
    expect(streamer.update(at(0))).toBe(streamer.update(at(1)));
  });
});
