import { PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { RendererSubsystem } from './RendererSubsystem.ts';
import { FakeRenderer } from './renderingFakes.fixture.ts';

const canvas = {} as HTMLCanvasElement;
const viewport = { width: 390, height: 844, pixelRatio: 1.5, aspect: 390 / 844 };

describe('RendererSubsystem', () => {
  it('creates the renderer on init with canvas and tier', () => {
    const renderer = new FakeRenderer();
    const createRenderer = vi.fn(() => renderer);
    const subsystem = new RendererSubsystem({ canvas, tier: 'low', createRenderer });

    expect(createRenderer).not.toHaveBeenCalled();
    subsystem.init();
    expect(createRenderer).toHaveBeenCalledWith(canvas, 'low');
  });

  it('applies pixel ratio and size without touching the canvas style', () => {
    const renderer = new FakeRenderer();
    const subsystem = new RendererSubsystem({
      canvas,
      tier: 'medium',
      createRenderer: () => renderer,
    });
    subsystem.init();

    subsystem.applyViewport(viewport);
    expect(renderer.calls).toEqual(['pixelRatio:1.5', 'size:390x844:false']);
  });

  it('renders scene and camera, and does nothing before init or after dispose', () => {
    const renderer = new FakeRenderer();
    const subsystem = new RendererSubsystem({
      canvas,
      tier: 'high',
      createRenderer: () => renderer,
    });
    const scene = new Scene();
    const camera = new PerspectiveCamera();

    subsystem.render(scene, camera);
    subsystem.applyViewport(viewport);
    subsystem.init();
    subsystem.render(scene, camera);
    subsystem.dispose();
    subsystem.render(scene, camera);

    expect(renderer.renders).toBe(1);
    expect(renderer.calls).toEqual([]);
  });

  it('disposes the renderer once, even if dispose is called again', () => {
    const renderer = new FakeRenderer();
    const subsystem = new RendererSubsystem({
      canvas,
      tier: 'high',
      createRenderer: () => renderer,
    });
    subsystem.dispose();
    subsystem.init();
    subsystem.dispose();
    subsystem.dispose();

    expect(renderer.disposed).toBe(1);
  });
});
