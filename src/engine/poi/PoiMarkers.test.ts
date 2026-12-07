import { PerspectiveCamera, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { discTexture, MARKER_SIZE_PX, PoiMarkers, SELECTED_SCALE } from './PoiMarkers.ts';

/** Camera all'origine che guarda verso −Z, con il campo visivo del motore. */
function camera(): PerspectiveCamera {
  const result = new PerspectiveCamera(50, 16 / 9, 0.5, 5000);
  result.updateMatrixWorld();
  return result;
}

function rayThrough(view: PerspectiveCamera, x: number, y: number): Raycaster {
  const raycaster = new Raycaster();
  raycaster.setFromCamera(new Vector2(x, y), view);
  return raycaster;
}

describe('discTexture', () => {
  it('draws a light disc with a dark ring and transparent corners', () => {
    const texture = discTexture(64);
    const data = texture.image.data as Uint8Array;
    const pixel = (x: number, y: number) => [
      ...data.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4),
    ];
    expect(pixel(32, 32)).toEqual([255, 255, 255, 255]);
    expect(pixel(32, 2)).toEqual([58, 42, 26, 255]);
    expect(pixel(0, 0)[3]).toBe(0);
    expect(texture.generateMipmaps).toBe(true);
    texture.dispose();
  });
});

describe('PoiMarkers', () => {
  it('creates one always-visible marker per POI, drawn last', () => {
    const markers = new PoiMarkers();
    const sprite = markers.create('place/bell', new Vector3(1, 2, 3));
    const material = sprite.material;
    expect(sprite.name).toBe('poi-place/bell');
    expect(sprite.position.toArray()).toEqual([1, 2, 3]);
    expect(sprite.renderOrder).toBeGreaterThan(0);
    expect(material).toMatchObject({ depthTest: false, sizeAttenuation: false, transparent: true });
    expect(() => markers.create('place/bell', new Vector3())).toThrow(/already/);
    expect(markers.positionOf('place/bell')?.toArray()).toEqual([1, 2, 3]);
    expect(markers.positionOf('missing')).toBeUndefined();
  });

  it('scales markers to the same size on screen for any viewport height', () => {
    const markers = new PoiMarkers();
    const view = camera();
    const sprite = markers.create('a', new Vector3(0, 0, -50));
    markers.resize(720, view);
    const focal = view.projectionMatrix.elements[5];
    // Altezza in pixel = scala × P[1][1] / 2 × altezza del viewport.
    expect(((sprite.scale.y * focal) / 2) * 720).toBeCloseTo(MARKER_SIZE_PX);
    markers.resize(360, view);
    expect(((sprite.scale.y * focal) / 2) * 360).toBeCloseTo(MARKER_SIZE_PX);
  });

  it('highlights the selected marker with another material and a bigger size', () => {
    const markers = new PoiMarkers();
    const a = markers.create('a', new Vector3());
    const b = markers.create('b', new Vector3());
    const normal = a.material;
    const size = a.scale.x;

    expect(markers.select('a')).toBe(true);
    expect(markers.select('a')).toBe(false);
    expect(a.material).not.toBe(normal);
    expect(a.scale.x).toBeCloseTo(size * SELECTED_SCALE);
    expect(b.material).toBe(normal);

    markers.select('b');
    expect(a.material).toBe(normal);
    expect(a.scale.x).toBeCloseTo(size);
    expect(markers.describe().map(({ id, selected }) => [id, selected])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });

  it('remembers the selection while the marker is away and highlights it when it returns', () => {
    const markers = new PoiMarkers();
    const first = markers.create('a', new Vector3());
    const normal = first.material;
    markers.delete('a');
    markers.select('a');
    expect(markers.selected).toBe('a');
    expect(markers.describe()).toEqual([]);
    const again = markers.create('a', new Vector3());
    expect(again.material).not.toBe(normal);
  });

  it('picks the marker under the ray, the nearest one when two overlap', () => {
    const markers = new PoiMarkers();
    const view = camera();
    const scene = new Scene();
    scene.add(markers.create('far', new Vector3(0, 0, -40)));
    scene.add(markers.create('near', new Vector3(0, 0, -10)));
    scene.add(markers.create('aside', new Vector3(20, 0, -40)));
    markers.resize(720, view);
    scene.updateMatrixWorld();

    expect(markers.pick(rayThrough(view, 0, 0))).toBe('near');
    expect(markers.pick(rayThrough(view, 0, 0.5))).toBeUndefined();
    // Il marcatore a lato, proiettato: lo si colpisce nel suo punto dello schermo.
    const aside = new Vector3(20, 0, -40).project(view);
    expect(markers.pick(rayThrough(view, aside.x, aside.y))).toBe('aside');
  });

  it('frees its texture and materials once, and refuses new markers afterwards', () => {
    const markers = new PoiMarkers();
    const sprite = markers.create('a', new Vector3());
    const material = sprite.material;
    const onMaterial = vi.fn();
    const onTexture = vi.fn();
    material.addEventListener('dispose', onMaterial);
    material.map?.addEventListener('dispose', onTexture);

    markers.dispose();
    markers.dispose();
    expect(onMaterial).toHaveBeenCalledTimes(1);
    expect(onTexture).toHaveBeenCalledTimes(1);
    expect(() => markers.create('b', new Vector3())).toThrow(/dispose/);
  });
});
