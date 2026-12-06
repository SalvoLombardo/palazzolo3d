import { Color, DirectionalLight, Group, HemisphereLight } from 'three';

import type { EngineContext, SubsystemFactory } from '../core/Engine.ts';
import type { Subsystem } from '../core/Subsystem.ts';

/**
 * Ambiente della scena: colore del cielo e luci (M2.4.1).
 *
 * Separato dai contenuti (scena di prova, terreno, edifici) perché la luce è una sola per
 * tutto il mondo: ogni layer aggiunge geometrie, l'ambiente le illumina. Prima stava dentro
 * la scena di prova; con il terreno vero lo usano entrambe.
 */

/** Colore del cielo dietro la scena. */
export const SKY_COLOR = '#bcd4e6';

/** Le luci dell'ambiente in un gruppo, da aggiungere e togliere in un colpo solo. */
export function buildLights(): Group {
  const lights = new Group();
  lights.name = 'environment-lights';

  // Luci. Vedi docs/glossary-3d.md#luci.
  // Emisferica: luce diffusa che arriva dal cielo (azzurra) e rimbalza dal suolo (calda);
  // non ha direzione né ombre ed è quasi gratuita: impedisce che le facce in ombra siano nere.
  const skyLight = new HemisphereLight('#dfeaf5', '#8c7b5a', 1.6);

  // Direzionale: il sole, con raggi paralleli. Conta solo la direzione, da `position` verso
  // il bersaglio (l'origine): qui da sud-ovest (+Z è Sud, −X è Ovest) e alto sull'orizzonte.
  // Una luce radente rivela meglio il rilievo del terreno di una luce dall'alto.
  // Le ombre arriveranno con la configurazione per livello di qualità (M5).
  const sun = new DirectionalLight('#fff4e0', 2.4);
  sun.position.set(-40, 70, 35);

  lights.add(skyLight, sun);
  return lights;
}

class EnvironmentSubsystem implements Subsystem {
  readonly name = 'environment';
  private readonly context: EngineContext;
  private lights: Group | undefined;

  constructor(context: EngineContext) {
    this.context = context;
  }

  init(): void {
    this.lights = buildLights();
    this.context.scene.add(this.lights);
    this.context.scene.background = new Color(SKY_COLOR);
    this.context.invalidate();
  }

  dispose(): void {
    // Le luci non hanno risorse GPU proprie (sono solo parametri degli shader): basta toglierle.
    this.lights?.removeFromParent();
    this.lights = undefined;
    this.context.scene.background = null;
  }
}

/** Da passare all'Engine insieme ai layer: `subsystems: [environment(), terrainLayer(…)]`. */
export function environment(): SubsystemFactory {
  return (context) => new EnvironmentSubsystem(context);
}
