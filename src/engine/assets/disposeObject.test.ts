import {
  BoxGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Texture,
} from 'three';
import { describe, expect, it } from 'vitest';

import { disposeObjectTree } from './disposeObject.ts';

/** Conta le chiamate a `dispose()` ascoltando l'evento che Three.js emette (lo stesso che usa il renderer). */
function countDisposals(
  resources: { addEventListener(type: 'dispose', listener: () => void): void }[],
) {
  const counts = resources.map(() => 0);
  resources.forEach((resource, index) => {
    resource.addEventListener('dispose', () => {
      counts[index] = (counts[index] ?? 0) + 1;
    });
  });
  return counts;
}

describe('disposeObjectTree', () => {
  it('disposes every geometry, material and material texture exactly once', () => {
    const sharedGeometry = new BoxGeometry();
    const colorMap: Texture = new DataTexture(new Uint8Array(4), 1, 1);
    const roughnessMap: Texture = new DataTexture(new Uint8Array(4), 1, 1);
    const stone = new MeshStandardMaterial({ map: colorMap, roughnessMap });
    const plain = new MeshBasicMaterial({ map: colorMap });

    const root = new Group();
    const nested = new Group();
    nested.add(new Mesh(sharedGeometry, [stone, plain]));
    root.add(new Mesh(sharedGeometry, stone), nested);

    const counts = countDisposals([sharedGeometry, stone, plain, colorMap, roughnessMap]);
    disposeObjectTree(root);
    expect(counts).toEqual([1, 1, 1, 1, 1]);
  });

  it('ignores objects that hold no GPU resources', () => {
    const root = new Group();
    root.add(new Group());
    expect(() => {
      disposeObjectTree(root);
    }).not.toThrow();
  });
});
