import { describe, expect, it } from 'vitest';

import { debugRows, FrameStats, type DebugSnapshot } from './frameStats.ts';

describe('FrameStats', () => {
  it('counts the frames of the last second', () => {
    const stats = new FrameStats();
    for (let frame = 0; frame < 60; frame += 1) stats.record(frame * (1000 / 60));
    expect(stats.fps(999)).toBe(60);
  });

  it('drops to 0 when nothing is rendered (on-demand rendering at rest)', () => {
    const stats = new FrameStats();
    stats.record(0);
    stats.record(16);
    expect(stats.fps(500)).toBe(2);
    expect(stats.fps(1016)).toBe(0);
  });

  it('reports the last interval between two frames', () => {
    const stats = new FrameStats();
    expect(stats.lastFrameMs).toBeUndefined();
    stats.record(100);
    expect(stats.lastFrameMs).toBeUndefined();
    stats.record(133);
    expect(stats.lastFrameMs).toBe(33);
  });

  it('scales to a custom window', () => {
    const stats = new FrameStats(500);
    stats.record(0);
    stats.record(250);
    expect(stats.fps(400)).toBe(4);
  });
});

describe('debugRows', () => {
  const snapshot: DebugSnapshot = {
    fps: 59.6,
    frameMs: 16.66,
    renderStats: { geometries: 7, textures: 2, drawCalls: 6, triangles: 12345 },
    cachedModels: 1,
    cameraView: { position: [36, 25, 46], target: [0, 0, 0] },
  };
  const valueOf = (rows: ReturnType<typeof debugRows>, key: string) =>
    rows.find((row) => row.key === key)?.value;

  it('formats every counter for reading at a glance', () => {
    const rows = debugRows(snapshot);
    expect(rows.map((row) => row.key)).toEqual([
      'fps',
      'frame-ms',
      'draw-calls',
      'triangles',
      'geometries',
      'textures',
      'models',
      'camera',
      'target',
    ]);
    expect(valueOf(rows, 'fps')).toBe('60');
    expect(valueOf(rows, 'frame-ms')).toBe('16.7');
    expect(valueOf(rows, 'triangles')).toBe('12,345');
    expect(valueOf(rows, 'camera')).toBe('36.0, 25.0, 46.0');
  });

  it('shows a dash for values that are not available yet', () => {
    const rows = debugRows({
      ...snapshot,
      frameMs: undefined,
      renderStats: undefined,
      cameraView: undefined,
    });
    for (const key of ['frame-ms', 'draw-calls', 'textures', 'camera', 'target']) {
      expect(valueOf(rows, key)).toBe('–');
    }
  });
});
