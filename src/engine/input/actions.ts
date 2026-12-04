/**
 * Azioni della camera indipendenti dal dispositivo che le produce.
 *
 * Tastiera, pulsanti dell'interfaccia e (in futuro) comandi vocali o gamepad si traducono
 * tutti in queste poche azioni, eseguite dal motore con le stesse regole e gli stessi
 * limiti. È lo stesso principio di un'API che separa il "cosa" (il comando) dal "come"
 * arriva (HTTP, coda, CLI). I gesti di mouse e touch restano gestiti direttamente da
 * `OrbitControls` (ADR-0007), che li interpreta già in modo continuo e fluido.
 */
export type CameraAction =
  /** Ruotare attorno al bersaglio: a sinistra/destra (azimut) o in alto/basso (inclinazione). */
  | { readonly type: 'orbit'; readonly direction: 'left' | 'right' | 'up' | 'down' }
  /** Spostarsi parallelamente al suolo, rispetto a dove guarda la camera. */
  | { readonly type: 'pan'; readonly direction: 'left' | 'right' | 'forward' | 'backward' }
  /** Avvicinarsi o allontanarsi dal bersaglio. */
  | { readonly type: 'zoom'; readonly direction: 'in' | 'out' };
