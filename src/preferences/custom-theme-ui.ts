// ============================================================================
// Custom theme — the controls of the Preferences > General tab
// ============================================================================
// Two background images (the canvas around the sheet, and the panels as a
// group) with their opacity, and the short list of zones that can depart from
// the group: the five panels and the two rails, each «same as the group» until
// it gets its own colour or image.
//
// Everything here writes the whole preference object and hands it to
// `applyPreferences`: the theme is painted while the window is open, as the row
// Customize does with a row, and nothing waits for a Save button.
//
// The image flow is the one of the row Customize: pick a file,
// `copy_image_to_assets` copies it under the app's own folder and gives back a
// relative path, `resolveImageSrc` makes it loadable from the stylesheet.

import { invoke } from "@tauri-apps/api/core";
import { IMAGE_EXTENSIONS } from "../editor/image-uploader";
import { getPreferences, persistPreferences } from "./store";
import type { CustomZoneKey, Preferences } from "./types";
import { clampImageSize, type ImageFit } from "./custom-theme";

/** The little of the modal this tab needs: painting. */
export interface CustomThemeUiDeps {
  applyPreferences: (prefs: Preferences) => void;
}

const ZONE_LABELS: Array<{ key: CustomZoneKey; name: string }> = [
  { key: "projects", name: "Projects" },
  { key: "suggestions", name: "Suggestions" },
  { key: "ebooks", name: "Ebooks" },
  { key: "mcp", name: "MCP" },
  { key: "ai", name: "AI" },
  { key: "rail-left", name: "Left rail" },
  { key: "rail-right", name: "Right rail" },
];

let deps: CustomThemeUiDeps | null = null;

function el<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** Writes a change into the preferences, saves it and repaints at once. */
function update(change: (prefs: Preferences) => void): void {
  const prefs = getPreferences();
  change(prefs);
  void persistPreferences(prefs);
  deps?.applyPreferences(prefs);
}

async function chooseImage(onPath: (path: string) => void): Promise<void> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: false,
    filters: [{ name: "Images", extensions: [...IMAGE_EXTENSIONS] }],
  });
  if (!picked || typeof picked !== "string") return;
  try {
    const relativePath = await invoke<string>("copy_image_to_assets", { path: picked });
    onPath(relativePath);
  } catch (error) {
    console.error("[custom theme] failed to copy the image:", error);
  }
}

/** A zone's own look: `null` means back to the group. */
function setZoneLook(
  key: CustomZoneKey,
  patch: { color?: string | null; image?: string | null } | null,
): void {
  update((prefs) => {
    const looks = { ...prefs.customZoneLooks };
    if (patch === null) {
      delete looks[key];
    } else {
      const next = { ...(looks[key] ?? {}), ...patch };
      if (!next.color) delete next.color;
      if (!next.image) delete next.image;
      if (next.color || next.image) looks[key] = next;
      else delete looks[key];
    }
    prefs.customZoneLooks = looks;
  });
}

function appendZoneColorInput(
  row: HTMLElement,
  key: CustomZoneKey,
  name: string,
  prefs: Preferences,
  look: { color?: string | null }
): void {
  const color = document.createElement("input");
  color.type = "color";
  color.value = look.color || prefs.customPanel;
  color.title = `Colour of ${name}`;
  color.setAttribute("aria-label", `Colour of ${name}`);
  color.addEventListener("input", () => setZoneLook(key, { color: color.value }));
  row.appendChild(color);
}

interface ZoneButtonSpec {
  cmd: string;
  key: CustomZoneKey;
  className: string;
  text: string;
  title: string;
  disabled?: boolean;
  onClick: () => void;
}

function makeZoneButton(spec: ZoneButtonSpec): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  // Una riga per zona: il ruolo dice che cosa fa, la chiave quale zona.
  btn.dataset.cmd = spec.cmd;
  btn.dataset.cmdKey = spec.key;
  btn.className = spec.className;
  btn.textContent = spec.text;
  btn.title = spec.title;
  btn.disabled = spec.disabled ?? false;
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    spec.onClick();
  });
  return btn;
}

function buildZoneRow(key: CustomZoneKey, name: string): HTMLElement {
  const prefs = getPreferences();
  const look = prefs.customZoneLooks[key] ?? {};
  const row = document.createElement("div");
  row.className = "custom-zone-row";
  row.dataset.zone = key;
  if (look.image) row.classList.add("has-image");

  const label = document.createElement("span");
  label.className = "custom-zone-row__name";
  label.textContent = name;
  row.appendChild(label);

  appendZoneColorInput(row, key, name, prefs, look);

  row.appendChild(
    makeZoneButton({
      cmd: "zone-image",
      key,
      className: "pref-btn custom-zone-image",
      text: "Image…",
      title: `Background image of ${name} (opacity of the panels image)`,
      onClick: () => {
        void chooseImage((path) => setZoneLook(key, { image: path }));
      },
    }),
  );

  row.appendChild(
    makeZoneButton({
      cmd: "zone-image-remove",
      key,
      className: "pref-btn pref-btn-danger",
      text: "×",
      title: `Remove the image of ${name}`,
      disabled: !look.image,
      onClick: () => {
        setZoneLook(key, { image: null });
        renderCustomThemeForm(getPreferences());
      },
    }),
  );

  row.appendChild(
    makeZoneButton({
      cmd: "zone-reset",
      key,
      className: "pref-btn",
      text: "Reset",
      title: `${name} back to the group colour and image`,
      disabled: !look.color && !look.image,
      onClick: () => {
        setZoneLook(key, null);
        renderCustomThemeForm(getPreferences());
      },
    }),
  );

  return row;
}

function syncImageSizeField(fitId: string, sizeId: string): void {
  const mode = el<HTMLSelectElement>(fitId)?.value;
  const size = el<HTMLInputElement>(sizeId);
  if (size) size.classList.toggle("hidden", mode !== "size" && mode !== "tile");
}

/** The size field belongs to Size and Tile: Fill, Fit and Stretch already answer
 *  the question of size, and a field that does nothing would be a lie. */
function updateImageSizeVisibility(): void {
  const pairs: Array<[string, string]> = [
    ["pref-custom-bg-image-fit", "pref-custom-bg-image-size"],
    ["pref-custom-panel-image-fit", "pref-custom-panel-image-size"],
  ];
  for (const [fitId, sizeId] of pairs) syncImageSizeField(fitId, sizeId);
}

/** Refills the controls of the theme from the stored preferences. */
function renderImageControls(prefs: Preferences): void {
  const bgOpacity = el<HTMLInputElement>("pref-custom-bg-image-opacity");
  if (bgOpacity) bgOpacity.value = String(prefs.customBgImageOpacity);
  const panelOpacity = el<HTMLInputElement>("pref-custom-panel-image-opacity");
  if (panelOpacity) panelOpacity.value = String(prefs.customPanelImageOpacity);
  const bgFit = el<HTMLSelectElement>("pref-custom-bg-image-fit");
  if (bgFit) bgFit.value = prefs.customBgImageFit;
  const panelFit = el<HTMLSelectElement>("pref-custom-panel-image-fit");
  if (panelFit) panelFit.value = prefs.customPanelImageFit;
  const bgSize = el<HTMLInputElement>("pref-custom-bg-image-size");
  if (bgSize) bgSize.value = String(clampImageSize(prefs.customBgImageSize));
  const panelSize = el<HTMLInputElement>("pref-custom-panel-image-size");
  if (panelSize) panelSize.value = String(clampImageSize(prefs.customPanelImageSize));
  updateImageSizeVisibility();
}

function renderZoneRows(): void {
  const list = el<HTMLDivElement>("custom-zone-list");
  if (list) {
    list.replaceChildren(...ZONE_LABELS.map((zone) => buildZoneRow(zone.key, zone.name)));
  }
}

export function renderCustomThemeForm(prefs: Preferences): void {
  renderImageControls(prefs);
  renderZoneRows();
}

function clampPercent(value: string, fallback: number): number {
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(100, Math.max(0, parsed));
}

function wireImagePercent(
  id: string,
  applyValue: (prefs: Preferences, value: number) => void
): void {
  el<HTMLInputElement>(id)?.addEventListener("change", (e) => {
    const value = clampPercent((e.target as HTMLInputElement).value, 35);
    update((prefs) => applyValue(prefs, value));
  });
}

function wireImageFit(
  id: string,
  applyValue: (prefs: Preferences, value: ImageFit) => void
): void {
  el<HTMLSelectElement>(id)?.addEventListener("change", (e) => {
    const value = (e.target as HTMLSelectElement).value as ImageFit;
    update((prefs) => applyValue(prefs, value));
    updateImageSizeVisibility();
  });
}

function wireImageSize(
  id: string,
  applyValue: (prefs: Preferences, value: number) => void
): void {
  el<HTMLInputElement>(id)?.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    const value = clampImageSize(parseInt(input.value, 10));
    input.value = String(value);
    update((prefs) => applyValue(prefs, value));
  });
}

/** Wires the controls once, during the setup of the preferences modal. */
export function setupCustomThemeControls(tabDeps: CustomThemeUiDeps): void {
  deps = tabDeps;

  el("pref-custom-bg-image-choose")?.addEventListener("click", (e) => {
    e.stopPropagation();
    void chooseImage((path) => update((prefs) => { prefs.customBgImage = path; }));
  });
  el("pref-custom-bg-image-remove")?.addEventListener("click", (e) => {
    e.stopPropagation();
    update((prefs) => { prefs.customBgImage = ""; });
    renderCustomThemeForm(getPreferences());
  });
  wireImagePercent("pref-custom-bg-image-opacity", (prefs, value) => { prefs.customBgImageOpacity = value; });
  wireImageFit("pref-custom-bg-image-fit", (prefs, value) => { prefs.customBgImageFit = value; });
  wireImageSize("pref-custom-bg-image-size", (prefs, value) => { prefs.customBgImageSize = value; });

  el("pref-custom-panel-image-choose")?.addEventListener("click", (e) => {
    e.stopPropagation();
    void chooseImage((path) => update((prefs) => { prefs.customPanelImage = path; }));
  });
  el("pref-custom-panel-image-remove")?.addEventListener("click", (e) => {
    e.stopPropagation();
    update((prefs) => { prefs.customPanelImage = ""; });
    renderCustomThemeForm(getPreferences());
  });
  wireImagePercent("pref-custom-panel-image-opacity", (prefs, value) => { prefs.customPanelImageOpacity = value; });
  wireImageFit("pref-custom-panel-image-fit", (prefs, value) => { prefs.customPanelImageFit = value; });
  wireImageSize("pref-custom-panel-image-size", (prefs, value) => { prefs.customPanelImageSize = value; });
}