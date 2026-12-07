import {
  Color,
  DataTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  Fog,
  Group,
  HemisphereLight,
  LinearFilter,
  SRGBColorSpace,
} from 'three';

import type { EngineContext, SubsystemFactory } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';
import { skyDirection } from '../geo/coordinates.ts';

/**
 * Ambiente della scena: luci, cielo e nebbia (M2.4.1, M5.2).
 *
 * Separato dai contenuti (scena di prova, terreno, edifici) perché la luce è una sola per
 * tutto il mondo: ogni layer aggiunge geometrie, l'ambiente le illumina.
 *
 * Il motore offre il meccanismo; i valori (ora del giorno, colori, distanze della nebbia) li
 * sceglie l'app secondo la guida di stile (docs/art-direction.md, ADR-0021): il sole di un
 * altro luogo o di un'altra ora è un altro `EnvironmentSettings`, non un'altra versione del
 * motore.
 */

/** Colore sRGB `#rrggbb`, come in un selettore di colore. */
type Hex = string;

export interface EnvironmentSettings {
  /**
   * Il sole: luce direzionale. La posizione si dà come la danno gli astronomi, azimut (gradi
   * da nord, senso orario) ed elevazione (gradi sopra l'orizzonte).
   */
  readonly sun: {
    readonly azimuthDeg: number;
    readonly elevationDeg: number;
    readonly color: Hex;
    readonly intensity: number;
  };
  /** Luce diffusa del cielo, con il rimbalzo caldo del suolo: riempie le ombre. */
  readonly skyLight: {
    readonly skyColor: Hex;
    readonly groundColor: Hex;
    readonly intensity: number;
  };
  /**
   * Lo sfondo: dallo zenit all'orizzonte un gradiente; sotto l'orizzonte il colore
   * dell'orizzonte, che è anche quello della nebbia.
   */
  readonly sky: {
    readonly zenithColor: Hex;
    readonly horizonColor: Hex;
  };
  /**
   * Nebbia lineare, in metri di profondità dalla camera: nessun effetto prima di `near`,
   * colore pieno dell'orizzonte da `far` in poi. Assente = nessuna nebbia.
   */
  readonly fog?: { readonly near: number; readonly far: number } | undefined;
}

/** Distanza del sole dal suo bersaglio: per una luce direzionale conta solo la direzione. */
const SUN_DISTANCE_M = 100;

/** Le luci dell'ambiente in un gruppo, da aggiungere e togliere in un colpo solo. */
export function buildLights(settings: EnvironmentSettings): Group {
  const lights = new Group();
  lights.name = 'environment-lights';

  // Luci. Vedi docs/glossary-3d.md#luci.
  // Emisferica: luce diffusa che arriva dal cielo e rimbalza dal suolo; non ha direzione né
  // ombre ed è quasi gratuita: impedisce che le facce in ombra siano nere. È lei a rendere
  // leggibile una facciata che il sole non raggiunge.
  const { skyColor, groundColor, intensity } = settings.skyLight;
  const skyLight = new HemisphereLight(skyColor, groundColor, intensity);

  // Direzionale: il sole, con raggi paralleli. Conta solo la direzione, dalla `position` verso
  // il bersaglio (l'origine, valore predefinito di Three.js).
  const { azimuthDeg, elevationDeg, color } = settings.sun;
  const sun = new DirectionalLight(color, settings.sun.intensity);
  sun.name = 'sun';
  const [x, y, z] = skyDirection(azimuthDeg, elevationDeg);
  sun.position.set(x * SUN_DISTANCE_M, y * SUN_DISTANCE_M, z * SUN_DISTANCE_M);

  lights.add(skyLight, sun);
  return lights;
}

/**
 * Righe della texture del cielo: una ogni 2,8° di elevazione, interpolate dalla GPU. Three.js la
 * converte una volta in una cube map (sei facce quadrate, una per direzione) con il lato pari
 * all'altezza della texture: con 64 righe sono 6 × 64 × 64 pixel, circa 100 KB sulla GPU,
 * liberati con la texture.
 */
const SKY_ROWS = 64;

/** Seno dell'elevazione a cui il cielo raggiunge il colore dello zenit (circa 45°). */
const SKY_FULL_AT = 0.7;

/** 0 sotto lo 0, 1 sopra l'1, in mezzo una curva a S con pendenza nulla agli estremi. */
function smoothstep(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * Lo sfondo come texture **equirettangolare** (la proiezione dei planisferi: longitudine in
 * orizzontale, latitudine in verticale). Three.js la usa come sfondo in ogni direzione in cui
 * guarda la camera, quindi il gradiente segue l'inclinazione della vista: guardando in basso,
 * dietro al terreno c'è la foschia dell'orizzonte, non il cielo azzurro. Il colore dipende solo
 * dall'elevazione, quindi bastano due colonne. Disegnata in codice: nessun file da scaricare.
 * docs/glossary-3d.md#cielo-e-nebbia.
 */
export function skyTexture(sky: EnvironmentSettings['sky']): DataTexture {
  const zenith = new Color(sky.zenithColor);
  const horizon = new Color(sky.horizonColor);
  const width = 2;
  const data = new Uint8Array(width * SKY_ROWS * 4);
  const mixed = new Color();
  for (let row = 0; row < SKY_ROWS; row += 1) {
    // Riga 0 = in basso (−90°), l'ultima = allo zenit (+90°): l'origine delle UV è in basso.
    const elevation = ((row + 0.5) / SKY_ROWS - 0.5) * Math.PI;
    // Foschia vicino all'orizzonte, come nel cielo vero, dove lo strato d'aria attraversato è
    // più spesso; azzurro pieno da circa 45° in su. La curva (smoothstep) parte piatta: un
    // cambio di pendenza brusco sull'orizzonte si vedrebbe come una riga nel cielo.
    const t = smoothstep(Math.sin(elevation) / SKY_FULL_AT);
    // Interpolazione in spazio lineare (`Color` lavora lì), poi di nuovo sRGB per i byte.
    mixed.lerpColors(horizon, zenith, t);
    const { r, g, b } = mixed.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
    for (let column = 0; column < width; column += 1) {
      const offset = (row * width + column) * 4;
      data[offset] = Math.round(r * 255);
      data[offset + 1] = Math.round(g * 255);
      data[offset + 2] = Math.round(b * 255);
      data[offset + 3] = 255;
    }
  }
  const texture = new DataTexture(data, width, SKY_ROWS);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = SRGBColorSpace;
  // Un gradiente non ha dettagli da filtrare a distanza: niente mipmap, interpolazione lineare
  // fra le righe (docs/glossary-3d.md#texture-e-mipmap).
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

class EnvironmentSubsystem implements Subsystem {
  readonly name = 'environment';
  private readonly context: EngineContext;
  private readonly settings: EnvironmentSettings;
  private lights: Group | undefined;
  private sky: DataTexture | undefined;

  constructor(context: EngineContext, settings: EnvironmentSettings) {
    this.context = context;
    this.settings = settings;
  }

  init(): void {
    const { scene } = this.context;
    this.lights = buildLights(this.settings);
    scene.add(this.lights);
    this.sky = skyTexture(this.settings.sky);
    scene.background = this.sky;
    // Nebbia: ogni materiale sfuma verso il colore dell'orizzonte con la profondità. Con lo
    // stesso colore sotto l'orizzonte, il terreno lontano e i bordi delle zone si perdono nella
    // foschia invece di staccarsi sul cielo. docs/glossary-3d.md#cielo-e-nebbia.
    const { fog } = this.settings;
    scene.fog =
      fog === undefined ? null : new Fog(this.settings.sky.horizonColor, fog.near, fog.far);
    this.context.invalidate();
  }

  dispose(): void {
    // Le luci non hanno risorse GPU proprie (sono solo parametri degli shader): basta toglierle.
    // La texture del cielo sì: va liberata (docs/glossary-3d.md#dispose).
    this.lights?.removeFromParent();
    this.lights = undefined;
    this.sky?.dispose();
    this.sky = undefined;
    this.context.scene.background = null;
    this.context.scene.fog = null;
  }
}

/** Da passare all'Engine insieme al mondo: `subsystems: [environment(settings), zoneManager(…)]`. */
export function environment(settings: EnvironmentSettings): SubsystemFactory {
  return (context) => new EnvironmentSubsystem(context, settings);
}
