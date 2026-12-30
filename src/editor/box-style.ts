// ============================================================================
// Box style — types, defaults and pure CSS computation for Phase 1 (G2)
// of the editor enrichment program (see wiki concepts/editor-enrichment-fase1).
//
// Mirrors image-style.ts: single source of truth shared by the schema dialect
// (enriched-schema.ts), the commands (box-commands.ts), the node view
// (box-node-view.ts) and the panel wiring (box-style-toolbar.ts).
// Pure functions only — no DOM access here.
//
// Inner typography (family/size/color) is deliberately NOT a node attribute:
// per Carlo's decision (2026-08-25) it stays with the existing main-toolbar
// text-mark commands, which already work inside the box.
// ============================================================================

export type BoxVariant = "text" | "note";

export type BoxBorderStyle = "none" | "solid" | "dashed" | "dotted" | "double";

export type BoxAlign = "left" | "center" | "right";

export interface BoxStyleAttrs {
  /** Dress of the box: plain text box or sticky-note (preset colors). */
  variant: BoxVariant;
  /** Horizontal alignment of the box within the column (left default). */
  align: BoxAlign;
  /** Background fill (#rrggbb); empty = transparent. */
  bgColor: string;
  /** Border width, px (0 = no border). */
  borderWidth: number;
  /** Border color (#rrggbb). */
  borderColor: string;
  /** Border stroke style. */
  borderStyle: BoxBorderStyle;
  /** Corner rounding, px. */
  cornerRadius: number;
  /** Fixed width in px; null = full column width. */
  widthPx: number | null;
}

export const BOX_WIDTH_MIN = 60;
export const BOX_WIDTH_MAX = 4000;

export const DEFAULT_BOX_STYLE: BoxStyleAttrs = {
  variant: "text",
  align: "left",
  bgColor: "",
  borderWidth: 0,
  borderColor: "#999999",
  borderStyle: "solid",
  cornerRadius: 8,
  widthPx: null,
};

/** Text box preset: full-width framed container. */
export const TEXT_BOX_PRESET: Partial<BoxStyleAttrs> = {
  variant: "text",
  bgColor: "",
  borderColor: "#B9B9B9",
  borderWidth: 1,
  borderStyle: "solid",
  cornerRadius: 8,
  widthPx: null,
};

const BOX_BORDER_STYLES: BoxBorderStyle[] = ["none", "solid", "dashed", "dotted", "double"];
const BOX_VARIANTS: BoxVariant[] = ["text", "note"];
const BOX_ALIGNS: BoxAlign[] = ["left", "center", "right"];

function parsedNumber(value: unknown): number {
  return typeof value === "number" ? value : parseFloat(String(value));
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = parsedNumber(v);
  if (!isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{3,8}$/.test(value);
}

function clampColor(v: unknown, fallback: string): string {
  if (typeof v !== "string") return fallback;
  const trimmed = v.trim();
  return isHexColor(trimmed) ? trimmed : fallback;
}

function choiceOf<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  const candidate = String(value ?? fallback) as T;
  return allowed.includes(candidate) ? candidate : fallback;
}

function normalizedWidthPx(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = clampNum(value, BOX_WIDTH_MIN, BOX_WIDTH_MAX, NaN);
  return isFinite(n) ? n : null;
}

/** Read raw node attrs into a complete, clamped box style object. */
export function normalizeBoxStyle(raw: Record<string, unknown>): BoxStyleAttrs {
  const borderStyle = choiceOf(raw.borderStyle, BOX_BORDER_STYLES, DEFAULT_BOX_STYLE.borderStyle);
  const variant = choiceOf(raw.variant, BOX_VARIANTS, DEFAULT_BOX_STYLE.variant);
  const align = choiceOf(raw.align, BOX_ALIGNS, DEFAULT_BOX_STYLE.align);
  return {
    variant,
    align,
    bgColor: clampColor(raw.bgColor, ""),
    borderWidth: clampNum(raw.borderWidth, 0, 24, DEFAULT_BOX_STYLE.borderWidth),
    borderColor: clampColor(raw.borderColor, DEFAULT_BOX_STYLE.borderColor),
    borderStyle,
    cornerRadius: clampNum(raw.cornerRadius, 0, 100, DEFAULT_BOX_STYLE.cornerRadius),
    widthPx: normalizedWidthPx(raw.widthPx),
  };
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function pxOf(value: number): string {
  return `${fmt(value)}px`;
}

function borderCssOf(style: BoxStyleAttrs): string | undefined {
  if (style.borderWidth > 0 && style.borderStyle !== "none") {
    return `${pxOf(style.borderWidth)} ${style.borderStyle} ${style.borderColor}`;
  }
  return undefined;
}

function hexRgb(color: string): [number, number, number] | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(color);
  if (!match) return null;
  const int = parseInt(match[1], 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

function luminanceOf(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * True when the given background hex color is light enough that dark text is
 * required for legibility on screen. Editor-display concern only: exports and
 * print keep their own font-color settings.
 */
export function isLightBgColor(color: string | undefined | null): boolean {
  const raw = (color ?? "").trim();
  const rgb = hexRgb(raw);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return luminanceOf(r, g, b) > 0.72;
}

export interface BoxStyleCss {
  background?: string;
  border?: string;
  borderRadius?: string;
  width?: string;
}

/** CSS fragment for the box element. Missing keys mean "inherit/clear". */
export function computeBoxCss(style: BoxStyleAttrs): BoxStyleCss {
  const css: BoxStyleCss = {};
  if (style.bgColor) css.background = style.bgColor;
  const border = borderCssOf(style);
  if (border !== undefined) css.border = border;
  css.borderRadius = pxOf(style.cornerRadius);
  if (style.widthPx != null) css.width = pxOf(style.widthPx);
  return css;
}
