import { describe, expect, it } from 'vitest';

import { frozenTimeScheduler } from './deterministic.ts';
import { FakeScheduler } from './frameFakes.fixture.ts';

describe('frozenTimeScheduler', () => {
  it('delivers every frame at time 0, whatever the real clock says', () => {
    const inner = new FakeScheduler();
    const frozen = frozenTimeScheduler(inner);
    const times: number[] = [];

    frozen.request((timeMs) => times.push(timeMs));
    inner.flush(1234);
    frozen.request((timeMs) => times.push(timeMs));
    inner.flush(5678);

    expect(times).toEqual([0, 0]);
  });

  it('cancels through the wrapped scheduler', () => {
    const inner = new FakeScheduler();
    const frozen = frozenTimeScheduler(inner);

    frozen.cancel(frozen.request(() => undefined));

    expect(inner.pendingCount).toBe(0);
  });
});
