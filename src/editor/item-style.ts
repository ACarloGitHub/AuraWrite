/**
 * Lo stile della riga nel pannello Projects: ombra, cornice, raggio degli
 * angoli, immagine di sfondo e la sua opacità.
 *
 * I valori sono quelli dell'elemento immagine (`image-style.ts`) e vengono
 * validati e dipinti dalle sue funzioni: la riga di un progetto non è un nodo
 * ProseMirror, ma le regole per ombra, cornice e raggio sono le stesse, e non
 * ha senso averne due versioni. In più ci sono le due sole cose che l'immagine
 * non ha: un'immagine di sfondo e la sua opacità.
 *
 * Nel database tutto questo vive in una colonna sola, `style_json`: si scrive
 * solo quando è diverso dal default, così le righe non personalizzate restano
 * senza stile salvato.
 */
import {
  DEFAULT_IMAGE_STYLE,
  normalizeImageStyle,
  computeImageCss,
  type ImageStyleAttrs,
} from "./image-style";
import { resolveImageSrc } from "./image-uploader";

export interface ItemStyle extends ImageStyleAttrs {
  /** Percorso relativo dell'immagine negli asset dell'app; `null` = nessuna. */
  backgroundImage: string | null;
  /** Opacità dell'immagine di sfondo in percentuale (0-100): non tocca il testo. */
  backgroundImageOpacity: number;
}

export const DEFAULT_ITEM_STYLE: ItemStyle = {
  ...DEFAULT_IMAGE_STYLE,
  backgroundImage: null,
  backgroundImageOpacity: 100,
};

/** Classe dello strato dell'immagine di sfondo sotto il contenuto della riga. */
const BG_CLASS = "has-item-bg";

function clampOpacity(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!isFinite(n)) return DEFAULT_ITEM_STYLE.backgroundImageOpacity;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** Un percorso accettabile per lo sfondo: relativo, o un URL http(s)/data. */
function normalizeBackgroundImage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path) return null;
  if (/^(https?:|data:image\/)/i.test(path)) return path;
  if (path.includes(":") || path.startsWith("/") || path.includes("..")) return null;
  return path;
}

/** Dal JSON salvato allo stile completo. Un JSON rotto vale il default. */
export function parseItemStyle(json: string | null | undefined): ItemStyle {
  if (!json) return { ...DEFAULT_ITEM_STYLE };
  let raw: Record<string, unknown>;
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_ITEM_STYLE };
    raw = parsed as Record<string, unknown>;
  } catch {
    return { ...DEFAULT_ITEM_STYLE };
  }
  return {
    ...normalizeImageStyle(raw),
    backgroundImage: normalizeBackgroundImage(raw.backgroundImage),
    backgroundImageOpacity: clampOpacity(raw.backgroundImageOpacity),
  };
}

export function isDefaultItemStyle(style: ItemStyle): boolean {
  const base = DEFAULT_ITEM_STYLE;
  return (
    style.cornerRadius === base.cornerRadius &&
    style.shadowEnabled === base.shadowEnabled &&
    style.shadowDistance === base.shadowDistance &&
    style.shadowBlur === base.shadowBlur &&
    style.shadowOpacity === base.shadowOpacity &&
    style.shadowColor === base.shadowColor &&
    style.shadowAngle === base.shadowAngle &&
    style.borderWidth === base.borderWidth &&
    style.borderColor === base.borderColor &&
    style.borderStyle === base.borderStyle &&
    style.frameEffect === base.frameEffect &&
    style.backgroundImage === base.backgroundImage &&
    style.backgroundImageOpacity === base.backgroundImageOpacity
  );
}

/** Da stile a JSON. `null` quando non c'è niente di personalizzato. */
export function serializeItemStyle(style: ItemStyle): string | null {
  if (isDefaultItemStyle(style)) return null;
  return JSON.stringify({
    cornerRadius: style.cornerRadius,
    shadowEnabled: style.shadowEnabled,
    shadowDistance: style.shadowDistance,
    shadowBlur: style.shadowBlur,
    shadowOpacity: style.shadowOpacity,
    shadowColor: style.shadowColor,
    shadowAngle: style.shadowAngle,
    borderWidth: style.borderWidth,
    borderColor: style.borderColor,
    borderStyle: style.borderStyle,
    frameEffect: style.frameEffect,
    backgroundImage: style.backgroundImage,
    backgroundImageOpacity: style.backgroundImageOpacity,
  });
}

/**
 * Dipinge lo stile sulla testata della riga. Il raggio, la cornice e l'ombra
 * vengono dalle funzioni dell'immagine; l'immagine di sfondo va in uno strato
 * sotto il contenuto, perché l'opacità deve spegnere solo lei.
 */
export function paintItemStyle(el: HTMLElement, style: ItemStyle): void {
  const css = computeImageCss(style);
  el.style.borderRadius = css.borderRadius ?? "";
  el.style.border = css.border ?? "";
  el.style.boxShadow = css.boxShadow ?? "";

  if (!style.backgroundImage) {
    el.classList.remove(BG_CLASS);
    el.style.removeProperty("--item-bg-image");
    el.style.removeProperty("--item-bg-opacity");
    return;
  }

  el.classList.add(BG_CLASS);
  el.style.setProperty("--item-bg-opacity", String(style.backgroundImageOpacity / 100));
  const path = style.backgroundImage;
  void resolveImageSrc(path).then((src) => {
    if (!src || !el.classList.contains(BG_CLASS)) return;
    el.style.setProperty("--item-bg-image", `url("${src}")`);
  });
}