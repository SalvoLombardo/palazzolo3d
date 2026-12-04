import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { BASIS_WORKER_FILE, captureBasisWorkerSource } from './basis-worker.ts';

describe('Basis worker served as a file (ADR-0008)', () => {
  it('matches what the installed KTX2Loader builds; otherwise run scripts/build-basis-worker.ts', async () => {
    const expected = await captureBasisWorkerSource();
    expect(readFileSync(BASIS_WORKER_FILE, 'utf8') === expected, 'generated worker is stale').toBe(
      true,
    );
  });

  it('contains the transcoder and the worker message handler, without blob: or remote URLs', async () => {
    const source = await captureBasisWorkerSource();
    expect(source).toContain('/* basis_transcoder.js */');
    expect(source).toContain('/* worker */');
    expect(source).toContain("addEventListener( 'message'");
    expect(source).not.toContain('transcoder.invalid');
    expect(source).not.toMatch(/https?:\/\/(?!github\.com)/);
  });
});
