// ============================================================================
// Quanto ci sta in una barra: due righe, poi i puntini.
//
// Regola di Carlo: ogni barra — la prima e quelle che si aprono sotto — usa al
// massimo DUE righe. Se i comandi non ci stanno nemmeno in due righe, quelli che
// avanzano finiscono nei puntini, con il numero, e le voci della lista fanno lo
// stesso lavoro del comando che hanno preso il posto.
//
// L'unità è il singolo comando: le schede della prima barra hanno sostituito i
// gruppi, quindi non si ritira più «un gruppo», si ritira un comando alla volta.
//
// L'ordine è quello visivo, da sinistra a destra; il recesso parte da destra,
// così la barra non si riordina sotto il puntatore. Quello che resta è sempre un
// prefisso dei comandi: si ritira la coda, mai qualcosa in mezzo.
//
// Qui non c'è DOM: la regola si prova da sola (Tests/barre/regola.test.ts). Chi
// misura il documento e riempie la lista è `bar-overflow.ts`, e solo lui.
// ============================================================================

/** Quante righe può occupare una barra. */
export const MAX_BAR_ROWS = 2;

/** Un rettangolo misurato: serve per contare le righe vere, non le altezze. */
export interface Box {
  top: number;
  bottom: number;
}

/**
 * Quante righe occupano questi comandi, nell'ordine in cui stanno in barra.
 *
 * Non si contano le altezze diverse: in una barra i comandi sono centrati in
 * verticale e hanno altezze diverse (un separatore è più basso di un pulsante),
 * quindi la stessa riga ha tanti `top` quanti sono i tipi di comando. Si conta
 * una riga nuova quando un comando comincia sotto il fondo della riga in corso.
 * Contare le altezze faceva credere al meccanismo che una riga sola fossero tre,
 * e mandava tutto nei puntini anche con la finestra al massimo (02-12).
 */
export function countRows(boxes: readonly Box[]): number {
  let rows = 0;
  let lineBottom = Number.NEGATIVE_INFINITY;

  for (const box of boxes) {
    if (rows === 0 || box.top >= lineBottom - 1) {
      rows += 1;
      lineBottom = box.bottom;
      continue;
    }
    lineBottom = Math.max(lineBottom, box.bottom);
  }

  return rows;
}

export interface BarItem {
  id: string;
  /** Larghezza naturale dell'elemento, in pixel, come la misura il documento. */
  width: number;
}

export interface BarFitOptions {
  /** Larghezza utile della barra: il contenuto, senza i margini interni. */
  available: number;
  /** Lo spazio fra due comandi, uguale in tutte le righe. */
  gap: number;
  /** Lo spazio che occupa il pulsante dei puntini, quando compare. */
  dotsWidth: number;
  maxRows?: number;
}

export interface BarFitResult {
  /** Le righe occupate dai comandi rimasti: una, due, o una se restano solo i puntini. */
  rows: number;
  /** Gli id che restano in barra, nell'ordine visivo. */
  kept: string[];
  /** Gli id che scendono nei puntini, nell'ordine in cui escono: prima l'ultimo. */
  retreat: string[];
}

/**
 * Quante righe servono per questi comandi, con un eventuale pulsante dei puntini
 * in coda. `null` quando non ci stanno: o servono più righe del massimo, o un
 * comando da solo è più largo della barra.
 */
function rowsNeeded(
  widths: readonly number[],
  available: number,
  gap: number,
  tailWidth: number,
  maxRows: number,
): number | null {
  let cursor: RowCursor = { rows: 1, used: 0, inRow: 0 };

  for (const width of widths) {
    const next = placeWidth(cursor, width, available, gap, maxRows);
    if (next === null) return null;
    cursor = next;
  }

  if (tailWidth > 0) {
    const next = placeWidth(cursor, tailWidth, available, gap, maxRows);
    if (next === null) return null;
    cursor = next;
  }

  return cursor.rows;
}

/** Dove sta il conteggio dopo qualche comando: righe aperte, spazio usato nell'ultima, comandi nell'ultima. */
interface RowCursor {
  rows: number;
  used: number;
  inRow: number;
}

/**
 * Mette un comando nella riga in corso o ne apre una nuova; `null` quando non
 * ci sta: è più largo della barra, o la riga nuova supererebbe il massimo.
 */
function placeWidth(
  cursor: RowCursor,
  width: number,
  available: number,
  gap: number,
  maxRows: number,
): RowCursor | null {
  if (width > available) return null;
  const step = cursor.inRow === 0 ? width : gap + width;
  if (cursor.inRow === 0 || cursor.used + step <= available) {
    return {
      rows: cursor.rows,
      used: cursor.inRow === 0 ? width : cursor.used + step,
      inRow: cursor.inRow + 1,
    };
  }
  const rows = cursor.rows + 1;
  if (rows > maxRows) return null;
  return { rows, used: width, inRow: 1 };
}

/** I comandi che scendono nei puntini, dal primo che esce (l'ultimo della barra). */
function retreatFrom(ids: readonly string[], kept: number): string[] {
  return ids.slice(kept).reverse();
}

/** Tutti i comandi in barra, senza puntini: `null` quando non ci stanno. */
function fitAll(
  widths: readonly number[],
  ids: readonly string[],
  available: number,
  gap: number,
  maxRows: number,
): BarFitResult | null {
  const rows = rowsNeeded(widths, available, gap, 0, maxRows);
  if (rows === null) return null;
  return { rows, kept: [...ids], retreat: [] };
}

/** Quanti comandi restano in barra con i puntini in coda, e in quante righe. */
interface DotsFit {
  kept: number;
  rows: number;
}

/** Servono i puntini: il prefisso più lungo che ci sta con loro, o `null` se nemmeno i puntini ci stanno. */
function fittingPrefix(
  widths: readonly number[],
  available: number,
  gap: number,
  dotsWidth: number,
  maxRows: number,
): DotsFit | null {
  for (let kept = widths.length - 1; kept >= 0; kept -= 1) {
    const rows = rowsNeeded(widths.slice(0, kept), available, gap, dotsWidth, maxRows);
    if (rows !== null) return { kept, rows };
  }
  return null;
}

/** I puntini in coda: il prefisso più lungo che ci sta con loro, o il ripiego con tutti nei puntini. */
function fitWithDots(
  widths: readonly number[],
  ids: readonly string[],
  available: number,
  gap: number,
  dotsWidth: number,
  maxRows: number,
): BarFitResult {
  const fit = fittingPrefix(widths, available, gap, dotsWidth, maxRows);
  if (fit === null) {
    // Nemmeno i puntini da soli ci stanno: restano loro, e si ritira tutto. Il
    // pulsante non sparisce mai, perché è l'unico modo di raggiungere il resto.
    return { rows: 1, kept: [], retreat: retreatFrom(ids, 0) };
  }
  return { rows: fit.rows, kept: ids.slice(0, fit.kept), retreat: retreatFrom(ids, fit.kept) };
}

/**
 * Decide che cosa resta in barra e che cosa scende nei puntini.
 *
 * Ordine delle prove: prima si chiede se tutto ci sta senza puntini, una riga o
 * due; i puntini compaiono solo quando nemmeno due righe bastano. A quel punto si
 * tiene il maggior numero di comandi che ci sta insieme ai puntini, perché la
 * barra deve mostrare il più possibile.
 */
export function fitBar(items: readonly BarItem[], options: BarFitOptions): BarFitResult {
  const { available, gap, dotsWidth, maxRows = MAX_BAR_ROWS } = options;
  const widths = items.map((item) => item.width);
  const ids = items.map((item) => item.id);
  return (
    fitAll(widths, ids, available, gap, maxRows) ??
    fitWithDots(widths, ids, available, gap, dotsWidth, maxRows)
  );
}