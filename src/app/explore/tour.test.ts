import { describe, expect, it, vi } from 'vitest';

import type { CameraView, Vec3Tuple } from '../../engine';
import { PLACES } from './places.ts';
import {
  poiView,
  POI_VIEW_DISTANCE_M,
  Tour,
  tourPlaces,
  tourStepForKey,
  type TourActions,
  type TourPlace,
} from './tour.ts';

const view = (x: number): CameraView => ({ position: [x, 30, 40], target: [x, 0, 0] });

const PLACES_FIXTURE: readonly TourPlace[] = [
  {
    slug: 'church',
    zone: 'square',
    arrival: view(0),
    pois: [
      { id: 'church/facade', kind: 'monument' },
      { id: 'church/bell', kind: 'detail' },
    ],
  },
  { slug: 'street', zone: 'street', arrival: view(100), pois: [] },
  {
    slug: 'chapel',
    zone: 'north',
    arrival: view(200),
    pois: [{ id: 'chapel/door', kind: 'detail' }],
  },
];

function setup(positions: Record<string, Vec3Tuple> = { 'church/bell': [0, 30, 0] }) {
  const known = new Map(Object.entries(positions));
  const actions = {
    goTo: vi.fn<TourActions['goTo']>(),
    selectPoi: vi.fn<TourActions['selectPoi']>(),
    poiPosition: vi.fn<TourActions['poiPosition']>((id) => known.get(id)),
    render: vi.fn<TourActions['render']>(),
    announce: vi.fn<TourActions['announce']>(),
  };
  return { tour: new Tour(PLACES_FIXTURE, actions), actions, known };
}

describe('tourPlaces', () => {
  it('turns the content into stops in visiting order, with world-unique POI ids', () => {
    const stops = tourPlaces([...PLACES].reverse());
    expect(stops.map((stop) => stop.slug)).toEqual([
      'san-sebastiano',
      'corso-vittorio-emanuele',
      'san-paolo',
    ]);
    const [first] = stops;
    expect(first?.arrival).toEqual({ position: [14, 40, -37], target: [2, 20, 32] });
    expect(first?.pois.map((poi) => poi.id)).toContain('san-sebastiano/bell-chamber');
  });
});

describe('poiView', () => {
  it('looks at the POI from the direction of the arrival view, at the distance of its kind', () => {
    const result = poiView([10, 20, 30], { position: [0, 3, 4], target: [0, 0, 0] }, 'detail');
    const distance = POI_VIEW_DISTANCE_M.detail;
    expect(result.target).toEqual([10, 20, 30]);
    expect(result.position[0]).toBeCloseTo(10);
    expect(result.position[1]).toBeCloseTo(20 + (3 / 5) * distance);
    expect(result.position[2]).toBeCloseTo(30 + (4 / 5) * distance);
  });
});

describe('Tour', () => {
  it('goes to a place: arrival view, no POI, list updated and announced', () => {
    const { tour, actions } = setup();
    tour.goToPlace(2);
    expect(tour.state).toEqual({ place: 2, poi: undefined });
    expect(actions.goTo).toHaveBeenCalledWith(view(200));
    expect(actions.render).toHaveBeenCalledWith({ place: 2, poi: undefined });
    expect(actions.announce).toHaveBeenCalledWith({ place: 'chapel' });
    tour.goToPlace(7);
    expect(actions.goTo).toHaveBeenCalledTimes(1);
  });

  it('steps through the places as a ring, starting from either end', () => {
    const next = setup().tour;
    const visited: (number | undefined)[] = [];
    for (let i = 0; i < 4; i += 1) {
      next.step(1);
      visited.push(next.state.place);
    }
    expect(visited).toEqual([0, 1, 2, 0]);

    const previous = setup().tour;
    previous.step(-1);
    expect(previous.state.place).toBe(2);
    previous.step(-1);
    expect(previous.state.place).toBe(1);
  });

  it('focuses a POI: its place becomes current, the marker lights up, the camera frames it', () => {
    const { tour, actions } = setup();
    tour.goToPlace(1);
    tour.focusPoi('church/bell');
    expect(tour.state).toEqual({ place: 0, poi: 'church/bell' });
    expect(actions.selectPoi).toHaveBeenCalledWith('church/bell');
    expect(actions.goTo).toHaveBeenLastCalledWith(poiView([0, 30, 0], view(0), 'detail'));
    expect(actions.announce).toHaveBeenLastCalledWith({ poi: 'church/bell' });
  });

  it('clears the POI when moving to another place', () => {
    const { tour } = setup();
    tour.focusPoi('church/bell');
    tour.step(1);
    expect(tour.state).toEqual({ place: 1, poi: undefined });
  });

  it('frames a POI whose zone is away once the zone arrives, not before', () => {
    const { tour, actions, known } = setup({});
    tour.focusPoi('chapel/door');
    expect(actions.goTo).toHaveBeenLastCalledWith(view(200));

    tour.zoneLoaded('square');
    expect(actions.goTo).toHaveBeenCalledTimes(1);
    known.set('chapel/door', [200, 5, 0]);
    tour.zoneLoaded('north');
    expect(actions.goTo).toHaveBeenLastCalledWith(poiView([200, 5, 0], view(200), 'detail'));
    // Una volta sola: un nuovo arrivo della zona non sposta più la camera.
    tour.zoneLoaded('north');
    expect(actions.goTo).toHaveBeenCalledTimes(2);
  });

  it('forgets a pending POI when the user picks a place instead', () => {
    const { tour, actions, known } = setup({});
    tour.focusPoi('chapel/door');
    tour.goToPlace(0);
    known.set('chapel/door', [200, 5, 0]);
    tour.zoneLoaded('north');
    expect(actions.goTo).toHaveBeenLastCalledWith(view(0));
  });

  it('ignores unknown POIs', () => {
    const { tour, actions } = setup();
    tour.focusPoi('nowhere/thing');
    expect(actions.render).not.toHaveBeenCalled();
    expect(tour.state).toEqual({ place: undefined, poi: undefined });
  });
});

describe('tourStepForKey', () => {
  const key = (
    value: string,
    modifiers: Partial<Record<'ctrlKey' | 'altKey' | 'metaKey', boolean>> = {},
  ) => ({
    key: value,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...modifiers,
  });

  it('maps ] to the next place and [ to the previous one', () => {
    expect(tourStepForKey(key(']'))).toBe(1);
    expect(tourStepForKey(key('['))).toBe(-1);
    expect(tourStepForKey(key('n'))).toBeUndefined();
  });

  it('accepts the brackets typed with Option or AltGr, as on Italian keyboards', () => {
    expect(tourStepForKey(key('[', { altKey: true }))).toBe(-1);
    expect(tourStepForKey(key(']', { ctrlKey: true, altKey: true }))).toBe(1);
  });

  it('leaves Cmd and Ctrl shortcuts to the browser (Cmd + [ goes back)', () => {
    expect(tourStepForKey(key('[', { metaKey: true }))).toBeUndefined();
    expect(tourStepForKey(key(']', { ctrlKey: true }))).toBeUndefined();
  });
});
