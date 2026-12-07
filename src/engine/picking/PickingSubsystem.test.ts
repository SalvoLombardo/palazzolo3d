import { describe, expect, it, vi } from 'vitest';

import { FakeControlElement } from '../camera/domFakes.fixture.ts';
import { PickingSubsystem, TAP_SLOP_PX, toNdc, type PointerElement } from './PickingSubsystem.ts';

function setup() {
  const element = new FakeControlElement();
  const pick = vi.fn<(x: number, y: number) => void>();
  const picking = new PickingSubsystem({ element: element as unknown as PointerElement, pick });
  picking.init();
  return { element, pick, picking };
}

describe('toNdc', () => {
  it('maps the canvas to −1…1 with Y pointing up', () => {
    const rect = { left: 100, top: 50, width: 800, height: 600 };
    expect(toNdc(100, 50, rect)).toEqual([-1, 1]);
    expect(toNdc(500, 350, rect)).toEqual([0, -0]);
    expect(toNdc(900, 650, rect)).toEqual([1, -1]);
  });
});

describe('PickingSubsystem', () => {
  it('turns a tap into a pick at its point', () => {
    const { element, pick } = setup();
    element.tap(600, 150);
    expect(pick).toHaveBeenCalledExactlyOnceWith(0.5, 0.5);
  });

  it('accepts a little drift, as fingers do, but not a drag', () => {
    const { element, pick } = setup();
    element.tap(400, 300, { pointerType: 'touch', drift: TAP_SLOP_PX });
    expect(pick).toHaveBeenCalledTimes(1);
    element.tap(400, 300, { pointerType: 'touch', drift: TAP_SLOP_PX + 1 });
    element.drag(40, 0);
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('ignores the secondary mouse buttons (used to pan)', () => {
    const { element, pick } = setup();
    element.tap(400, 300, { button: 2 });
    expect(pick).not.toHaveBeenCalled();
  });

  it('ignores a pinch: a second finger cancels the tap', () => {
    const { element, pick } = setup();
    const finger = (id: number, type: string) =>
      Object.assign(new Event(type), {
        pointerId: id,
        pointerType: 'touch',
        button: 0,
        clientX: 400,
        clientY: 300,
      });
    element.dispatchEvent(finger(1, 'pointerdown'));
    element.dispatchEvent(finger(2, 'pointerdown'));
    element.dispatchEvent(finger(2, 'pointerup'));
    element.dispatchEvent(finger(1, 'pointerup'));
    expect(pick).not.toHaveBeenCalled();
  });

  it('ignores a gesture the browser cancelled', () => {
    const { element, pick } = setup();
    const event = (type: string) =>
      Object.assign(new Event(type), {
        pointerId: 3,
        pointerType: 'touch',
        button: 0,
        clientX: 10,
        clientY: 10,
      });
    element.dispatchEvent(event('pointerdown'));
    element.dispatchEvent(event('pointercancel'));
    element.dispatchEvent(event('pointerup'));
    expect(pick).not.toHaveBeenCalled();
  });

  it('removes its listeners on dispose, once', () => {
    const { element, pick, picking } = setup();
    expect(element.listenerCount).toBe(3);
    picking.dispose();
    picking.dispose();
    expect(element.listenerCount).toBe(0);
    element.tap(400, 300);
    expect(pick).not.toHaveBeenCalled();
  });
});
