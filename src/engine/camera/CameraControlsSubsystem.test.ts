import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';

import type { CameraSetup, CameraView, Vec3Tuple } from './cameraView.ts';
import { CameraControlsSubsystem, GROUND_CLEARANCE_M } from './CameraControlsSubsystem.ts';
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

function create(
  options: {
    smoothMotion?: boolean;
    setup?: CameraSetup;
    groundHeight?: (x: number, z: number) => number | undefined;
  } = {},
) {
  const camera = new PerspectiveCamera();
  const element = new FakeControlElement();
  const invalidate = vi.fn();
  const subsystem = new CameraControlsSubsystem({
    camera,
    element: asHtmlElement(element),
    setup: options.setup ?? setup,
    smoothMotion: () => options.smoothMotion ?? false,
    ...(options.groundHeight === undefined ? {} : { groundHeight: options.groundHeight }),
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

  describe('discrete actions (keyboard, buttons)', () => {
    /** Azimut in gradi della camera attorno al bersaglio, misurato nel piano del suolo. */
    function azimuthDeg(view: CameraView | undefined): number {
      if (view === undefined) throw new Error('no view');
      const offset = vec(view.position).sub(vec(view.target));
      return (Math.atan2(offset.x, offset.z) * 180) / Math.PI;
    }

    it('orbits left and right by a fixed step at the same distance', () => {
      const { subsystem } = create();
      const before = subsystem.view;

      subsystem.perform({ type: 'orbit', direction: 'left' });
      const left = subsystem.view;
      subsystem.perform({ type: 'orbit', direction: 'right' });
      subsystem.perform({ type: 'orbit', direction: 'right' });
      const right = subsystem.view;

      expect(azimuthDeg(left) - azimuthDeg(before)).toBeCloseTo(-8);
      expect(azimuthDeg(right) - azimuthDeg(before)).toBeCloseTo(8);
      expect(distance(right)).toBeCloseTo(distance(before));
    });

    it('orbits up (towards a view from above) and down, within the polar limit', () => {
      const { subsystem } = create();
      const before = polarDeg(subsystem.view);

      subsystem.perform({ type: 'orbit', direction: 'up' });
      expect(polarDeg(subsystem.view)).toBeCloseTo(before - 8);

      for (let step = 0; step < 30; step += 1)
        subsystem.perform({ type: 'orbit', direction: 'down' });
      expect(polarDeg(subsystem.view)).toBeCloseTo(80);
    });

    it('zooms by 20% per step, within the distance limits', () => {
      const { subsystem } = create();
      const before = distance(subsystem.view);

      subsystem.perform({ type: 'zoom', direction: 'in' });
      expect(distance(subsystem.view)).toBeCloseTo(before / 1.2);

      for (let step = 0; step < 30; step += 1)
        subsystem.perform({ type: 'zoom', direction: 'out' });
      expect(distance(subsystem.view)).toBeCloseTo(100);
    });

    it('pans forward along the ground in the viewing direction', () => {
      // Camera a sud del bersaglio (z = +40) che guarda verso nord: avanti = verso −Z.
      const { subsystem } = create();

      subsystem.perform({ type: 'pan', direction: 'forward' });
      const forward = subsystem.view?.target ?? [0, 0, 0];
      expect(forward[2]).toBeLessThan(0);
      expect(forward[1]).toBeCloseTo(0);
      expect(forward[0]).toBeCloseTo(0);

      subsystem.perform({ type: 'pan', direction: 'right' });
      expect(subsystem.view?.target[0]).toBeGreaterThan(0);
    });

    it('stops a running transition and requests a frame', () => {
      const { invalidate, subsystem } = create({ smoothMotion: true });
      subsystem.goTo({ position: [30, 20, 0], target: [5, 0, -5] });
      invalidate.mockClear();

      subsystem.perform({ type: 'zoom', direction: 'in' });
      for (let frame = 0; frame < 200 && subsystem.update(0.016); frame += 1);

      expect(subsystem.view?.target[2]).toBeGreaterThan(-1);
      expect(invalidate).toHaveBeenCalled();
    });

    it('fails explicitly before init', () => {
      const subsystem = new CameraControlsSubsystem({
        camera: new PerspectiveCamera(),
        element: asHtmlElement(new FakeControlElement()),
        setup,
        smoothMotion: () => false,
        invalidate: () => undefined,
      });
      expect(() => {
        subsystem.perform({ type: 'zoom', direction: 'in' });
      }).toThrow('not initialized');
    });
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

describe('CameraControlsSubsystem on a terrain (M2.4.2)', () => {
  /** Un pendio: il suolo sale di 1 m ogni metro verso sud (+Z). */
  const slope = (_x: number, z: number): number => z;

  it('lifts the camera above the ground and keeps looking at the target', () => {
    // Bookmark a 10 m dal bersaglio, verso sud: senza correzione la camera starebbe a y = 6
    // con il suolo a z = 8, cioè dentro il pendio.
    const { camera, subsystem } = create({ groundHeight: slope });
    subsystem.goTo({ position: [0, 6, 8], target: [0, 0, 0] });

    expect(camera.position.y).toBeCloseTo(8 + GROUND_CLEARANCE_M);
    expect(subsystem.view?.target).toEqual([0, 0, 0]);
    const forward = camera.getWorldDirection(new Vector3());
    const toTarget = new Vector3(0, 0, 0).sub(camera.position).normalize();
    expect(forward.dot(toTarget)).toBeCloseTo(1);
  });

  it('applies the clearance after every update, e.g. after zooming in', () => {
    const { camera, subsystem } = create({ groundHeight: slope });
    subsystem.goTo({ position: [0, 30, 40], target: [0, 0, 0] });
    for (let step = 0; step < 20; step += 1) {
      subsystem.perform({ type: 'zoom', direction: 'in' });
      subsystem.perform({ type: 'orbit', direction: 'down' });
      subsystem.update(0);
      expect(camera.position.y).toBeGreaterThanOrEqual(
        slope(camera.position.x, camera.position.z) + GROUND_CLEARANCE_M - 1e-9,
      );
    }
  });

  it('leaves the camera alone where it is already high enough or there is no terrain', () => {
    const high = create({ groundHeight: () => -100 });
    high.subsystem.goTo({ position: [0, 6, 8], target: [0, 0, 0] });
    expect(high.camera.position.toArray()).toEqual([0, 6, 8]);

    const nowhere = create({ groundHeight: () => undefined });
    nowhere.subsystem.goTo({ position: [0, 6, 8], target: [0, 0, 0] });
    expect(nowhere.camera.position.toArray()).toEqual([0, 6, 8]);
  });
});
