/**
 * The bar of the selected object: image, text box, shape, balloon and table.
 *
 * The names, the areas and the descriptions live in `index.html` (`data-cmd-*`).
 * Here there are only the commands that add a value or a state to that click.
 */
import type { UiCommandBehavior } from "./registry";
import { fieldCommands } from "./click";
import { setInputValue } from "./value";

const FIELDS: readonly string[] = [
  "box-bg",
  "box-border-color",
  "box-border-style",
  "box-border-width",
  "box-radius",
  "box-width",
  "box-x",
  "box-y",
  "bubble-at",
  "bubble-bg",
  "bubble-body",
  "bubble-border-color",
  "bubble-border-style",
  "bubble-border-width",
  "bubble-height",
  "bubble-radius",
  "bubble-width",
  "bubble-x",
  "bubble-y",
  "fig-caption-layout",
  "img-border-color",
  "img-border-style",
  "img-border-width",
  "img-caption-bg",
  "img-caption-pad-bottom",
  "img-caption-pad-top",
  "img-frame-effect",
  "img-height",
  "img-radius",
  "img-shadow-angle",
  "img-shadow-blur",
  "img-shadow-color",
  "img-shadow-distance",
  "img-shadow-opacity",
  "img-width",
  "img-x",
  "img-y",
  "sh-angle",
  "sh-blur",
  "sh-color",
  "sh-distance",
  "sh-opacity",
  "shape-body-height",
  "shape-curve",
  "shape-dash",
  "shape-depth",
  "shape-fill",
  "shape-head-size",
  "shape-height",
  "shape-kind",
  "shape-points",
  "shape-stroke-color",
  "shape-stroke-width",
  "shape-width",
  "shape-x",
  "shape-y",
  "tbl-bg",
  "tbl-dir",
  "tbl-fn",
  "tbl-format",
  "tbl-formula",
  "tbl-language",
  "tbl-style",
  "tbl-valign",
];

const TBL_COL_WIDTH = "tbl-col-width";

/** Il campo della larghezza della colonna, o `null` se la pagina non ce l'ha. */
function tblColumnWidthField(): HTMLInputElement | null {
  return document.getElementById(TBL_COL_WIDTH) as HTMLInputElement | null;
}

/** Il campo della larghezza della colonna, o l'errore se la pagina non ce l'ha. */
function requireTblColumnWidthField(): HTMLInputElement {
  const field = tblColumnWidthField();
  if (!field) throw new Error(`no control with id "${TBL_COL_WIDTH}" is in the page`);
  return field;
}

/** La percentuale della colonna: da 5 a 95, virgola o punto, altrimenti errore. */
function columnPercentOf(value: string | number): number {
  const wanted = Number(String(value).replace(",", "."));
  if (!Number.isFinite(wanted) || wanted < 5 || wanted > 95) {
    throw new Error(`"${TBL_COL_WIDTH}" takes a percentage from 5 to 95, not "${value}"`);
  }
  return wanted;
}

/** Lo stato della larghezza: `empty` o il valore (o `not in the page` se il campo manca). */
function tblColumnWidthState(): string {
  const field = tblColumnWidthField();
  if (!field) return "not in the page";
  return field.value === "" ? "empty" : field.value;
}

const tblColumnWidth: UiCommandBehavior = {
  name: TBL_COL_WIDTH,
  run: () => {
    requireTblColumnWidthField().focus();
  },
  set: (value) => {
    setInputValue(TBL_COL_WIDTH, columnPercentOf(value));
  },
  state: tblColumnWidthState,
};

export const OBJECT_BAR_COMMANDS: UiCommandBehavior[] = [
  ...fieldCommands(FIELDS),
  tblColumnWidth,
];
