import type { FrameScheduler } from './RenderLoop.ts';

/**
 * Avvolge uno scheduler in modo che ogni frame riceva sempre lo stesso istante (0 ms):
 * il `RenderLoop` calcola quindi `dt = 0` a ogni frame e il "tempo" della scena non avanza.
 *
 * Serve alla modalità deterministica dei test (`deterministic: true` nell'`Engine`): un
 * test visivo deve produrre lo stesso screenshot in ogni esecuzione, e un'animazione che
 * dipende dal tempo reale (nuvole, acqua, una transizione di camera) lo renderebbe
 * diverso a seconda di quando viene scattato. I frame continuano ad arrivare: cambia solo
 * l'orologio che vedono.
 */
export function frozenTimeScheduler(inner: FrameScheduler): FrameScheduler {
  return {
    request: (callback) =>
      inner.request(() => {
        callback(0);
      }),
    cancel: (handle) => {
      inner.cancel(handle);
    },
  };
}
