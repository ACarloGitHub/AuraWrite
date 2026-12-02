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
// Images are app assets: `copy_image_to_assets` copies the chosen file under
// the app's own folder and gives back a relative path, `resolveImageSrc` turns
// it into something a stylesheet can load. The row Customize already does
// exactly this; this module does it for the theme's zones.

import { resolveImageSrc } from "../editor/image-uploader";
import { parseHex, themeInputOf } from "./custom-theme";
import type { CustomZoneKey, Preferences } from "./types";

interface ZoneElement {
  key: CustomZoneKey;
  selector: string;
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

/** Resolved image URLs, by asset path: a preference change must not ask the
 *  file system again for an image already loaded. */
const resolvedUrls = new Map<string, string>();

/** Which call is the current one: an image that finishes resolving after the
 *  theme changed again does not get to paint. */
let generation = 0;

function removeVar(el: HTMLElement, name: string): void {
  el.style.removeProperty(name);
}

/**
 * Each element gets its own colour only when it differs from the group; the
 * stylesheet falls back to the group variable, so the common case leaves the
 * element untouched.
 */
export function applyZoneColours(prefs: Preferences): void {
  for (const zone of ZONES) {
    const el = document.querySelector<HTMLElement>(zone.selector);
    if (!el) continue;
    removeVar(el, "--zone-color");
    if (prefs.theme !== "custom") continue;
    const own = prefs.customZoneLooks[zone.key]?.color;
    if (own) el.style.setProperty("--zone-color", own);
  }
}

/** Removes every look the theme painted on an element. */
export function clearZoneLooks(): void {
  generation++;
  const canvas = document.querySelector<HTMLElement>(CANVAS_SELECTOR);
  if (canvas) {
    removeVar(canvas, "--theme-canvas-image");
  }
  for (const zone of ZONES) {
    const el = document.querySelector<HTMLElement>(zone.selector);
    if (!el) continue;
    removeVar(el, "--zone-color");
    removeVar(el, "--zone-image");
  }
}

/** `opacity` is the image's strength, 0-100; the colour covers the rest. */
function imageValue(color: string, image: string, opacity: number): string {
  const { r, g, b } = parseHex(color, "#000000");
  const cover = 1 - Math.max(0, Math.min(100, opacity)) / 100;
  const veil = `rgba(${r}, ${g}, ${b}, ${cover})`;
  return `linear-gradient(${veil}, ${veil}), url("${image}")`;
}

async function urlOf(path: string): Promise<string> {
  const cached = resolvedUrls.get(path);
  if (cached) return cached;
  const url = await resolveImageSrc(path);
  if (url) resolvedUrls.set(path, url);
  return url;
}

/**
 * Repaints the background images of the canvas and of every zone. Runs after
 * `applyZoneColours`; a change of theme mid-flight discards the result.
 */
export async function applyZoneImages(prefs: Preferences): Promise<void> {
  const mine = ++generation;
  if (prefs.theme !== "custom") {
    clearZoneLooks();
    return;
  }
  const input = themeInputOf(prefs);
  const groupImage = prefs.customPanelImage;
  const groupOpacity = prefs.customPanelImageOpacity;
  const groupRail = input.rail;

  // Resolve every image first, then paint in one go: no half-dressed window.
  const canvasUrl = prefs.customBgImage ? await urlOf(prefs.customBgImage) : "";
  const groupUrl = groupImage ? await urlOf(groupImage) : "";
  const zoneUrls = new Map<CustomZoneKey, string>();
  for (const zone of ZONES) {
    const own = prefs.customZoneLooks[zone.key]?.image;
    if (own) zoneUrls.set(zone.key, await urlOf(own));
  }
  if (mine !== generation) return;

  const canvas = document.querySelector<HTMLElement>(CANVAS_SELECTOR);
  if (canvas) {
    if (canvasUrl) {
      canvas.style.setProperty(
        "--theme-canvas-image",
        imageValue(prefs.customBg, canvasUrl, prefs.customBgImageOpacity),
      );
    } else {
      removeVar(canvas, "--theme-canvas-image");
    }
  }

  const groupColor = prefs.customPanel;
  for (const zone of ZONES) {
    const el = document.querySelector<HTMLElement>(zone.selector);
    if (!el) continue;
    removeVar(el, "--zone-image");
    const isRail = zone.key.startsWith("rail-");
    const color = prefs.customZoneLooks[zone.key]?.color || (isRail ? groupRail : groupColor);
    const ownUrl = zoneUrls.get(zone.key) || groupUrl;
    if (ownUrl) {
      el.style.setProperty("--zone-image", imageValue(color, ownUrl, groupOpacity));
    }
  }
}