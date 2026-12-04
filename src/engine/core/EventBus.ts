/**
 * Bus di eventi tipizzato: i sottosistemi e l'applicazione comunicano senza conoscersi
 * (la camera non importa il pannello dei POI, emette `poi:selected` e chi è interessato
 * ascolta). È un publish/subscribe in-process, come un piccolo broker di messaggi.
 *
 * La mappa `Events` associa a ogni nome di evento il tipo del suo payload, così il
 * compilatore verifica sia chi emette sia chi ascolta:
 *
 *   interface ViewerEvents { 'poi:selected': { poiId: string }; ready: undefined }
 *   const bus = new EventBus<ViewerEvents>();
 *   bus.on('poi:selected', ({ poiId }) => …);   // poiId è string
 *   bus.emit('ready');                          // nessun payload
 *
 * Ogni `on` restituisce la funzione per annullare l'iscrizione: chi si iscrive la
 * conserva e la chiama nel proprio `dispose()`, altrimenti il listener (e tutto ciò che
 * la sua closure tiene in vita) resta in memoria.
 */
export type Listener<Payload> = (payload: Payload) => void;

/** Argomenti di `emit`: nessuno se il payload è `undefined`, altrimenti il payload. */
type EmitArgs<Payload> = [Payload] extends [undefined] ? [] : [payload: Payload];

export class EventBus<Events extends object> {
  private readonly listeners = new Map<keyof Events, Set<Listener<never>>>();

  on<Type extends keyof Events>(type: Type, listener: Listener<Events[Type]>): () => void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
    return () => {
      this.off(type, listener);
    };
  }

  /** Come `on`, ma il listener viene rimosso dopo la prima chiamata. */
  once<Type extends keyof Events>(type: Type, listener: Listener<Events[Type]>): () => void {
    const unsubscribe = this.on(type, (payload) => {
      unsubscribe();
      listener(payload);
    });
    return unsubscribe;
  }

  off<Type extends keyof Events>(type: Type, listener: Listener<Events[Type]>): void {
    const set = this.listeners.get(type);
    if (set === undefined) return;
    set.delete(listener);
    // Niente insiemi vuoti lasciati nella mappa: così `listenerCount()` torna a zero e i
    // test possono verificare che non restino iscrizioni dimenticate.
    if (set.size === 0) this.listeners.delete(type);
  }

  /**
   * Notifica i listener nell'ordine di iscrizione. Semantica uguale a quella del DOM:
   * chi si iscrive durante l'emissione verrà chiamato dalla prossima, chi viene rimosso
   * durante l'emissione non viene più chiamato. Se un listener lancia un errore gli altri
   * vengono comunque chiamati; l'errore viene rilanciato alla fine.
   */
  emit<Type extends keyof Events>(type: Type, ...args: EmitArgs<Events[Type]>): void {
    const set = this.listeners.get(type) as Set<Listener<Events[Type]>> | undefined;
    if (set === undefined) return;
    // Per gli eventi senza payload `args` è vuoto e il listener riceve `undefined`.
    const [payload] = args as [Events[Type]];

    const errors: unknown[] = [];
    for (const listener of [...set]) {
      if (!set.has(listener)) continue;
      try {
        listener(payload);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, `Listeners of "${String(type)}" failed`);
    }
  }

  /** Numero di listener per un evento o, senza argomenti, in totale. */
  listenerCount(type?: keyof Events): number {
    if (type !== undefined) return this.listeners.get(type)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  /** Rimuove tutti i listener (usato dal `dispose()` dell'Engine). */
  clear(): void {
    this.listeners.clear();
  }
}
