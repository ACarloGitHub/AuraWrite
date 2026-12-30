// ============================================================================
// Quali righe stanno aperte, in che ordine si vedono, e chi esce.
//
// Regola di Carlo: sotto la barra principale si vedono al massimo TRE righe, qualunque
// altezza abbiano. Quando ne arriva una quarta esce la più vecchia della sua categoria; se
// nella sua categoria non c'è un'altra riga visibile, esce la più vecchia in assoluto.
// La riga che arriva PRENDE IL POSTO di quella che esce.
//
// Le righe uscite restano in memoria, con il posto che avevano: chiudendone una rientra
// l'ultima uscita, al suo posto, con l'età del rientro; cliccando l'icona di una riga uscita
// quella rientra al posto che aveva. Una riga riaperta dopo essere stata chiusa entra in
// fondo e la sua età riparte.
//
// L'ordine di vista è una lista, non l'ordine del markup: è `place`. L'età è quella
// dell'apertura, e aprire una riga già aperta non la ringiovanisce.
//
// Qui non c'è DOM: la regola si prova da sola (Tests/righe/regola.test.ts). Chi scrive nel
// documento è `secondary-bar.ts`, e solo lui.
// ============================================================================

export type RowCategory = "ricerca" | "insert" | "format";

export interface RowDefinition {
  id: string;
  category: RowCategory;
}

export interface RowStack {
  /** Apre una riga: nuova in fondo, uscita al posto che aveva. Se era visibile, niente. */
  open(id: string): void;
  /** Chiude una riga. Se c'erano righe uscite, rientra l'ultima uscita, al suo posto. */
  close(id: string): void;
  /** Spegne una riga senza far rientrare nessuno: è la riga che si spegne da sola. */
  hide(id: string): void;
  /** Apre una riga chiusa, chiude una riga aperta. */
  toggle(id: string): void;
  isOpen(id: string): boolean;
  /** Le righe visibili, dall'alto in basso: questo è l'ordine in cui si vedono. */
  visible(): string[];
  /** Le righe aperte ma uscite, dall'ultima uscita alla prima. */
  hidden(): string[];
}

interface EvictedRow {
  id: string;
  index: number;
}

/** Quante righe si vedono insieme sotto la barra principale. */
export const MAX_VISIBLE_ROWS = 3;

function oldestAmong(ids: readonly string[], ages: ReadonlyMap<string, number>): string | null {
  return ids.reduce<string | null>((best, id) => {
    if (best === null) return id;
    return (ages.get(id) ?? 0) < (ages.get(best) ?? 0) ? id : best;
  }, null);
}

function evictionVictim(
  place: readonly string[],
  arrival: string,
  category: ReadonlyMap<string, RowCategory>,
  ages: ReadonlyMap<string, number>
): string | null {
  const others = place.filter((id) => id !== arrival);
  const sameCategory = others.filter((id) => category.get(id) === category.get(arrival));
  return oldestAmong(sameCategory.length > 0 ? sameCategory : others, ages);
}

function removeVisible(place: string[], id: string): void {
  const index = place.indexOf(id);
  if (index >= 0) place.splice(index, 1);
}

function placeAt(place: string[], id: string, index: number): void {
  place.splice(Math.min(index, place.length), 0, id);
}

function hiddenIds(evicted: readonly EvictedRow[]): string[] {
  return evicted.map((entry) => entry.id).reverse();
}

function evictRow(place: string[], evicted: EvictedRow[], victim: string): number {
  const victimIndex = place.indexOf(victim);
  place.splice(victimIndex, 1);
  evicted.push({ id: victim, index: victimIndex });
  return victimIndex;
}

function forgetEvicted(evicted: EvictedRow[], id: string): void {
  const index = evicted.findIndex((entry) => entry.id === id);
  if (index >= 0) evicted.splice(index, 1);
}

function restoreLastEvicted(
  evicted: EvictedRow[],
  place: string[],
  ages: Map<string, number>,
  nextAge: number
): boolean {
  const back = evicted.pop();
  if (back === undefined) return false;
  ages.set(back.id, nextAge);
  placeAt(place, back.id, back.index);
  return true;
}

export function createRowStack(rows: readonly RowDefinition[]): RowStack {
  const category = new Map(rows.map((row) => [row.id, row.category]));
  /** Età di apertura: assente = chiusa. Più alto = aperta più di recente. */
  const age = new Map<string, number>();
  /** L'ordine di vista, dall'alto in basso. */
  const place: string[] = [];
  /** Le righe uscite, in ordine di uscita, con il posto che avevano. */
  const evicted: EvictedRow[] = [];
  let clock = 0;

  const isOpen = (id: string): boolean => age.has(id);

  const isVisible = (id: string): boolean => place.includes(id);

  const visible = (): string[] => [...place];

  const hidden = (): string[] => hiddenIds(evicted);

  /** Fa posto a una riga appena arrivata: esce la vittima e l'arrivata ne prende il posto. */
  const makeRoom = (arrival: string): void => {
    if (place.length <= MAX_VISIBLE_ROWS) return;
    const victim = evictionVictim(place, arrival, category, age);
    if (victim === null) return;

    const arrivalIndex = place.indexOf(arrival);
    const victimIndex = evictRow(place, evicted, victim);

    const target = arrivalIndex < victimIndex ? victimIndex - 1 : victimIndex;
    removeVisible(place, arrival);
    placeAt(place, arrival, target);
  };

  const open = (id: string): void => {
    if (!category.has(id)) return;
    if (isOpen(id)) {
      const entry = evicted.find((item) => item.id === id);
      if (!entry) return;
      forgetEvicted(evicted, id);
      placeAt(place, id, entry.index);
      makeRoom(id);
      return;
    }
    age.set(id, ++clock);
    place.push(id);
    makeRoom(id);
  };

  const close = (id: string): void => {
    if (!isOpen(id)) return;
    age.delete(id);
    if (!isVisible(id)) {
      forgetEvicted(evicted, id);
      return;
    }
    removeVisible(place, id);
    const nextAge = clock + 1;
    if (restoreLastEvicted(evicted, place, age, nextAge)) clock = nextAge;
  };

  const hide = (id: string): void => {
    if (!isOpen(id)) return;
    age.delete(id);
    forgetEvicted(evicted, id);
    removeVisible(place, id);
  };

  const toggle = (id: string): void => {
    if (isOpen(id)) close(id);
    else open(id);
  };

  return { open, close, hide, toggle, isOpen, visible, hidden };
}