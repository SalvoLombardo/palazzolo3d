import { readFileSync } from 'node:fs';

import { Box3, Mesh, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';

import { PlaceSchema } from '../../content/schema/place.ts';
import { WorldSchema } from '../../content/schema/world.ts';
import { parseWorldManifest, type ManifestZone } from '../../content/schema/worldManifest.ts';
import { distanceToBox, type CameraSetup } from '../../engine';
import { PLACES } from './places.ts';
import assetManifest from 'virtual:palazzolo/asset-manifest';

import {
  exploreScene,
  modelUrl,
  WORLD_BOOKMARKS,
  WORLD_CAMERA,
  WORLD_STREAMING,
  worldZones,
} from './scenes.ts';

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const manifest = parseWorldManifest(readJson('../../../public/world/manifest.json'));

function zone(id: string): ManifestZone {
  const found = manifest.zones.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`No zone ${id} in the manifest`);
  return found;
}

const centre = (z: ManifestZone): Vector3 =>
  new Vector3(...z.bounds.min).add(new Vector3(...z.bounds.max)).multiplyScalar(0.5);

/**
 * Centro in pianta (x, z di scena, ADR-0003) del rettangolo della zona in content/world.json.
 * Per "dove sta la piazza" vale questo, non la scatola del manifest: quella contiene anche gli
 * edifici che sporgono oltre il bordo, e si allarga di qualche decina di metri.
 */
function plannedCentre(id: string): { x: number; z: number } {
  const world = WorldSchema.parse(readJson('../../../content/world.json'));
  const found = world.zones.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`No zone ${id} in world.json`);
  const { bounds } = found;
  return {
    x: (bounds.minEasting + bounds.maxEasting) / 2 - world.origin.easting,
    z: -((bounds.minNorthing + bounds.maxNorthing) / 2 - world.origin.northing),
  };
}

/**
 * Legge un GLB versionato con lo stesso loader del motore e il suo decoder meshopt (gli
 * edifici sono compressi, M3.4); KTX2 non serve, i file del mondo non hanno texture.
 */
async function loadGlb(file: string): Promise<Object3D> {
  const bytes = readFileSync(new URL(`../../../public/world/${file}`, import.meta.url));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return (await loader.parseAsync(buffer, '')).scene;
}

const loadTerrain = (z: ManifestZone): Promise<Object3D> => loadGlb(z.layers.terrain.file);

function onlyMesh(root: Object3D): Mesh {
  const meshes: Mesh[] = [];
  root.traverse((child) => {
    // `instanceof` restringe a `Mesh<any>`: si dichiara il tipo concreto che usiamo.
    if (child instanceof Mesh) meshes.push(child as Mesh);
  });
  expect(meshes).toHaveLength(1);
  const [mesh] = meshes;
  if (mesh === undefined) throw new Error('No mesh');
  return mesh;
}

describe('worldZones', () => {
  it('points next to the manifest, with the content hash as cache key', () => {
    const zones = worldZones(manifest, '/');
    const popolo = zone('piazza-del-popolo');
    const url = (layer: { file: string; sha256: string }) =>
      `/world/${layer.file}?v=${layer.sha256.slice(0, 16)}`;
    expect(zones.map((z) => z.id)).toEqual(manifest.zones.map((z) => z.id));
    expect(zones[0]?.bounds).toEqual(popolo.bounds);
    if (popolo.layers.roads === undefined || popolo.layers.buildings === undefined) {
      throw new Error('Piazza del Popolo has roads and buildings');
    }
    // Terreno (quota del suolo), strade drappeggiate, edifici solidi: in quest'ordine.
    expect(zones[0]?.layers).toEqual([
      { kind: 'terrain', name: 'terrain', url: url(popolo.layers.terrain) },
      { kind: 'draped', name: 'roads', url: url(popolo.layers.roads) },
      { kind: 'solid', name: 'buildings', url: url(popolo.layers.buildings) },
    ]);
  });

  it('skips the layers a zone does not have', () => {
    const [first] = manifest.zones;
    if (first === undefined) throw new Error('Empty manifest');
    const bare = { ...first, layers: { terrain: first.layers.terrain } };
    expect(
      worldZones({ ...manifest, zones: [bare] }, '/')[0]?.layers.map((layer) => layer.name),
    ).toEqual(['terrain']);
  });

  it('rejects a box without exactly three coordinates', () => {
    const [first] = manifest.zones;
    if (first === undefined) throw new Error('Empty manifest');
    const broken = { ...first, bounds: { min: [0, 0], max: first.bounds.max } };
    expect(() => worldZones({ ...manifest, zones: [broken] }, '/')).toThrow(
      'Expected 3 coordinates, got 2',
    );
  });

  it('puts each monument in the zone of its place, in scene coordinates (M4.3)', () => {
    const zones = worldZones(manifest, '/', PLACES);
    const monuments = (id: string) => zones.find((z) => z.id === id)?.monuments ?? [];
    const sanSebastiano = PLACES.find((place) => place.slug === 'san-sebastiano')?.monument;
    if (sanSebastiano === undefined) throw new Error('San Sebastiano has a monument');

    const [popolo] = monuments('piazza-del-popolo');
    expect(popolo?.id).toBe('san-sebastiano');
    // x = E − E₀, z = −(N − N₀) (ADR-0003).
    expect(popolo?.anchor[0]).toBeCloseTo(sanSebastiano.anchor.easting - manifest.origin.easting);
    expect(popolo?.anchor[1]).toBeCloseTo(
      -(sanSebastiano.anchor.northing - manifest.origin.northing),
    );
    expect(popolo?.headingDeg).toBe(sanSebastiano.headingDeg);
    expect(popolo?.placeholder).toEqual(sanSebastiano.placeholder);
    // Il Corso non ha un monumento; San Paolo sta nella sua piazza, a nord.
    expect(monuments('corso-vittorio-emanuele')).toEqual([]);
    expect(monuments('piazza-san-paolo').map((m) => m.id)).toEqual(['san-paolo']);
  });

  it('gives a monument its model only when the GLB exists (M4.4)', () => {
    const sha256 = 'ab'.repeat(32);
    const models = { models: { 'san-paolo': { file: 'models/san-paolo.glb', sha256 } } };
    const monuments = worldZones(manifest, '/', PLACES, models).flatMap((z) => z.monuments ?? []);
    expect(monuments.map((m) => [m.id, m.modelUrl])).toEqual([
      ['san-sebastiano', undefined],
      ['san-paolo', `/models/san-paolo.glb?v=${sha256.slice(0, 16)}`],
    ]);
    // Senza manifest dei modelli: solo segnaposto.
    const plain = worldZones(manifest, '/', PLACES).flatMap((z) => z.monuments ?? []);
    expect(plain.every((m) => m.modelUrl === undefined)).toBe(true);
  });

  it('puts the POIs of each place in its zone, with ids unique in the world (M4.5)', () => {
    const zones = worldZones(manifest, '/', PLACES);
    const pois = (id: string) => zones.find((z) => z.id === id)?.pois ?? [];
    const popolo = zones.find((z) => z.id === 'piazza-del-popolo')?.monuments?.[0];

    expect(pois('piazza-del-popolo').map((poi) => poi.id)).toEqual([
      'san-sebastiano/basilica',
      'san-sebastiano/bell-chamber',
      'san-sebastiano/staircase',
    ]);
    // Riferiti al monumento: stesso ancoraggio e stesso azimut.
    expect(pois('piazza-del-popolo')[1]).toEqual({
      id: 'san-sebastiano/bell-chamber',
      anchor: popolo?.anchor,
      headingDeg: popolo?.headingDeg,
      offset: [0, 33, 0],
    });
    expect(pois('corso-vittorio-emanuele')).toEqual([]);
    expect(pois('piazza-san-paolo').map((poi) => poi.id)).toContain('san-paolo/bell-chamber');
  });

  it('anchors a POI on the map at its own point, raised above the ground (M4.5)', () => {
    const [first] = PLACES;
    if (first === undefined) throw new Error('No places');
    const lookout = {
      ...first,
      pois: [
        {
          id: 'lookout',
          kind: 'viewpoint' as const,
          position: {
            frame: 'map' as const,
            point: {
              easting: manifest.origin.easting + 10,
              northing: manifest.origin.northing + 20,
            },
            heightAboveGround: 4,
          },
        },
      ],
    };
    const [poi] = worldZones(manifest, '/', [lookout]).flatMap((z) => z.pois ?? []);
    expect(poi).toEqual({
      id: `${first.slug}/lookout`,
      anchor: [expect.closeTo(10), expect.closeTo(-20)],
      headingDeg: 0,
      offset: [0, 4, 0],
    });
  });

  it('rejects a place in a zone the manifest does not have', () => {
    const [first] = PLACES;
    if (first === undefined) throw new Error('No places');
    expect(() => worldZones(manifest, '/', [{ ...first, zone: 'altrove' }])).toThrow(
      `Place "${first.slug}" is in zone "altrove", not in the world manifest`,
    );
  });

  it('respects the base URL of the site', () => {
    expect(worldZones(manifest, '/preview/')[0]?.layers[0]?.url).toMatch(
      /^\/preview\/world\/terrain\//,
    );
  });
});

describe('the model manifest of the build (M4.4)', () => {
  it('lists the test pillar, the only model so far, with its address', () => {
    expect(Object.keys(assetManifest.models)).toEqual(['test-pillar']);
    const sha256 = assetManifest.models['test-pillar']?.sha256 ?? '';
    expect(modelUrl('test-pillar', assetManifest, '/preview/')).toBe(
      `/preview/models/test-pillar.glb?v=${sha256.slice(0, 16)}`,
    );
    expect(modelUrl('san-sebastiano', assetManifest, '/')).toBeUndefined();
  });
});

describe('PLACES', () => {
  it('reads every place of the content, valid, in the order of the route', () => {
    expect(PLACES.map((place) => place.slug)).toEqual([
      'san-sebastiano',
      'corso-vittorio-emanuele',
      'san-paolo',
    ]);
    for (const place of PLACES) expect(PlaceSchema.safeParse(place).success).toBe(true);
  });
});

describe('the real world (manifest and GLB files)', () => {
  it('puts the north of Palazzolo towards -Z (ADR-0003)', () => {
    // Piazza San Paolo sta circa 300 m a nord di Piazza del Popolo, il Corso a ovest.
    const popolo = centre(zone('piazza-del-popolo'));
    expect(centre(zone('piazza-san-paolo')).z).toBeLessThan(popolo.z - 250);
    expect(centre(zone('corso-vittorio-emanuele')).x).toBeLessThan(popolo.x);
  });

  it.each(manifest.zones.map((z) => [z.id, z] as const))(
    'loads %s with the engine loader, as the manifest describes it',
    async (_id, z) => {
      const mesh = onlyMesh(await loadTerrain(z));
      const { geometry } = mesh;

      expect(geometry.index?.count).toBe(z.layers.terrain.triangles * 3);
      expect(geometry.getAttribute('normal')).toBeDefined();
      // Le extras della pipeline arrivano in userData: i primi triangoli sono la superficie.
      const extras = mesh.userData as { surfaceTriangles?: number; surfaceVertices?: number };
      expect(extras.surfaceTriangles).toBeGreaterThan(0);
      expect(extras.surfaceTriangles).toBeLessThan(z.layers.terrain.triangles);

      // La scatola del manifest contiene terreno, edifici e strade (arrotondata al centimetro
      // verso l'esterno), e non di più.
      const box = new Box3().setFromObject(mesh);
      for (const layer of [z.layers.buildings, z.layers.roads]) {
        if (layer !== undefined) box.union(new Box3().setFromObject(await loadGlb(layer.file)));
      }
      const declared = new Box3(new Vector3(...z.bounds.min), new Vector3(...z.bounds.max));
      expect(declared.containsBox(box)).toBe(true);
      expect(box.min.distanceTo(declared.min)).toBeLessThan(0.02);
      expect(box.max.distanceTo(declared.max)).toBeLessThan(0.02);
    },
  );

  it.each(manifest.zones.map((z) => [z.id, z] as const))(
    'loads the buildings of %s with the building index on every vertex (M3.3.2)',
    async (_id, z) => {
      const layer = z.layers.buildings;
      if (layer === undefined) throw new Error(`No buildings in ${z.id}`);
      const mesh = onlyMesh(await loadGlb(layer.file));
      const { geometry } = mesh;
      expect(geometry.index?.count).toBe(layer.triangles * 3);

      // GLTFLoader porta gli attributi dell'applicazione in minuscolo: `_BUILDING_ID` diventa
      // `_building_id`. Ogni valore è un indice valido nell'elenco degli id OSM in userData.
      const ids = geometry.getAttribute('_building_id');
      expect(ids.count).toBe(geometry.getAttribute('position').count);
      const { buildingIds } = mesh.userData as { buildingIds: string[] };
      expect(buildingIds.length).toBeGreaterThan(0);
      const seen = new Set<number>();
      for (let index = 0; index < ids.count; index += 1) seen.add(ids.getX(index));
      expect([...seen].sort((a, b) => a - b)).toEqual(buildingIds.map((_, index) => index));
      expect(buildingIds.every((id) => /^(way|relation)\/\d+$/.test(id))).toBe(true);
      // Gli edifici sostituiti da un monumento non ci sono: c'è il segnaposto (M4.3).
      const replaced = PLACES.flatMap((place) => place.monument?.osm ?? []);
      expect(replaced).toHaveLength(2);
      expect(buildingIds.filter((id) => replaced.includes(id))).toEqual([]);
    },
  );

  it.each(manifest.zones.map((z) => [z.id, z] as const))(
    'loads the roads of %s as one mesh coloured per vertex (M3.5)',
    async (_id, z) => {
      const layer = z.layers.roads;
      if (layer === undefined) throw new Error(`No roads in ${z.id}`);
      const mesh = onlyMesh(await loadGlb(layer.file));
      expect(mesh.geometry.index?.count).toBe(layer.triangles * 3);
      // `COLOR_0` diventa l'attributo `color`, e GLTFLoader accende i colori per vertice del
      // materiale: i generi di strada (carreggiata, pedonale, sentiero) in una draw call.
      expect(mesh.geometry.getAttribute('color').itemSize).toBe(4);
      expect((mesh.material as { vertexColors: boolean }).vertexColors).toBe(true);
    },
  );

  it('decodes the compressed buildings into centimetre integers with a scale (M3.4)', async () => {
    const layer = zone('piazza-del-popolo').layers.buildings;
    if (layer === undefined) throw new Error('No buildings');
    const mesh = onlyMesh(await loadGlb(layer.file));
    // Interi a 16 bit sulla GPU: la scala del nodo (il passo di 1 cm) li riporta in metri.
    expect(mesh.geometry.getAttribute('position').array).toBeInstanceOf(Uint16Array);
    expect(mesh.scale.toArray()).toEqual([0.01, 0.01, 0.01]);
    // Normali int8 "normalizzate": Three.js le legge già divise per 127.
    const normals = mesh.geometry.getAttribute('normal');
    expect(normals.normalized).toBe(true);
    for (let index = 0; index < normals.count; index += 1) {
      const length = Math.hypot(normals.getX(index), normals.getY(index), normals.getZ(index));
      expect(length).toBeCloseTo(1, 1);
    }
  });

  it('gives the surface normals an upward direction', async () => {
    const z = zone('piazza-del-popolo');
    const mesh = onlyMesh(await loadTerrain(z));
    const normals = mesh.geometry.getAttribute('normal');
    const surfaceVertices = (mesh.userData as { surfaceVertices: number }).surfaceVertices;
    for (let index = 0; index < surfaceVertices; index += 1) {
      expect(normals.getY(index)).toBeGreaterThan(0.5);
    }
  });
});

function expectWithinConstraints(setup: CameraSetup, views: Record<string, CameraSetup['view']>) {
  const { minDistance, maxDistance, maxPolarAngleDeg, bounds } = setup.constraints;
  for (const [name, view] of Object.entries(views)) {
    const position = new Vector3(...view.position);
    const target = new Vector3(...view.target);
    const offset = position.clone().sub(target);
    const polarDeg = (Math.acos(offset.y / offset.length()) * 180) / Math.PI;
    expect(offset.length(), name).toBeGreaterThanOrEqual(minDistance);
    expect(offset.length(), name).toBeLessThanOrEqual(maxDistance);
    expect(polarDeg, name).toBeLessThanOrEqual(maxPolarAngleDeg);
    expect(target.distanceTo(new Vector3(...bounds.center)), name).toBeLessThanOrEqual(
      bounds.radius,
    );
  }
}

describe('world camera', () => {
  it('keeps every bookmark within the navigation constraints', () => {
    expectWithinConstraints(WORLD_CAMERA, WORLD_BOOKMARKS);
  });

  it('frames all the zones from above in the overview', () => {
    const { position, target } = WORLD_BOOKMARKS.overview;
    for (const z of manifest.zones) {
      // Ogni zona è a meno di metà della distanza della camera dal bersaglio: entra
      // nell'inquadratura con il campo visivo verticale di 50°.
      const distance = new Vector3(...position).distanceTo(new Vector3(...target));
      expect(centre(z).distanceTo(new Vector3(...target))).toBeLessThan(distance / 2);
    }
  });

  it('looks from Piazza del Popolo to Piazza San Paolo in the north bookmark', () => {
    const { position, target } = WORLD_BOOKMARKS.north;
    const sanPaolo = plannedCentre('piazza-san-paolo');
    expect(target[0]).toBeCloseTo(sanPaolo.x, -1);
    expect(target[2]).toBeCloseTo(sanPaolo.z, -1);
    expect(position[2]).toBeGreaterThan(plannedCentre('piazza-del-popolo').z);
  });
});

describe('zone streaming in the real world', () => {
  it('has a hysteresis band between the load and unload radius', () => {
    expect(WORLD_STREAMING.unloadRadius).toBeGreaterThan(WORLD_STREAMING.loadRadius);
  });

  it.each(Object.entries(WORLD_BOOKMARKS))(
    'loads every zone from the %s bookmark, so no view starts incomplete',
    (_name, view) => {
      const [x, y, z] = view.position;
      for (const { id, bounds } of manifest.zones) {
        expect(distanceToBox({ x, y, z }, bounds), id).toBeLessThan(WORLD_STREAMING.loadRadius);
      }
    },
  );
});

describe('exploreScene', () => {
  it('shows the real world by default, with the environment and the terrain', () => {
    const scene = exploreScene('world', '/');
    expect(scene.camera).toBe(WORLD_CAMERA);
    expect(scene.subsystems).toHaveLength(2);
    expect(scene.places.map((place) => place.slug)).toEqual(PLACES.map((place) => place.slug));
  });

  it('keeps the engine test scene available', () => {
    const scene = exploreScene('test', '/');
    expect(scene.bookmarks.north).toBeDefined();
    expect(scene.subsystems).toHaveLength(2);
    // La scena di prova non ha luoghi: niente percorso di visita.
    expect(scene.places).toEqual([]);
  });
});
