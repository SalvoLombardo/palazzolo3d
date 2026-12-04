import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { CameraSetup, CameraView, Vec3Tuple } from './cameraView.ts';
import { CameraControlsSubsystem } from './CameraControlsSubsystem.ts';
import { asHtmlElement, FakeControlElement } from './domFakes.fixture.ts';

const setup: CameraSetup = {
  view: { position: [0, 30, 40], target: [0, 0, 0] },
  constraints: {
    minDistance: 10,
    maxDistance: 100,
    maxPolarAngleDeg: 80,
    bounds: { center: [0, 0, 0], radius: 30 },
  },
};

function create(options: { smoothMotion?: boolean; setup?: CameraSetup } = {}) {
  const camera = new PerspectiveCamera();
  const element = new FakeControlElement();
  const invalidate = vi.fn();
  const subsystem = new CameraControlsSubsystem({
    camera,
    element: asHtmlElement(element),
    setup: options.setup ?? setup,
    smoothMotion: () => options.smoothMotion ?? false,
    invalidate,
  });
  subsystem.init();
  return { camera, element, invalidate, subsystem };
}

const vec = (tuple: Vec3Tuple): Vector3 => new Vector3(...tuple);

function distance(view: CameraView | undefined): number {
  if (view === undefined) throw new Error('no view');
  return vec(view.position).distanceTo(vec(view.target));
}

/** Angolo polare in gradi: 0 = camera sulla verticale del bersaglio. */
function polarDeg(view: CameraView | undefined): number {
  if (view === undefined) throw new Error('no view');
  const offset = vec(view.position).sub(vec(view.target));
  return (Math.acos(offset.y / offset.length()) * 180) / Math.PI;
}

describe('CameraControlsSubsystem', () => {
  it('rejects incoherent constraints before touching the DOM', () => {
    expect(
      () =>
        new CameraControlsSubsystem({
          camera: new PerspectiveCamera(),
          element: asHtmlElement(new FakeControlElement()),
          setup: { ...setup, constraints: { ...setup.constraints, maxPolarAngleDeg: 95 } },
          smoothMotion: () => false,
          invalidate: () => undefined,
        }),
    ).toThrow('maxPolarAngleDeg');
  });

  it('starts from the initial view, looking at the target, and requests a frame', () => {
    const { camera, invalidate, subsystem } = create();

    expect(subsystem.view).toEqual(setup.view);
    const forward = camera.getWorldDirection(new Vector3());
    const toTarget = vec(setup.view.target).sub(camera.position).normalize();
    expect(forward.dot(toTarget)).toBeCloseTo(1);
    expect(invalidate).toHaveBeenCalled();
  });

  it('keeps any requested view within the constraints', () => {
    const { subsystem } = create();

    subsystem.goTo({ position: [0, 500, 500], target: [0, 0, 0] });
    expect(distance(subsystem.view)).toBeCloseTo(100);

    subsystem.goTo({ position: [0, 0.5, 2], target: [0, 0, 0] });
    expect(distance(subsystem.view)).toBeCloseTo(10);

    // Camera rasoterra: l'inclinazione viene riportata al massimo consentito (80°).
    subsystem.goTo({ position: [0, 0, 50], target: [0, 0, 0] });
    expect(polarDeg(subsystem.view)).toBeCloseTo(80);
    expect(subsystem.view?.position[1]).toBeGreaterThan(0);

    // Bersaglio fuori dal luogo: riportato sul bordo della sfera di raggio 30.
    subsystem.goTo({ position: [200, 30, 40], target: [200, 0, 0] });
    expect(vec(subsystem.view?.target ?? [0, 0, 0]).length()).toBeCloseTo(30);
  });

  it('rotates on a mouse drag and asks for a new frame', () => {
    const { element, invalidate, subsystem } = create();
    const before = subsystem.view;
    invalidate.mockClear();

    element.drag(120, 0);

    expect(subsystem.view?.position).not.toEqual(before?.position);
    expect(distance(subsystem.view)).toBeCloseTo(distance(before));
    expect(invalidate).toHaveBeenCalled();
  });

  it('never lets a drag take the camera below the polar limit', () => {
    const { element, subsystem } = create();
    element.drag(0, -5000);
    expect(polarDeg(subsystem.view)).toBeLessThanOrEqual(80 + 1e-6);
  });

  it('animates a jump over time when smooth motion is allowed', () => {
    const { subsystem } = create({ smoothMotion: true });
    const destination: CameraView = { position: [30, 20, 0], target: [5, 0, -5] };

    subsystem.goTo(destination);
    expect(subsystem.update(0.1)).toBe(true);
    const partway = subsystem.view;
    expect(partway?.position).not.toEqual(destination.position);
    expect(partway?.position).not.toEqual(setup.view.position);

    let frames = 0;
    while (subsystem.update(0.1) && frames < 100) frames += 1;
    expect(subsystem.view?.position[0]).toBeCloseTo(30);
    expect(subsystem.view?.target[2]).toBeCloseTo(-5);
  });

  it('jumps instantly with reduced motion or when animation is not requested', () => {
    const destination: CameraView = { position: [30, 20, 0], target: [5, 0, -5] };

    const reduced = create({ smoothMotion: false }).subsystem;
    reduced.goTo(destination);
    expect(reduced.view?.position[0]).toBeCloseTo(30);
    expect(reduced.update(0.016)).toBe(false);

    const smooth = create({ smoothMotion: true }).subsystem;
    smooth.goTo(destination, { animate: false });
    expect(smooth.view?.position[0]).toBeCloseTo(30);
  });

  it('stops a running transition when the user takes control', () => {
    const { element, subsystem } = create({ smoothMotion: true });
    subsystem.goTo({ position: [30, 20, 0], target: [5, 0, -5] });
    subsystem.update(0.1);

    element.drag(10, 0);
    // Senza transizione l'unico movimento residuo è l'inerzia del trascinamento: la camera
    // non arriva più a destinazione (x = 30) e il bersaglio resta dov'era (z ≈ 0, non −5).
    for (let frame = 0; frame < 200 && subsystem.update(0.016); frame += 1);
    expect(subsystem.view?.position[0]).not.toBeCloseTo(30, 0);
    expect(subsystem.view?.target[2]).toBeGreaterThan(-1);
  });

  it('keeps moving with inertia after a drag, then comes to rest', () => {
    const { element, subsystem } = create({ smoothMotion: true });
    element.drag(80, 0);

    expect(subsystem.update(0.016)).toBe(true);
    let frames = 0;
    while (subsystem.update(0.016) && frames < 1000) frames += 1;
    expect(frames).toBeLessThan(1000);
  });

  it('removes every listener and restores touch scrolling on dispose', () => {
    const { element, subsystem } = create();
    expect(element.listenerCount).toBeGreaterThan(0);
    expect(element.style.touchAction).toBe('none');

    subsystem.dispose();
    subsystem.dispose();

    expect(element.listenerCount).toBe(0);
    expect(element.ownerDocument.listenerCount).toBe(0);
    expect(element.style.touchAction).toBe('');
    expect(subsystem.view).toBeUndefined();
    expect(subsystem.update(0.016)).toBe(false);
    expect(() => {
      subsystem.goTo(setup.view);
    }).toThrow('not initialized');
  });
});
