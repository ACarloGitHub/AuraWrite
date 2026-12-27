// ============================================================================
// Custom theme — the colours the user picks, and the ones they imply
// ============================================================================
// The Custom theme gives six choices: the canvas, the sheet, the panels, the
// bars, the text and the accent. Everything else the interface needs — borders,
// the muted text, the accent's hover, the surface of windows and controls, and
// whether the browser draws its own controls light or dark — is DERIVED from
// those six, so no part of the interface is left on the light palette.
//
// Pure arithmetic only: no DOM. `applyPreferences` (main.ts) writes the result
// as custom properties; the preferences window reads `contrastWarning` to say,
// without ever correcting anything, when the chosen colours cannot be read.

export interface CustomThemeInput {
  /** The canvas around the sheet. */
  background: string;
  /** The sheet. */
  paper: string;
  /** The five side panels. */
  panel: string;
  /** The two side rails. Empty = follow the panels. */
  rail: string;
  /** The top toolbar and the bottom status bar. */
  bars: string;
  text: string;
  accent: string;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** The variables `applyPreferences` writes on the root for a custom theme. */
export type DerivedThemeVars = Record<string, string>;

/** Everything the custom theme writes on the root: leaving the theme must
 *  remove exactly these, or a colour of the custom palette stays behind. */
export const CUSTOM_THEME_VARS = [
  "--color-surface",
  "--color-border",
  "--color-text-muted",
  "--color-primary",
  "--color-primary-hover",
] as const;

/** How much of the text colour goes into a border, and into the muted text. */
const BORDER_TEXT_WEIGHT = 0.18;
const MUTED_TEXT_WEIGHT = 0.62;
/** How much of the text colour the surface of windows and controls carries: a
 *  whisper, so a field on a panel is still a field and not the panel itself. */
const SURFACE_TEXT_WEIGHT = 0.05;
/** How far the accent moves for its hover, away from the background. */
const HOVER_SHIFT = 0.14;
/** Below this ratio a pair of colours is reported. 3:1 is the large-text floor
 *  of the WCAG rules: less than that and the text is not comfortably read. */
const CONTRAST_FLOOR = 3;

/** A number kept between `min` and `max`; NaN stays NaN. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** The six hexadecimal digits of a colour (short form expanded), or "" when invalid. */
function sixDigits(value: string): string {
  const text = (value || "").trim().replace("#", "");
  const six = text.length === 3 ? text.split("").map((c) => c + c).join("") : text;
  return /^[0-9a-fA-F]{6}$/.test(six) ? six : "";
}

export function parseHex(value: string, fallback: string): Rgb {
  const six = sixDigits(value) || sixDigits(fallback) || "000000";
  return {
    r: parseInt(six.slice(0, 2), 16),
    g: parseInt(six.slice(2, 4), 16),
    b: parseInt(six.slice(4, 6), 16),
  };
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** `weight` is how much of `a` survives: 1 = a, 0 = b. */
export function mix(a: string, b: string, weight: number): string {
  const first = parseHex(a, "#000000");
  const second = parseHex(b, "#ffffff");
  const w = clamp(weight, 0, 1);
  return toHex({
    r: first.r * w + second.r * (1 - w),
    g: first.g * w + second.g * (1 - w),
    b: first.b * w + second.b * (1 - w),
  });
}

/** One sRGB channel (0-255) on the linear scale WCAG measures. */
function linearChannel(value: number): number {
  const v = value / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Relative luminance of a colour, 0 (black) to 1 (white), as WCAG defines it. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex, "#000000");
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
}

/** Contrast ratio between two colours, 1 (identical) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export function isDark(hex: string): boolean {
  return relativeLuminance(hex) < 0.4;
}

/** The colour of the side rails: their own, or the panels'. */
export function railColor(input: CustomThemeInput): string {
  return input.rail.trim() || input.panel;
}

/** The accent away from the background: lighter on a dark canvas, darker on a light one. */
function accentHover(accent: string, dark: boolean): string {
  return dark ? mix(accent, "#ffffff", 1 - HOVER_SHIFT) : mix(accent, "#000000", 1 - HOVER_SHIFT);
}

/**
 * The variables that are not chosen but implied: the surface of windows and
 * form controls, the borders, the muted text and the accent's hover.
 */
export function derivedThemeVars(input: CustomThemeInput): DerivedThemeVars {
  const dark = isDark(input.background);
  return {
    "--color-surface": mix(input.text, input.panel, SURFACE_TEXT_WEIGHT),
    "--color-border": mix(input.text, input.background, BORDER_TEXT_WEIGHT),
    "--color-text-muted": mix(input.text, input.background, MUTED_TEXT_WEIGHT),
    "--color-primary": input.accent,
    "--color-primary-hover": accentHover(input.accent, dark),
  };
}

/** The six choices of a preference object, as the theme reads them. */
export function themeInputOf(prefs: {
  customBg: string;
  customPaper: string;
  customPanel: string;
  customRail: string;
  customToolbar: string;
  customTextEditor: string;
  customAccent: string;
}): CustomThemeInput {
  return {
    background: prefs.customBg,
    paper: prefs.customPaper,
    panel: prefs.customPanel,
    rail: prefs.customRail,
    bars: prefs.customToolbar,
    text: prefs.customTextEditor,
    accent: prefs.customAccent,
  };
}

/** How an image fills its zone, the way a desktop wallpaper offers it, plus a
 *  size of our own (`size`: proportions kept, centred, not repeated). */
export type ImageFit = "fill" | "fit" | "stretch" | "tile" | "size";

export const IMAGE_FITS: ImageFit[] = ["fill", "fit", "stretch", "tile", "size"];

/** The largest useful size: the image as wide as the zone. Below it, a dot. */
export const MAX_IMAGE_SIZE = 100;
export const MIN_IMAGE_SIZE = 1;

/** 1-100, with 100 for a value that was never set or cannot be read. */
export function clampImageSize(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return MAX_IMAGE_SIZE;
  return clamp(Math.round(value), MIN_IMAGE_SIZE, MAX_IMAGE_SIZE);
}

/** The three properties a mode turns into: size, position, repeat. `size` is
 *  the 1-100 of the mode that has one (Size and Tile) and is ignored by the
 *  others, where the size is already the answer. */
export function fitVars(
  fit: ImageFit,
  size?: number | null,
): { size: string; position: string; repeat: string } {
  const share = `${clampImageSize(size)}% auto`;
  switch (fit) {
    case "fit":
      return { size: "contain", position: "center", repeat: "no-repeat" };
    case "stretch":
      return { size: "100% 100%", position: "center", repeat: "no-repeat" };
    case "tile":
      return { size: share, position: "top left", repeat: "repeat" };
    case "size":
      return { size: share, position: "center", repeat: "no-repeat" };
    case "fill":
    default:
      return { size: "cover", position: "center", repeat: "no-repeat" };
  }
}

/** The colour of the zone over the image: `opacity` is how much of the image shows. */
function imageVeil(color: string | null | undefined, fallback: string, opacity: number): string {
  const base = (color || "").trim() || fallback;
  const { r, g, b } = parseHex(base, fallback);
  const cover = 1 - clamp(opacity, 0, 100) / 100;
  return `rgba(${r}, ${g}, ${b}, ${cover})`;
}

/**
 * The background value of a zone image: the zone's colour as a veil over the
 * image, so `opacity` is how much of the image comes through and the colour
 * stays the zone's base.
 *
 * `color` may arrive empty (a zone that never chose one) and then `fallback`
 * is used: a blank colour must never turn into black — that is what made the
 * two rails go black.
 */
export function imageValue(
  url: string,
  color: string | null | undefined,
  fallback: string,
  opacity: number,
): string {
  const veil = imageVeil(color, fallback, opacity);
  return `linear-gradient(${veil}, ${veil}), url("${url}")`;
}

/** `light` or `dark`: what the browser uses for scrollbars, dropdowns and
 *  spinners. It follows the canvas, because that is the biggest area. */
export function colorSchemeOf(input: CustomThemeInput): "light" | "dark" {
  return isDark(input.background) ? "dark" : "light";
}

/**
 * One sentence when the chosen colours cannot be read comfortably, or null.
 * It never changes the colours: the choice stays the user's.
 */
export function contrastWarning(input: CustomThemeInput): string | null {
  const weak: string[] = [];
  if (contrastRatio(input.text, input.paper) < CONTRAST_FLOOR) weak.push("the paper");
  if (contrastRatio(input.text, input.background) < CONTRAST_FLOOR) weak.push("the background");
  if (weak.length === 0) return null;
  const against = weak.length === 2 ? "the paper and the background" : weak[0];
  return `The text is too close to the colour of ${against}: the writing will be hard to read.`;
}