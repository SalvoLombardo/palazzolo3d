import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AssetManager } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext } from '../core/Engine.ts';
import { GroundHeight } from './groundHeight.ts';
import { PoiMarkers } from '../poi/PoiMarkers.ts';
import { buildLights, environment, SKY_COLOR } from './environment.ts';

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
  it('has a hemisphere light and a sun shining from the south-west, high above', () => {
    const lights = buildLights();
    const sun = lights.children.find((child) => child instanceof DirectionalLight);

    expect(lights.children.some((child) => child instanceof HemisphereLight)).toBe(true);
    // Il sole sta a sud (+Z) e a ovest (−X) del suo bersaglio, sopra l'orizzonte.
    expect(sun?.position.x).toBeLessThan(0);
    expect(sun?.position.z).toBeGreaterThan(0);
    expect(sun?.position.y).toBeGreaterThan(0);
  });
});

describe('environment subsystem', () => {
  it('adds the lights and the sky, and requests a frame', () => {
    const invalidate = vi.fn();
    const ctx = context(invalidate);

    void environment()(ctx).init?.();

    expect(ctx.scene.getObjectByName('environment-lights')).toBeDefined();
    expect(ctx.scene.background).toEqual(new Color(SKY_COLOR));
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('removes everything on dispose, also when called twice or before init', () => {
    const ctx = context();
    const subsystem = environment()(ctx);
    subsystem.dispose();

    void subsystem.init?.();
    subsystem.dispose();
    subsystem.dispose();

    expect(ctx.scene.children).toHaveLength(0);
    expect(ctx.scene.background).toBeNull();
  });
});
