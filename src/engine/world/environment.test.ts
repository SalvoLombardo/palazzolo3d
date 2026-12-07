import {
  Color,
  DataTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Fog,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
} from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AssetManager } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext } from '../core/Engine.ts';
import { GroundHeight } from './groundHeight.ts';
import { PoiMarkers } from '../poi/PoiMarkers.ts';
import { buildLights, environment, skyTexture, type EnvironmentSettings } from './environment.ts';

const SETTINGS: EnvironmentSettings = {
  sun: { azimuthDeg: 90, elevationDeg: 30, color: '#ffeedd', intensity: 2 },
  skyLight: { skyColor: '#ddeeff', groundColor: '#887755', intensity: 1.5 },
  sky: { zenithColor: '#0000ff', horizonColor: '#ffffff' },
  fog: { near: 100, far: 900 },
};

function context(invalidate = vi.fn()): EngineContext {
  const assets = new AssetManager<ModelAsset>(() => {
    throw new Error('the environment loads no models');
  });
  return {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    assets,
    ground: new GroundHeight(),
    pois: new PoiMarkers(),
    invalidate,
  };
}

describe('buildLights', () => {
  it('places the sun at the given azimuth and elevation, with its colour and intensity', () => {
    const lights = buildLights(SETTINGS);
    const sun = lights.getObjectByName('sun') as DirectionalLight;

    // Azimut 90° = est (+X), elevazione 30°: y / distanza orizzontale = tan 30°.
    expect(sun).toBeInstanceOf(DirectionalLight);
    expect(sun.position.x).toBeGreaterThan(0);
    expect(sun.position.z).toBeCloseTo(0, 9);
    expect(sun.position.y / sun.position.x).toBeCloseTo(Math.tan(Math.PI / 6), 9);
    expect(sun.color.equals(new Color('#ffeedd'))).toBe(true);
    expect(sun.intensity).toBe(2);
  });

  it('fills the shadows with a hemisphere light', () => {
    const sky = buildLights(SETTINGS).children.find((child) => child instanceof HemisphereLight);
    expect(sky?.color.equals(new Color('#ddeeff'))).toBe(true);
    expect(sky?.groundColor.equals(new Color('#887755'))).toBe(true);
    expect(sky?.intensity).toBe(1.5);
  });
});

describe('skyTexture', () => {
  /** Il colore sRGB della riga `row` (0 = in basso). */
  const rowColor = (texture: DataTexture, row: number): number[] => {
    const data = texture.image.data as Uint8Array;
    const offset = row * texture.image.width * 4;
    return [data[offset] ?? -1, data[offset + 1] ?? -1, data[offset + 2] ?? -1];
  };

  it('is an equirectangular sRGB gradient without mipmaps', () => {
    const texture = skyTexture(SETTINGS.sky);
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(texture.generateMipmaps).toBe(false);
  });

  it('is the horizon colour below the horizon and turns to the zenith colour going up', () => {
    const texture = skyTexture(SETTINGS.sky);
    const rows = texture.image.height;

    // Sotto l'orizzonte: la foschia (qui bianca), anche guardando dritto in basso.
    expect(rowColor(texture, 0)).toEqual([255, 255, 255]);
    expect(rowColor(texture, rows / 2 - 1)).toEqual([255, 255, 255]);
    // Allo zenit quasi il blu pieno; in mezzo il blu cresce salendo.
    const top = rowColor(texture, rows - 1);
    expect(top[0]).toBeLessThan(10);
    expect(top[2]).toBe(255);
    const reds = Array.from(
      { length: rows / 2 },
      (_, i) => rowColor(texture, rows / 2 + i)[0] ?? 0,
    );
    expect(reds).toEqual([...reds].sort((a, b) => b - a));
    expect(new Set(reds).size).toBeGreaterThan(rows / 4);
  });
});

describe('environment subsystem', () => {
  it('adds the lights, the sky and the fog, and requests a frame', () => {
    const invalidate = vi.fn();
    const ctx = context(invalidate);

    void environment(SETTINGS)(ctx).init?.();

    expect(ctx.scene.getObjectByName('environment-lights')).toBeDefined();
    expect(ctx.scene.background).toBeInstanceOf(DataTexture);
    // La nebbia ha il colore dell'orizzonte: il terreno lontano sfuma nello sfondo.
    const fog = ctx.scene.fog as Fog;
    expect(fog).toBeInstanceOf(Fog);
    expect(fog.color.equals(new Color('#ffffff'))).toBe(true);
    expect([fog.near, fog.far]).toEqual([100, 900]);
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('adds no fog when the settings have none', () => {
    const ctx = context();
    void environment({ ...SETTINGS, fog: undefined })(ctx).init?.();
    expect(ctx.scene.fog).toBeNull();
  });

  it('removes everything and frees the sky texture on dispose, also twice or before init', () => {
    const ctx = context();
    const subsystem = environment(SETTINGS)(ctx);
    subsystem.dispose();

    void subsystem.init?.();
    const sky = ctx.scene.background as DataTexture;
    const disposed = vi.fn();
    sky.addEventListener('dispose', disposed);
    subsystem.dispose();
    subsystem.dispose();

    expect(disposed).toHaveBeenCalledOnce();
    expect(ctx.scene.children).toHaveLength(0);
    expect(ctx.scene.background).toBeNull();
    expect(ctx.scene.fog).toBeNull();
  });
});
