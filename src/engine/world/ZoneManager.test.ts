import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, type Material } from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AssetManager, type AssetLoader } from '../assets/AssetManager.ts';
import type { ModelAsset } from '../assets/gltf.ts';
import type { EngineContext } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';
import { GroundHeight } from './groundHeight.ts';
import { PoiMarkers } from '../poi/PoiMarkers.ts';
import { describeMonuments } from './monumentLayer.ts';
import { zoneManager, type WorldZone, type ZoneEvent } from './ZoneManager.ts';

/**
 * Due zone di 100 × 100 m, a ovest e a est dell'origine, con raggi di 150 m (caricamento)
 * e 250 m (scaricamento). Con la camera in x = 0 entrambe sono a 200 m: nessuna si carica.
 */
const terrainOnly = (url: string) => [{ kind: 'terrain', name: 'terrain', url }] as const;
const ZONES: readonly WorldZone[] = [
  {
    id: 'west',
    bounds: { min: [-300, 0, -50], max: [-200, 0, 50] },
    layers: terrainOnly('west.glb'),
  },
  {
    id: 'east',
    bounds: { min: [200, 0, -50], max: [300, 0, 50] },
    layers: terrainOnly('east.glb'),
  },
];
const RADII = { loadRadius: 150, unloadRadius: 250 };

/** Loader finto: ogni GLB è un cubo; il test decide quando arriva (o se fallisce). */
function fakeWorld() {
  const pending = new Map<string, PromiseWithResolvers<ModelAsset>>();
  const loads: string[] = [];
  const freed: string[] = [];
  const loader: AssetLoader<ModelAsset> = {
    load: (url) => {
      loads.push(url);
      const deferred = Promise.withResolvers<ModelAsset>();
      pending.set(url, deferred);
      return deferred.promise;
    },
    free: (asset) => {
      freed.push(asset.url);
    },
    dispose: () => undefined,
  };
  const assets = new AssetManager(() => loader);
  const finish = async (url: string): Promise<void> => {
    pending.get(url)?.resolve({ url, template: new Group().add(new Mesh(new BoxGeometry())) });
    await settle();
  };
  const fail = async (url: string): Promise<void> => {
    pending.get(url)?.reject(new Error(`404 ${url}`));
    await settle();
  };
  return { assets, loads, freed, finish, fail };
}

/** Lascia completare le promesse già risolte (l'arrivo di un file è asincrono). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(startX = 0, zones: readonly WorldZone[] = ZONES) {
  const world = fakeWorld();
  const events: string[] = [];
  const invalidate = vi.fn();
  const context: EngineContext = {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    assets: world.assets,
    ground: new GroundHeight(),
    pois: new PoiMarkers(),
    invalidate,
  };
  context.camera.position.set(startX, 0, 0);
  const onEvent = (event: ZoneEvent): void => {
    events.push(`${event.type} ${event.zoneId}`);
  };
  const subsystem: Subsystem = zoneManager({ zones, radii: RADII, onEvent })(context);
  /** Sposta la camera ed esegue un frame. */
  const moveTo = (x: number): void => {
    context.camera.position.set(x, 0, 0);
    subsystem.update?.(1 / 60);
  };
  const zonesInScene = (): string[] =>
    (context.scene.getObjectByName('world')?.children ?? []).map((child) => child.name);
  return { world, events, invalidate, context, subsystem, moveTo, zonesInScene };
}

describe('zoneManager', () => {
  it('waits for the zones near the initial camera before declaring itself ready', async () => {
    const { world, events, subsystem, zonesInScene } = setup(-100);
    let ready = false;
    const init = Promise.resolve(subsystem.init?.()).then(() => {
      ready = true;
    });
    await settle();

    expect(world.loads).toEqual(['west.glb']);
    expect(ready).toBe(false);
    await world.finish('west.glb');
    await init;

    expect(ready).toBe(true);
    expect(zonesInScene()).toEqual(['zone-west']);
    expect(events).toEqual(['loading west', 'loaded west']);
  });

  it('follows a simulated camera path with the expected sequence of events', async () => {
    const { world, events, invalidate, subsystem, moveTo, zonesInScene } = setup();
    await subsystem.init?.();
    expect(world.loads).toEqual([]);

    moveTo(-100); // ovest a 100 m: si carica
    await world.finish('west.glb');
    moveTo(-30); // ovest a 170 m: nella fascia d'isteresi, resta
    moveTo(0); // ovest a 200 m: resta ancora
    moveTo(100); // ovest a 300 m: si scarica; est a 100 m: si carica
    await world.finish('east.glb');
    moveTo(0); // est a 200 m: resta

    expect(events).toEqual([
      'loading west',
      'loaded west',
      'unloaded west',
      'loading east',
      'loaded east',
    ]);
    expect(zonesInScene()).toEqual(['zone-east']);
    // La zona scaricata è tornata alla cache, che l'ha liberata.
    expect(world.freed).toEqual(['west.glb']);
    expect(world.assets.size).toBe(1);
    // Un nuovo frame per ogni cambiamento visibile: due arrivi e uno scaricamento.
    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  it('removes the surface of an unloaded zone from the ground height', async () => {
    const { world, context, subsystem, moveTo } = setup();
    await subsystem.init?.();
    moveTo(-100);
    await world.finish('west.glb');
    expect(context.ground.size).toBe(1);

    moveTo(100);
    expect(context.ground.size).toBe(0);
  });

  it('cancels a load when the camera leaves before the file arrives (M2.5.2)', async () => {
    const { world, events, subsystem, moveTo, zonesInScene } = setup();
    await subsystem.init?.();

    moveTo(-100);
    moveTo(100); // la zona ovest non serve più, ma il suo file è ancora in viaggio
    await world.finish('west.glb');

    expect(events).toEqual(['loading west', 'loading east', 'cancelled west']);
    expect(zonesInScene()).toEqual([]);
    expect(world.freed).toEqual(['west.glb']);
  });

  it('reuses the download in flight when the camera comes back before it arrives', async () => {
    const { world, events, subsystem, moveTo, zonesInScene } = setup();
    await subsystem.init?.();

    moveTo(-100);
    moveTo(100);
    moveTo(-100); // di nuovo vicino: nessuna nuova richiesta
    await world.finish('west.glb');

    expect(world.loads).toEqual(['west.glb', 'east.glb']);
    expect(events).toEqual(['loading west', 'loading east', 'loaded west']);
    expect(zonesInScene()).toEqual(['zone-west']);
  });

  it('can load the same zone again after unloading it, without leaking', async () => {
    const { world, subsystem, moveTo } = setup();
    await subsystem.init?.();

    for (let cycle = 0; cycle < 5; cycle += 1) {
      moveTo(-100);
      await world.finish('west.glb');
      moveTo(100);
      await world.finish('east.glb');
    }

    expect(world.loads).toHaveLength(10);
    // Tutti scaricati tranne l'ultima zona est, ancora in scena.
    expect(world.freed).toHaveLength(9);
    expect(world.assets.size).toBe(1);
  });

  it('fails the start if a zone near the initial camera cannot be loaded', async () => {
    const { world, subsystem } = setup(-100);
    const init = subsystem.init?.();
    await settle();

    // L'attesa dell'errore va collegata prima che arrivi, o la promessa resterebbe senza gestore.
    const failure = expect(init).rejects.toThrow('404 west.glb');
    await world.fail('west.glb');

    await failure;
  });

  it('reports a failure while moving, and retries only when the zone is entered again', async () => {
    const { world, events, subsystem, moveTo, zonesInScene } = setup();
    await subsystem.init?.();

    moveTo(-100);
    await world.fail('west.glb');
    moveTo(-110); // ancora vicino: nessun nuovo tentativo a ogni frame
    expect(world.loads).toEqual(['west.glb']);

    moveTo(100);
    moveTo(-100); // rientro: si riprova
    await world.finish('west.glb');

    expect(events).toEqual([
      'loading west',
      'failed west',
      'loading east',
      'loading west',
      'loaded west',
    ]);
    expect(zonesInScene()).toEqual(['zone-west']);
  });

  it('a failure after the camera has left is not retried either', async () => {
    const { world, events, subsystem, moveTo } = setup();
    await subsystem.init?.();

    moveTo(-100);
    moveTo(100);
    await world.fail('west.glb');
    moveTo(-100);

    expect(events.slice(0, 3)).toEqual(['loading west', 'loading east', 'failed west']);
    expect(world.loads).toEqual(['west.glb', 'east.glb', 'west.glb']);
  });

  it('on dispose removes the zones and releases the files, also those still in flight', async () => {
    const { world, context, subsystem, moveTo } = setup();
    await subsystem.init?.();
    moveTo(-100);
    await world.finish('west.glb');
    moveTo(100); // la zona est è in viaggio

    subsystem.dispose();
    subsystem.dispose();
    await world.finish('east.glb');

    expect(context.scene.children).toHaveLength(0);
    expect(context.ground.size).toBe(0);
    expect(world.freed.sort()).toEqual(['east.glb', 'west.glb']);
    // Dopo la chiusura i frame non fanno più nulla.
    moveTo(-100);
    expect(world.loads).toEqual(['west.glb', 'east.glb']);
  });

  it('does nothing if disposed before init', async () => {
    const { world, context, subsystem } = setup(-100);
    subsystem.dispose();

    await subsystem.init?.();

    expect(world.loads).toEqual([]);
    expect(context.scene.children).toHaveLength(0);
  });

  it('ends the start quietly when disposed while the first zones load', async () => {
    const { world, subsystem } = setup(-100);
    const init = subsystem.init?.();
    await settle();

    subsystem.dispose();
    world.assets.dispose(); // come fa l'Engine: la cache si chiude e il caricamento si interrompe

    await expect(init).resolves.toBeUndefined();
  });

  it('does not move anything before init', () => {
    const { world, moveTo } = setup();
    moveTo(-100);
    expect(world.loads).toEqual([]);
  });

  describe('a zone with several layers (M3.6)', () => {
    const LAYERED: readonly WorldZone[] = [
      {
        id: 'west',
        bounds: { min: [-300, 0, -50], max: [-200, 0, 50] },
        layers: [
          { kind: 'terrain', name: 'terrain', url: 'terrain.glb' },
          { kind: 'draped', name: 'roads', url: 'roads.glb' },
          { kind: 'solid', name: 'buildings', url: 'buildings.glb' },
        ],
      },
    ];

    it('appears only when all its files have arrived, each layer with its treatment', async () => {
      const { world, context, subsystem, zonesInScene } = setup(-100, LAYERED);
      const init = subsystem.init?.();
      expect(world.loads).toEqual(['terrain.glb', 'roads.glb', 'buildings.glb']); // in parallelo

      await world.finish('terrain.glb');
      await world.finish('buildings.glb');
      expect(zonesInScene()).toEqual([]);

      await world.finish('roads.glb');
      await init;
      const zone = context.scene.getObjectByName('zone-west');
      expect(zone?.children.map((child) => child.name)).toEqual(['terrain', 'roads', 'buildings']);
      // Solo il terreno va nella quota del suolo.
      expect(context.ground.size).toBe(1);
      // Le strade hanno una copia del materiale con il polygon offset; gli edifici no.
      const roads = zone?.getObjectByName('roads')?.children[0] as Mesh<BoxGeometry, Material>;
      const buildings = zone?.getObjectByName('buildings')?.children[0] as Mesh<
        BoxGeometry,
        Material
      >;
      expect(roads.material.polygonOffset).toBe(true);
      expect(buildings.material.polygonOffset).toBe(false);
    });

    it('releases the files that arrived when another one fails', async () => {
      const { world, events, subsystem } = setup(-100, LAYERED);
      const init = subsystem.init?.();
      const failed = expect(init).rejects.toThrow('404 roads.glb');

      await world.finish('terrain.glb');
      await world.finish('buildings.glb');
      await world.fail('roads.glb');

      await failed;
      expect(events).toEqual(['loading west', 'failed west']);
      expect(world.freed.sort()).toEqual(['buildings.glb', 'terrain.glb']);
    });

    it('returns every file to the cache when the zone is unloaded', async () => {
      const { world, subsystem, moveTo, zonesInScene } = setup(-100, LAYERED);
      const init = subsystem.init?.();
      for (const url of ['terrain.glb', 'roads.glb', 'buildings.glb']) await world.finish(url);
      await init;

      moveTo(200); // 400 m dalla zona: oltre il raggio di scaricamento
      expect(zonesInScene()).toEqual([]);
      expect(world.freed.sort()).toEqual(['buildings.glb', 'roads.glb', 'terrain.glb']);
    });
  });

  describe('a zone with monuments (M4.3)', () => {
    const WITH_MONUMENT: readonly WorldZone[] = [
      {
        id: 'west',
        bounds: { min: [-300, 0, -50], max: [-200, 0, 50] },
        layers: terrainOnly('west.glb'),
        monuments: [
          {
            id: 'chiesa',
            anchor: [0, 0],
            headingDeg: 180,
            placeholder: {
              kind: 'church-baroque',
              width: 8,
              depth: 12,
              facadeHeight: 10,
              orders: 1,
            },
          },
        ],
      },
    ];

    it('places the monuments after the layers, on the ground they registered', async () => {
      const { world, context, subsystem } = setup(-100, WITH_MONUMENT);
      const init = subsystem.init?.();
      await world.finish('west.glb');
      await init;

      const zone = context.scene.getObjectByName('zone-west');
      expect(zone?.children.map((child) => child.name)).toEqual(['terrain', 'monument-chiesa']);
      // Il terreno finto è un cubo di lato 1 centrato nell'origine: la faccia di sopra è a 0,5.
      expect(zone?.getObjectByName('monument-chiesa')?.position.y).toBeCloseTo(0.5);
    });

    it('frees the monument geometry when the zone is unloaded', async () => {
      const { world, context, subsystem, moveTo } = setup(-100, WITH_MONUMENT);
      const init = subsystem.init?.();
      await world.finish('west.glb');
      await init;
      const monument = context.scene.getObjectByName('placeholder') as Mesh;
      let freed = false;
      monument.geometry.addEventListener('dispose', () => {
        freed = true;
      });

      moveTo(200);
      expect(freed).toBe(true);
      expect(context.scene.getObjectByName('monument-chiesa')).toBeUndefined();
    });

    it('places the POIs of the zone on the ground and removes them with it (M4.5)', async () => {
      const zones = WITH_MONUMENT.map((zone) => ({
        ...zone,
        pois: [
          { id: 'west/bell', anchor: [0, 0] as const, headingDeg: 180, offset: [0, 9, 0] as const },
        ],
      }));
      const { world, context, subsystem, moveTo } = setup(-100, zones);
      const init = subsystem.init?.();
      await world.finish('west.glb');
      await init;

      const zone = context.scene.getObjectByName('zone-west');
      expect(zone?.children.map((child) => child.name)).toEqual([
        'terrain',
        'monument-chiesa',
        'pois',
      ]);
      expect(context.pois.positionOf('west/bell')?.y).toBeCloseTo(9.5);

      moveTo(200);
      expect(context.pois.positionOf('west/bell')).toBeUndefined();
      expect(context.scene.getObjectByName('poi-west/bell')).toBeUndefined();
    });

    describe('with a model (M4.4)', () => {
      const withModel = (zones: readonly WorldZone[]): readonly WorldZone[] =>
        zones.map((zone) => ({
          ...zone,
          monuments: zone.monuments?.map((monument) => ({ ...monument, modelUrl: 'chiesa.glb' })),
        }));

      it('declares itself ready only when the models of the first zones are in place', async () => {
        const { world, context, subsystem } = setup(-100, withModel(WITH_MONUMENT));
        let ready = false;
        const init = Promise.resolve(subsystem.init?.()).then(() => {
          ready = true;
        });
        await world.finish('west.glb');
        // La zona è in scena con il segnaposto; il modello si scarica dopo il terreno.
        expect(world.loads).toEqual(['west.glb', 'chiesa.glb']);
        expect(ready).toBe(false);

        await world.finish('chiesa.glb');
        await init;
        expect(ready).toBe(true);
        expect(describeMonuments(context.scene)).toEqual([{ id: 'chiesa', showing: 'model' }]);
      });

      it('reports a model that does not load, keeps the placeholder and starts anyway', async () => {
        const { world, events, context, subsystem } = setup(-100, withModel(WITH_MONUMENT));
        const init = subsystem.init?.();
        await world.finish('west.glb');
        await world.fail('chiesa.glb');
        await init;

        expect(events).toEqual(['loading west', 'loaded west', 'model-failed west']);
        expect(describeMonuments(context.scene)).toEqual([
          { id: 'chiesa', showing: 'placeholder' },
        ]);
      });

      it('returns the model to the cache when the zone is unloaded', async () => {
        const { world, subsystem, moveTo } = setup(-100, withModel(WITH_MONUMENT));
        const init = subsystem.init?.();
        await world.finish('west.glb');
        await world.finish('chiesa.glb');
        await init;

        moveTo(200);
        expect(world.freed.sort()).toEqual(['chiesa.glb', 'west.glb']);
      });
    });
  });

  it('rejects duplicate zone ids', () => {
    const { context } = setup();
    const twice = [ZONES[0], ZONES[0]].filter((zone) => zone !== undefined);
    expect(() => zoneManager({ zones: twice, radii: RADII })(context)).toThrow(
      'Duplicate zone ids',
    );
  });
});
