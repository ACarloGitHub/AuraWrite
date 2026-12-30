// ============================================================================
// Il riempimento interno della cella (il margine fra il testo e il bordo).
//
// Sta sulla TABELLA, in centimetri, un valore per lato; `null` è il margine di
// Word, lo stesso che il foglio di stile disegna da sempre: 0,19 cm a destra e a
// sinistra, niente sopra e sotto (108 twip). Il valore viaggia nel file nativo, lo
// disegnano schermo e anteprima (variabili CSS sulla tabella, le stesse per
// entrambi) e Word lo riceve come `w:tblCellMar` in twip.
//
// Tocca QUATTRO posti che devono restare d'accordo — il CSS dell'editor, il foglio
// di stampa, l'esportazione DOCX e la misura dell'impaginazione — ed è per questo
// che è l'ultima voce della famiglia: finché la geometria si muoveva, cambiarla
// qui la faceva litigare con gli altri tre (il tentativo del 02-11 bloccò il
// programma). Il modello è EdenText `tableCellPadding.ts` (letto, non copiato):
// quattro lati in cm, cella che eredita dalla tabella.
// ============================================================================

/** Centimetri per pollice, per passare ai twip di Word (1 cm = 567 twip). */
const TWIPS_PER_CM = 567;

/** Il margine di cella di Word: 0,19 cm a destra e a sinistra. */
export const DEFAULT_CELL_PADDING = { top: 0, right: 0.19, bottom: 0, left: 0.19 } as const;

export interface CellPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type PaddingSide = keyof CellPadding;

export const PADDING_SIDES: PaddingSide[] = ["top", "right", "bottom", "left"];

const MIN_CM = 0;
const MAX_CM = 5;

/** Il nome della variabile CSS per ciascun lato. */
const PADDING_CSS_VAR: Record<PaddingSide, string> = {
  top: "--aw-cell-pad-top",
  right: "--aw-cell-pad-right",
  bottom: "--aw-cell-pad-bottom",
  left: "--aw-cell-pad-left",
};

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Un lato del riempimento in cm: finito, limitato a 0..5, arrotondato a due decimali. */
function paddingCmOf(value: unknown, fallback: number): number {
  const cm = Number(value);
  if (!Number.isFinite(cm)) return fallback;
  return round2(Math.max(MIN_CM, Math.min(MAX_CM, cm)));
}

/** True when the value is a padding object (non-null object; arrays count). */
function isPaddingObject(value: unknown): value is Partial<CellPadding> {
  return !!value && typeof value === "object";
}

/**
 * Il riempimento di una tabella: quello che ha, oppure il margine di Word. Un
 * valore che non è un numero, o fuori misura, non passa: la cella non può
 * diventare più larga del foglio per un numero sbagliato.
 */
export function cellPaddingOf(attrs: Record<string, unknown> | null | undefined): CellPadding {
  const raw = attrs?.cellPadding as Partial<CellPadding> | null | undefined;
  if (!isPaddingObject(raw)) return { ...DEFAULT_CELL_PADDING };
  return {
    top: paddingCmOf(raw.top, DEFAULT_CELL_PADDING.top),
    right: paddingCmOf(raw.right, DEFAULT_CELL_PADDING.right),
    bottom: paddingCmOf(raw.bottom, DEFAULT_CELL_PADDING.bottom),
    left: paddingCmOf(raw.left, DEFAULT_CELL_PADDING.left),
  };
}

/** Il padding come dichiarazioni CSS, da mettere sulla tabella (vista e foglio). */
export function cellPaddingVars(padding: CellPadding): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const side of PADDING_SIDES) {
    vars[PADDING_CSS_VAR[side]] = `${padding[side]}cm`;
  }
  return vars;
}

/** I twip di Word per un lato in cm. */
function twipsOf(cm: number): number {
  return Math.round(cm * TWIPS_PER_CM);
}

/** Il padding nei twip di Word (`w:tblCellMar`). */
export function cellPaddingTwips(padding: CellPadding): CellPadding {
  return {
    top: twipsOf(padding.top),
    right: twipsOf(padding.right),
    bottom: twipsOf(padding.bottom),
    left: twipsOf(padding.left),
  };
}

/** `true` quando la tabella porta un riempimento suo (e non il margine di Word). */
export function hasCellPadding(attrs: Record<string, unknown> | null | undefined): boolean {
  return isPaddingObject(attrs?.cellPadding);
}
