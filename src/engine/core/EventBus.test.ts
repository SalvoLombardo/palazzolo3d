import { describe, expect, it, vi } from 'vitest';

import { EventBus } from './EventBus.ts';

interface TestEvents {
  'poi:selected': { poiId: string };
  ready: undefined;
}

describe('EventBus', () => {
  it('delivers typed payloads to listeners in subscription order', () => {
    const bus = new EventBus<TestEvents>();
    const calls: string[] = [];
    bus.on('poi:selected', ({ poiId }) => calls.push(`a:${poiId}`));
    bus.on('poi:selected', ({ poiId }) => calls.push(`b:${poiId}`));

    bus.emit('poi:selected', { poiId: 'san-paolo' });

    expect(calls).toEqual(['a:san-paolo', 'b:san-paolo']);
  });

  it('emits events without payload', () => {
    const bus = new EventBus<TestEvents>();
    const listener = vi.fn();
    bus.on('ready', listener);
    bus.emit('ready');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('ignores emits without listeners', () => {
    expect(() => {
      new EventBus<TestEvents>().emit('ready');
    }).not.toThrow();
  });

  it('removes listeners through the returned unsubscribe function and off()', () => {
    const bus = new EventBus<TestEvents>();
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribe = bus.on('ready', first);
    bus.on('ready', second);

    unsubscribe();
    bus.off('ready', second);
    bus.off('poi:selected', second);
    bus.emit('ready');

    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    // Nessuna iscrizione residua: è il controllo usato per scoprire i leak.
    expect(bus.listenerCount()).toBe(0);
  });

  it('calls once() listeners a single time', () => {
    const bus = new EventBus<TestEvents>();
    const listener = vi.fn();
    bus.once('ready', listener);
    bus.emit('ready');
    bus.emit('ready');
    expect(listener).toHaveBeenCalledOnce();
    expect(bus.listenerCount('ready')).toBe(0);
  });

  it('follows DOM semantics when listeners change during an emit', () => {
    const bus = new EventBus<TestEvents>();
    const late = vi.fn();
    const removed = vi.fn();
    bus.on('ready', () => {
      bus.on('ready', late);
      bus.off('ready', removed);
    });
    bus.on('ready', removed);

    bus.emit('ready');
    expect(late).not.toHaveBeenCalled();
    expect(removed).not.toHaveBeenCalled();

    bus.emit('ready');
    expect(late).toHaveBeenCalledOnce();
  });

  it('keeps notifying after a listener throws, then rethrows', () => {
    const bus = new EventBus<TestEvents>();
    const after = vi.fn();
    bus.on('ready', () => {
      throw new Error('boom');
    });
    bus.on('ready', after);

    expect(() => {
      bus.emit('ready');
    }).toThrow('boom');
    expect(after).toHaveBeenCalledOnce();
  });

  it('aggregates multiple listener errors', () => {
    const bus = new EventBus<TestEvents>();
    for (const message of ['one', 'two']) {
      bus.on('ready', () => {
        throw new Error(message);
      });
    }
    expect(() => {
      bus.emit('ready');
    }).toThrow(AggregateError);
  });

  it('counts listeners per event and in total, and clears them all', () => {
    const bus = new EventBus<TestEvents>();
    bus.on('ready', vi.fn());
    bus.on('poi:selected', vi.fn());
    bus.on('poi:selected', vi.fn());

    expect(bus.listenerCount('poi:selected')).toBe(2);
    expect(bus.listenerCount()).toBe(3);

    bus.clear();
    expect(bus.listenerCount()).toBe(0);
  });
});
