// ============================================================================
// Item box style — the look of a row of the project panel
// ============================================================================
// Shadow, border, corner rounding and background image with its opacity, for
// the BOX of a project, section and document row. Same parametric idea as the
// image elements (image-style.ts), applied to the row and stored per item in
// the `box_style` column (a JSON string, null when the row is default).
//
// One reader and one writer: the Customize window edits it, the row renderer
// applies it, nothing else knows the shape.

export type ItemBorderStyle = "none" | "solid" | "dashed" | "dotted" | "double";

export interface ItemBoxStyle {
  cornerRadius: number;
  shadowEnabled: boolean;
  shadowDistance: number;
  shadowBlur: number;
  shadowOpacity: number;
  shadowColor: string;
  shadowAngle: number;
  borderWidth: number;
  borderColor: string;
  borderStyle: ItemBorderStyle;
  /**
   * Opacity of the row's background COLOUR, percent. Null = the alpha the row
   * has by type (project 15, section 12, document 8).
   */
  bgAlpha: number | null;
  /** Background image of the box, as an app asset path ("images/..."). */
  bgImage: string | null;
  /** Opacity of the background image, percent (0-100). */
  bgOpacity: number;
}

export const DEFAULT_ITEM_BOX_STYLE: ItemBoxStyle = {
  cornerRadius: 4,
  shadowEnabled: false,
  shadowDistance: 6,
  shadowBlur: 12,
  shadowOpacity: 30,
  shadowColor: "#000000",
  shadowAngle: 315,
  borderWidth: 0,
  borderColor: "#888888",
  borderStyle: "solid",
  bgAlpha: null,
  bgImage: null,
  bgOpacity: 20,
};

const BORDER_STYLES: ItemBorderStyle[] = ["none", "solid", "dashed", "dotted", "double"];

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : parseFloat(String(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampColor(v: unknown, fallback: string): string {
  if (typeof v !== "string") return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fallback;
}

/** A fresh copy of the defaults, so a caller can never mutate the shared object. */
function defaultStyle(): ItemBoxStyle {
  return { ...DEFAULT_ITEM_BOX_STYLE };
}

/** The border style when it names one of the five we draw, else solid. */
function parseBorderStyle(value: unknown): ItemBorderStyle {
  const bs = String(value ?? DEFAULT_ITEM_BOX_STYLE.borderStyle) as ItemBorderStyle;
  return BORDER_STYLES.includes(bs) ? bs : DEFAULT_ITEM_BOX_STYLE.borderStyle;
}

/** The background colour opacity: null when unset, else clamped with its own 15 fallback. */
function parseBgAlpha(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return clampNum(value, 0, 100, 15);
}

/** Normalise the parsed JSON fields into a complete style. */
function parseStyleFields(parsed: Record<string, unknown>): ItemBoxStyle {
  return {
    cornerRadius: clampNum(parsed.cornerRadius, 0, 24, DEFAULT_ITEM_BOX_STYLE.cornerRadius),
    shadowEnabled: !!parsed.shadowEnabled,
    shadowDistance: clampNum(parsed.shadowDistance, 0, 40, DEFAULT_ITEM_BOX_STYLE.shadowDistance),
    shadowBlur: clampNum(parsed.shadowBlur, 0, 80, DEFAULT_ITEM_BOX_STYLE.shadowBlur),
    shadowOpacity: clampNum(parsed.shadowOpacity, 0, 100, DEFAULT_ITEM_BOX_STYLE.shadowOpacity),
    shadowColor: clampColor(parsed.shadowColor, DEFAULT_ITEM_BOX_STYLE.shadowColor),
    shadowAngle: clampNum(parsed.shadowAngle, 0, 359, DEFAULT_ITEM_BOX_STYLE.shadowAngle),
    borderWidth: clampNum(parsed.borderWidth, 0, 8, DEFAULT_ITEM_BOX_STYLE.borderWidth),
    borderColor: clampColor(parsed.borderColor, DEFAULT_ITEM_BOX_STYLE.borderColor),
    borderStyle: parseBorderStyle(parsed.borderStyle),
    bgAlpha: parseBgAlpha(parsed.bgAlpha),
    bgImage: typeof parsed.bgImage === "string" && parsed.bgImage ? parsed.bgImage : null,
    bgOpacity: clampNum(parsed.bgOpacity, 0, 100, DEFAULT_ITEM_BOX_STYLE.bgOpacity),
  };
}

/** Read the stored JSON into a complete style. Null / broken → defaults. */
export function parseItemBoxStyle(raw: string | null | undefined): ItemBoxStyle {
  if (!raw) return defaultStyle();
  try {
    return parseStyleFields(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return defaultStyle();
  }
}

/** Five conditions say the style is the default one: nothing to store. */
function isDefaultStyle(style: ItemBoxStyle): boolean {
  const d = DEFAULT_ITEM_BOX_STYLE;
  return (
    style.cornerRadius === d.cornerRadius &&
    !style.shadowEnabled &&
    style.borderWidth === 0 &&
    style.bgAlpha === null &&
    !style.bgImage
  );
}

/** Serialize for the database; a default style stores null (no clutter). */
export function serializeItemBoxStyle(style: ItemBoxStyle): string | null {
  return isDefaultStyle(style) ? null : JSON.stringify(style);
}

/** Store the background image URL and its opacity (percent) in the box's custom properties. */
function setBoxImage(el: HTMLElement, image: string, opacityPercent: number): void {
  el.style.setProperty("--box-image", `url("${image}")`);
  el.style.setProperty("--box-image-opacity", String(opacityPercent / 100));
}

/** Paint the corner radius and the border of the box. */
function applyBoxOutline(el: HTMLElement, style: ItemBoxStyle): void {
  el.style.setProperty("--box-radius", `${style.cornerRadius}px`);
  el.style.setProperty(
    "--box-border",
    style.borderWidth > 0 && style.borderStyle !== "none"
      ? `${style.borderWidth}px ${style.borderStyle} ${style.borderColor}`
      : "0"
  );
}

/** Paint the drop shadow of the box, or none when it is switched off. */
function applyBoxShadow(el: HTMLElement, style: ItemBoxStyle): void {
  if (style.shadowEnabled) {
    const rad = ((style.shadowAngle + 180) % 360) * (Math.PI / 180);
    const dx = (Math.sin(rad) * style.shadowDistance).toFixed(1);
    const dy = (-Math.cos(rad) * style.shadowDistance).toFixed(1);
    const alpha = (style.shadowOpacity / 100).toFixed(2);
    const { r, g, b } = hexToRgb(style.shadowColor);
    el.style.setProperty(
      "--box-shadow",
      `${dx}px ${dy}px ${style.shadowBlur}px rgba(${r}, ${g}, ${b}, ${alpha})`
    );
  } else {
    el.style.setProperty("--box-shadow", "none");
  }
}

/** Paint the background colour opacity and a hover a step ahead of it. */
function applyBoxAlpha(el: HTMLElement, style: ItemBoxStyle): void {
  // Background colour opacity: the row's own alpha, with a hover that stays
  // a step ahead of it (same tint, more presence — never a different colour).
  if (style.bgAlpha !== null) {
    const base = Math.min(100, Math.max(0, style.bgAlpha)) / 100;
    const hover = Math.min(1, base + 0.12);
    el.style.setProperty("--box-alpha", String(base));
    el.style.setProperty("--box-alpha-hover", String(hover));
  } else {
    el.style.removeProperty("--box-alpha");
    el.style.removeProperty("--box-alpha-hover");
  }
}

/**
 * Paint the style on the row header through custom properties: the stylesheet
 * reads them, so nothing here writes layout or colours directly.
 */
export function applyItemBoxStyle(el: HTMLElement, style: ItemBoxStyle): void {
  applyBoxOutline(el, style);
  applyBoxShadow(el, style);
  applyBoxAlpha(el, style);

  if (style.bgImage) {
    setBoxImage(el, style.bgImage, style.bgOpacity);
  } else {
    el.style.removeProperty("--box-image");
    el.style.removeProperty("--box-image-opacity");
  }
}

/** Paint the resolved asset URL of the background image (async resolution). */
export function applyItemBoxImage(el: HTMLElement, style: ItemBoxStyle, url: string): void {
  if (style.bgImage && url) {
    setBoxImage(el, url, style.bgOpacity);
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}