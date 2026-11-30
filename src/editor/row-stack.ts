// ============================================================================
// Quali righe stanno aperte, e quante se ne vedono.
//
// Regola di Carlo: sotto la barra principale si vedono al massimo TRE righe, qualunque
// altezza abbiano. Quando ne arriva una quarta esce la più vecchia della sua categoria;
// se nella sua categoria non c'è un'altra riga aperta, esce la più vecchia in assoluto.
// Le righe uscite restano in memoria: chiudendone una rientra l'ultima uscita, con l'età
// del rientro. Una riga riaperta torna al posto che aveva — l'ordine in cui le righe sono
// dichiarate — e la sua età riparte.
//
// L'età è quella dell'apertura: aprire una riga già aperta non la ringiovanisce.
//
// Qui non c'è DOM: la regola si prova da sola (Tests/righe/regola.test.ts). Chi scrive
// nel documento è `secondary-bar.ts`, e solo lui.
// ============================================================================

export type RowCategory = "ricerca" | "insert" | "format";

export interface RowDefinition {
  id: string;
  category: RowCategory;
}

export interface RowStack {
  /** Apre una riga. Se era già aperta non cambia niente; se era uscita, rientra. */
  open(id: string): void;
  /** Chiude una riga. Se c'erano righe uscite, rientra l'ultima uscita. */
  close(id: string): void;
  /**
   * Chiude una riga senza far rientrare nessuno: è il caso di una riga che si spegne da
   * sola perché non ha più niente da mostrare (l'ispettore senza selezione), non di un
   * gesto dell'utente.
   */
  hide(id: string): void;
  /** Apre una riga chiusa, chiude una riga aperta. */
  toggle(id: string): void;
  isOpen(id: string): boolean;
  /** Le righe aperte e visibili, nell'ordine in cui sono dichiarate. */
  visible(): string[];
  /** Le righe aperte ma uscite, dall'ultima uscita alla prima. */
  hidden(): string[];
}

/** Quante righe si vedono insieme sotto la barra principale. */
export const MAX_VISIBLE_ROWS = 3;

export function createRowStack(rows: readonly RowDefinition[]): RowStack {
  const order = rows.map((row) => row.id);
  const category = new Map(rows.map((row) => [row.id, row.category]));
  /** Età di apertura: 0 = chiusa. Più alto = aperta più di recente. */
  const age = new Map<string, number>();
  /** Le righe aperte e uscite, in ordine di uscita: l'ultima è quella che rientra. */
  const evicted: string[] = [];
  let clock = 0;

  const isOpen = (id: string): boolean => (age.get(id) ?? 0) > 0;

  const isVisible = (id: string): boolean => isOpen(id) && !evicted.includes(id);

  const visible = (): string[] => order.filter(isVisible);

  const hidden = (): string[] => [...evicted].reverse();

  const oldest = (ids: readonly string[]): string | null =>
    ids.reduce<string | null>((best, id) => {
      if (best === null) return id;
      return (age.get(id) ?? 0) < (age.get(best) ?? 0) ? id : best;
    }, null);

  /** Fa posto a una riga appena aperta, se le visibili sono troppe. */
  const makeRoom = (arrival: string): void => {
    const shown = visible();
    if (shown.length <= MAX_VISIBLE_ROWS) return;
    const others = shown.filter((id) => id !== arrival);
    const sameCategory = others.filter((id) => category.get(id) === category.get(arrival));
    const victim = oldest(sameCategory.length > 0 ? sameCategory : others);
    if (victim !== null) evicted.push(victim);
  };

  const open = (id: string): void => {
    if (!category.has(id)) return;
    if (isOpen(id)) {
      // Rientro di una riga uscita: torna al posto che aveva, con la sua età. Se era
      // già visibile non cambia niente.
      const index = evicted.indexOf(id);
      if (index < 0) return;
      evicted.splice(index, 1);
      makeRoom(id);
      return;
    }
    age.set(id, ++clock);
    makeRoom(id);
  };

  const close = (id: string): void => {
    if (!isOpen(id)) return;
    age.delete(id);
    const index = evicted.indexOf(id);
    if (index >= 0) {
      // Era uscita: chiuderla non libera nessun posto visibile, quindi nessuno rientra.
      evicted.splice(index, 1);
      return;
    }
    // Un posto libero: rientra l'ultima uscita, e conta come appena aperta.
    const back = evicted.pop();
    if (back !== undefined) age.set(back, ++clock);
  };

  const hide = (id: string): void => {
    if (!isOpen(id)) return;
    age.delete(id);
    const index = evicted.indexOf(id);
    if (index >= 0) evicted.splice(index, 1);
  };

  const toggle = (id: string): void => {
    if (isOpen(id)) close(id);
    else open(id);
  };

  return { open, close, hide, toggle, isOpen, visible, hidden };
}