// ============================================================================
// Custom theme — the zones that can depart from the group, and their images
// ============================================================================
// Two writers, one place:
//   - `applyZoneColours` is synchronous and runs on every preference change:
//     it puts each zone's own colour (if any) on the element.
//   - `applyZoneImages` resolves the chosen images and writes the background
//     value: the colour shows through the image, so the opacity is a mix of the
//     two and not a second layer on top.
//
// The two 44px rails carry the palette colour and never the group's image: a
// photo on a strip that narrow is a cropped slice and reads as a defect. A rail
// shows an image only when that rail is given one of its own.
//
// Images are app assets: `copy_image_to_assets` copies the chosen file under
// the app's own folder and gives back a relative path, `resolveImageSrc` turns
// it into something a stylesheet can load. The row Customize already does
// exactly this; this module does it for the theme's zones.

import { resolveImageSrc } from "../editor/image-uploader";
import { fitVars, imageValue, railColor, themeInputOf } from "./custom-theme";
import type { CustomZoneKey, Preferences } from "./types";

interface ZoneElement {
  key: CustomZoneKey;
  selector: string;
}

interface ResolvedZoneImages {
  canvasUrl: string;
  groupUrl: string;
  zoneUrls: Map<CustomZoneKey, string>;
}

/** The group's image look: what a panel without a look of its own takes. */
interface ZoneGroupLook {
  railColor: string;
  image: string;
  opacity: number;
  fit: { size: string; position: string; repeat: string };
}

/** The five panels and the two rails, in the order the theme thinks of them. */
const ZONES: ZoneElement[] = [
  { key: "projects", selector: "#project-panel" },
  { key: "suggestions", selector: "#suggestions-panel" },
  { key: "ebooks", selector: "#ebook-panel" },
  { key: "mcp", selector: "#mcp-panel" },
  { key: "ai", selector: "#ai-panel" },
  { key: "rail-left", selector: ".rail.sinistra" },
  { key: "rail-right", selector: ".rail.destra" },
];

/** The canvas around the sheet. */
const CANVAS_SELECTOR = "#editor";

/** The properties this module writes on a zone: cleared together, always. */
const IMAGE_VARS = [
  "--theme-canvas-image",
  "--theme-canvas-size",
  "--theme-canvas-position",
  "--theme-canvas-repeat",
  "--zone-color",
  "--zone-image",
  "--zone-size",
  "--zone-position",
  "--zone-repeat",
];

/** Resolved image URLs, by asset path: a preference change must not ask the
 *  file system again for an image already loaded. */
const resolvedUrls = new Map<string, string>();

/** Which call is the current one: an image that finishes resolving after the
 *  theme changed again does not get to paint. */
let generation = 0;

function clearVars(el: HTMLElement): void {
  for (const name of IMAGE_VARS) el.style.removeProperty(name);
}

/** Removes the four image properties of a zone before painting it again. */
function clearZoneImageVars(el: HTMLElement): void {
  el.style.removeProperty("--zone-image");
  el.style.removeProperty("--zone-size");
  el.style.removeProperty("--zone-position");
  el.style.removeProperty("--zone-repeat");
}

function zoneElement(zone: ZoneElement): HTMLElement | null {
  return document.querySelector<HTMLElement>(zone.selector);
}

function canvasElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(CANVAS_SELECTOR);
}

/**
 * Each element gets its own colour only when it differs from the group; the
 * stylesheet falls back to the group variable, so the common case leaves the
 * element untouched.
 */
export function applyZoneColours(prefs: Preferences): void {
  for (const zone of ZONES) {
    const el = zoneElement(zone);
    if (!el) continue;
    el.style.removeProperty("--zone-color");
    if (prefs.theme !== "custom") continue;
    const own = prefs.customZoneLooks[zone.key]?.color;
    if (own) el.style.setProperty("--zone-color", own);
  }
}

/** Removes every look the theme painted on an element. */
export function clearZoneLooks(): void {
  generation++;
  const canvas = canvasElement();
  if (canvas) clearVars(canvas);
  for (const zone of ZONES) {
    const el = zoneElement(zone);
    if (el) clearVars(el);
  }
}

async function urlOf(path: string): Promise<string> {
  const cached = resolvedUrls.get(path);
  if (cached) return cached;
  const url = await resolveImageSrc(path);
  if (url) resolvedUrls.set(path, url);
  return url;
}

/** Resolves every image first, so the paint that follows has no window half-dressed. */
async function resolveZoneImages(prefs: Preferences): Promise<ResolvedZoneImages> {
  const canvasUrl = prefs.customBgImage ? await urlOf(prefs.customBgImage) : "";
  const groupUrl = prefs.customPanelImage ? await urlOf(prefs.customPanelImage) : "";
  const zoneUrls = new Map<CustomZoneKey, string>();
  for (const zone of ZONES) {
    const own = prefs.customZoneLooks[zone.key]?.image;
    if (own) zoneUrls.set(zone.key, await urlOf(own));
  }
  return { canvasUrl, groupUrl, zoneUrls };
}

/** Paints the canvas around the sheet: its own image, fit and opacity. */
function paintCanvasImage(canvas: HTMLElement, prefs: Preferences, canvasUrl: string): void {
  canvas.style.removeProperty("--theme-canvas-image");
  if (canvasUrl) {
    const canvasFit = fitVars(prefs.customBgImageFit, prefs.customBgImageSize);
    canvas.style.setProperty(
      "--theme-canvas-image",
      imageValue(canvasUrl, prefs.customBg, prefs.customPanel, prefs.customBgImageOpacity),
    );
    canvas.style.setProperty("--theme-canvas-size", canvasFit.size);
    canvas.style.setProperty("--theme-canvas-position", canvasFit.position);
    canvas.style.setProperty("--theme-canvas-repeat", canvasFit.repeat);
  }
}

/** Paints one zone: its own colour and image, or the group's. */
function paintZoneImage(
  el: HTMLElement,
  zone: ZoneElement,
  prefs: Preferences,
  group: ZoneGroupLook,
  zoneUrls: Map<CustomZoneKey, string>,
): void {
  const isRail = zone.key.startsWith("rail-");
  const own = prefs.customZoneLooks[zone.key];
  const baseColor = isRail ? group.railColor : prefs.customPanel;
  const color = own?.color || baseColor;
  // A rail takes an image only from its own look; a panel also takes the
  // group's.
  const url = zoneUrls.get(zone.key) || (isRail ? "" : group.image);
  clearZoneImageVars(el);
  if (!url) return;
  el.style.setProperty("--zone-image", imageValue(url, color, baseColor, group.opacity));
  el.style.setProperty("--zone-size", group.fit.size);
  el.style.setProperty("--zone-position", group.fit.position);
  el.style.setProperty("--zone-repeat", group.fit.repeat);
}

/**
 * Repaints the background images of the canvas and of the zones. Runs after
 * `applyZoneColours`; a change of theme mid-flight discards the result.
 */
export async function applyZoneImages(prefs: Preferences): Promise<void> {
  const mine = ++generation;
  if (prefs.theme !== "custom") {
    clearZoneLooks();
    return;
  }
  const input = themeInputOf(prefs);
  // The rails' group colour: their own choice, or the panels'. Never blank.
  const railGroup = railColor(input);
  const groupOpacity = prefs.customPanelImageOpacity;
  const groupFit = fitVars(prefs.customPanelImageFit, prefs.customPanelImageSize);

  // Resolve every image first, then paint in one go: no half-dressed window.
  const { canvasUrl, groupUrl, zoneUrls } = await resolveZoneImages(prefs);
  if (mine !== generation) return;

  const canvas = canvasElement();
  if (canvas) paintCanvasImage(canvas, prefs, canvasUrl);

  const group: ZoneGroupLook = {
    railColor: railGroup,
    image: groupUrl,
    opacity: groupOpacity,
    fit: groupFit,
  };
  for (const zone of ZONES) {
    const el = zoneElement(zone);
    if (!el) continue;
    paintZoneImage(el, zone, prefs, group, zoneUrls);
  }
}