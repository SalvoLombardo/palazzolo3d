import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  azimuthToDirection,
  azimuthToYaw,
  modelYaw,
  sceneToUtm,
  skyDirection,
  utmToScene,
  type SceneOrigin,
  type Vector3Tuple,
} from './coordinates.ts';

interface GeoVectors {
  origin: SceneOrigin;
  utmToScene: { name: string; utm: Vector3Tuple; scene: Vector3Tuple }[];
  azimuth: { azimuthDeg: number; yawRad: number; direction: Vector3Tuple }[];
}

// Gli stessi vettori di `pipeline/tests/test_geo.py`: le due implementazioni devono coincidere.
const vectors = JSON.parse(
  readFileSync(new URL('../../../tests/fixtures/geo-vectors.json', import.meta.url), 'utf8'),
) as GeoVectors;
const origin = vectors.origin;

function expectClose(actual: Vector3Tuple, expected: Vector3Tuple, digits = 9): void {
  actual.forEach((value, index) => {
    expect(value).toBeCloseTo(expected[index] ?? Number.NaN, digits);
  });
}

describe('utmToScene / sceneToUtm (shared vectors)', () => {
  it.each(vectors.utmToScene)('$name', ({ utm, scene }) => {
    const [easting, northing, elevation] = utm;
    expectClose(utmToScene(origin, { easting, northing, elevation }), scene);
    const back = sceneToUtm(origin, scene);
    expectClose([back.easting, back.northing, back.elevation], utm);
  });

  it('puts a point north of the origin at negative z', () => {
    const [, , z] = utmToScene(origin, { ...origin, northing: origin.northing + 1 });
    expect(z).toBeLessThan(0);
  });
});

describe('azimuthToYaw / azimuthToDirection (shared vectors)', () => {
  it.each(vectors.azimuth)('azimuth $azimuthDeg°', ({ azimuthDeg, yawRad, direction }) => {
    expect(azimuthToYaw(azimuthDeg)).toBeCloseTo(yawRad, 12);
    expectClose(azimuthToDirection(azimuthDeg), direction, 12);
  });

  it('keeps the yaw in (−π, π] and rotates north onto the azimuth', () => {
    for (let azimuth = -720; azimuth <= 720; azimuth += 7.5) {
      const yaw = azimuthToYaw(azimuth);
      expect(yaw).toBeGreaterThan(-Math.PI);
      expect(yaw).toBeLessThanOrEqual(Math.PI);
      // Il vettore "avanti" (0, 0, −1) ruotato di `yaw` attorno a Y: ciò che fa Three.js con
      // `object.rotation.y = yaw`.
      expectClose([-Math.sin(yaw), 0, -Math.cos(yaw)], azimuthToDirection(azimuth));
    }
  });
});

describe('modelYaw', () => {
  it('turns the front of a model (+Z, glTF) towards the azimuth', () => {
    expect(modelYaw(180)).toBeCloseTo(0); // sud = +Z: nessuna rotazione
    expect(modelYaw(0)).toBeCloseTo(Math.PI);
    expect(modelYaw(90)).toBeCloseTo(Math.PI / 2);
    for (let azimuth = 0; azimuth < 360; azimuth += 7.5) {
      const yaw = modelYaw(azimuth);
      // Il vettore (0, 0, 1) ruotato di `yaw` attorno a Y.
      expectClose([Math.sin(yaw), 0, Math.cos(yaw)], azimuthToDirection(azimuth));
    }
  });
});

describe('skyDirection', () => {
  it.each([
    { name: 'north on the horizon', azimuthDeg: 0, elevationDeg: 0, expected: [0, 0, -1] },
    { name: 'east on the horizon', azimuthDeg: 90, elevationDeg: 0, expected: [1, 0, 0] },
    {
      name: 'south, 45° up',
      azimuthDeg: 180,
      elevationDeg: 45,
      expected: [0, Math.SQRT1_2, Math.SQRT1_2],
    },
    { name: 'zenith', azimuthDeg: 123, elevationDeg: 90, expected: [0, 1, 0] },
  ] as const)('$name', ({ azimuthDeg, elevationDeg, expected }) => {
    expectClose(skyDirection(azimuthDeg, elevationDeg), expected, 12);
  });

  it('is a unit vector that keeps the horizontal direction of the azimuth', () => {
    const [x, y, z] = skyDirection(87, 37);
    const [hx, , hz] = azimuthToDirection(87);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    expect(Math.atan2(x, -z)).toBeCloseTo(Math.atan2(hx, -hz), 12);
    expect(Math.asin(y) * (180 / Math.PI)).toBeCloseTo(37, 12);
  });
});
