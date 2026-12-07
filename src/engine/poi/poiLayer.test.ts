import { Group } from 'three';
import { describe, expect, it } from 'vitest';

import { GroundHeight } from '../world/groundHeight.ts';
import { placePois, poiPosition, type WorldPoi } from './poiLayer.ts';
import { PoiMarkers } from './PoiMarkers.ts';

/** Un terreno piano a quota `height`, abbastanza grande per tutti i punti dei test. */
function flatGround(height: number): GroundHeight {
  const ground = new GroundHeight();
  ground.add('plane', {
    positions: [-500, height, -500, 500, height, -500, 500, height, 500, -500, height, 500],
    indices: [0, 2, 1, 0, 3, 2],
    triangleCount: 2,
  });
  return ground;
}

const BELL: WorldPoi = {
  id: 'church/bell',
  anchor: [100, -50],
  headingDeg: 0,
  offset: [10, 5, 20],
};

describe('poiPosition', () => {
  it('turns [right, up, forward] with the facade and stands on the ground at the anchor', () => {
    // Facciata verso nord (−Z): "avanti" è il nord e la destra di chi guarda la facciata,
    // voltato verso sud, è l'ovest (−X).
    expect(poiPosition(BELL, flatGround(3)).toArray()).toEqual([90, 8, -70]);
  });

  it('follows the heading: a facade facing east puts "forward" towards +X', () => {
    const east = poiPosition({ ...BELL, headingDeg: 90, offset: [0, 0, 20] }, flatGround(0));
    expect(east.x).toBeCloseTo(120);
    expect(east.z).toBeCloseTo(-50);
  });

  it('uses height 0 where there is no ground, like the monuments', () => {
    expect(poiPosition(BELL, new GroundHeight()).y).toBe(5);
  });
});

describe('placePois', () => {
  it('creates the markers of the zone and forgets them on dispose, once', () => {
    const markers = new PoiMarkers();
    const second: WorldPoi = { ...BELL, id: 'church/stairs', offset: [0, 1, 5] };
    const layer = placePois([BELL, second], markers, flatGround(0));
    const zone = new Group();
    zone.add(layer.object);

    expect(layer.object.children.map((child) => child.name)).toEqual([
      'poi-church/bell',
      'poi-church/stairs',
    ]);
    expect(markers.positionOf('church/stairs')?.toArray()).toEqual([100, 1, -55]);

    layer.dispose();
    layer.dispose();
    expect(zone.children).toEqual([]);
    expect(markers.describe()).toEqual([]);
    // Le stesse id possono tornare in scena quando la zona rientra.
    expect(() => placePois([BELL], markers, flatGround(0))).not.toThrow();
  });
});
