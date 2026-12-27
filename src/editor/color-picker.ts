// ============================================================================
// Color Picker - Modal for item customization (name, bg_color, text_color)
// ============================================================================

import { escapeAttr } from "../html-escape";
import { sign } from "./signs";
import { IMAGE_EXTENSIONS, resolveImageSrc } from "./image-uploader";
import {
  parseItemBoxStyle,
  applyItemBoxStyle,
  applyItemBoxImage,
  serializeItemBoxStyle,
  DEFAULT_ITEM_BOX_STYLE,
  type ItemBoxStyle,
  type ItemBorderStyle,
} from "./item-box-style";

const PRESET_COLORS: string[] = [
  "#e74c3c", "#e67e22", "#f39c12", "#f1c40f",
  "#2ecc71", "#1abc9c", "#3498db", "#9b59b6",
  "#e91e63", "#00bcd4", "#795548", "#607d8b",
  "#ff6b6b", "#ffd93d", "#6bcb77", "#4d96ff",
];

const PRESET_TEXT_COLORS: string[] = [
  "#ffffff", "#000000", "#333333", "#e74c3c",
  "#2ecc71", "#3498db", "#9b59b6", "#f39c12",
];

const ALPHA_MAP: Record<string, number> = {
  project: 0.15,
  section: 0.12,
  document: 0.08,
  ebook: 0.12,
  reader: 0.12,
};

export interface ColorPickerOptions {
  itemType: "project" | "section" | "document" | "ebook" | "reader";
  itemId: string;
  currentName: string;
  currentBg?: string | null;
  currentText?: string | null;
  currentStyle?: string | null;
  styles?: string[];
  /** The row box style (item-box-style.ts), as stored in `box_style`. */
  currentBoxStyle?: string | null;
  /** The row element the window dresses live while it is open. */
  targetEl?: HTMLElement | null;
  /** Projects and sections can pass their look down to their children. */
  canExtendToChildren?: boolean;
  onSave: (
    newName: string,
    bgColor: string | undefined,
    textColor: string | undefined,
    selectedStyle?: string | undefined,
    boxStyleJson?: string | null,
    extendToChildren?: boolean,
  ) => Promise<void>;
  onReset: () => Promise<void>;
}

// ============================================================================
// The BOX of the row — shadow, border, corners, background image
// ============================================================================
// The Customize window dresses the row (project, section, document), not
// itself: the options are the ones of the image elements, applied through the
// custom properties of item-box-style.ts and stored per item in `box_style`.

const BORDER_STYLE_OPTIONS: ItemBorderStyle[] = ["none", "solid", "dashed", "dotted", "double"];

function clampInputNum(input: HTMLInputElement, min: number, max: number, fallback: number): number {
  const v = parseInt(input.value, 10);
  if (isNaN(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function colorPickerMarkup(
  options: ColorPickerOptions,
  showStyle: boolean | undefined,
  selectedStyle: string | undefined
): string {
  const { itemType, currentName, currentBg, currentText, canExtendToChildren, styles } = options;
  const labelMap: Record<string, string> = { project: "Project", section: "Section", document: "Document", ebook: "Ebook", reader: "Reader book" };
  return `
    <div class="color-picker-modal">
      <div class="color-picker-header">
        <span>Customize ${labelMap[itemType]}</span>
        <button class="color-picker-close" title="Close" data-cmd="customize-dialog" data-cmd-key="close"><svg class="segno-chiudi" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></svg></button>
      </div>
      <div class="color-picker-body">
        <div class="color-picker-section">
          <label>Name</label>
          <input type="text" id="cp-name" class="cp-name-input" value="${escapeAttr(currentName)}" placeholder="Enter name..." data-cmd="customize-dialog" data-cmd-key="name">
        </div>
        ${canExtendToChildren ? `
        <div class="color-picker-section">
          <label class="cp-extend">
            <input type="checkbox" id="cp-extend">
            <span>Extend to children</span>
          </label>
        </div>
        ` : ''}
        <div class="color-picker-section">
          <label>Background</label>
          <div class="color-swatches" id="cp-bg-swatches"></div>
          <div class="color-custom-row">
            <input type="color" id="cp-bg-custom" value="${currentBg || "#3498db"}" title="Custom color">
            <span class="color-custom-label">Custom</span>
          </div>
          <div class="cp-box-row cp-bg-alpha-row">
            <span>Opacity %</span>
            <input type="number" id="cp-bg-alpha" min="0" max="100" step="1" placeholder="auto">
          </div>
        </div>
        <div class="color-picker-section">
          <label>Text</label>
          <div class="color-swatches" id="cp-text-swatches"></div>
          <div class="color-custom-row">
            <input type="color" id="cp-text-custom" value="${currentText || "#ffffff"}" title="Custom text color">
            <span class="color-custom-label">Custom</span>
          </div>
        </div>
        ${writingStyleSection(showStyle, styles, selectedStyle)}
        <div class="color-picker-section">
          <label>Box</label>
${boxControlsMarkup()}
        </div>
        <div class="color-picker-preview" id="cp-preview">
          <div class="color-picker-preview-label">Preview</div>
          <div class="color-picker-preview-box" id="cp-preview-box">
            <span class="color-picker-preview-text"></span>
          </div>
        </div>
      </div>
      <div class="color-picker-footer">
        <button class="color-picker-btn reset" id="cp-reset">Reset</button>
        <button class="color-picker-btn save" id="cp-save" data-cmd="customize-dialog" data-cmd-key="save">Save</button>
      </div>
    </div>
  `;
}

function boxControlsMarkup(): string {
  return `          <div class="cp-box-controls">
            <div class="cp-box-group">
              <div class="cp-box-group__title">Corners</div>
              <div class="cp-box-row"><span>Radius</span><input type="number" id="cp-box-radius" min="0" max="24" step="1"></div>
            </div>

            <div class="cp-box-group">
              <div class="cp-box-group__title">Shadow</div>
              <div class="cp-box-row"><span>Shadow</span><input type="checkbox" id="cp-box-shadow" class="cp-box-toggle"></div>
              <div class="cp-box-row cp-box-shadow-fields"><span>Distance</span><input type="number" id="cp-box-shadow-distance" min="0" max="40" step="1"></div>
              <div class="cp-box-row cp-box-shadow-fields"><span>Blur</span><input type="number" id="cp-box-shadow-blur" min="0" max="80" step="1"></div>
              <div class="cp-box-row cp-box-shadow-fields"><span>Opacity %</span><input type="number" id="cp-box-shadow-opacity" min="0" max="100" step="1"></div>
              <div class="cp-box-row cp-box-shadow-fields"><span>Angle</span><input type="number" id="cp-box-shadow-angle" min="0" max="359" step="1"></div>
              <div class="cp-box-row cp-box-shadow-fields"><span>Color</span><input type="color" id="cp-box-shadow-color"></div>
            </div>

            <div class="cp-box-group">
              <div class="cp-box-group__title">Border</div>
              <div class="cp-box-row"><span>Width</span><input type="number" id="cp-box-border-width" min="0" max="8" step="1"></div>
              <div class="cp-box-row"><span>Style</span><select id="cp-box-border-style">${BORDER_STYLE_OPTIONS.map((b) => `<option value="${b}">${b}</option>`).join("")}</select></div>
              <div class="cp-box-row"><span>Color</span><input type="color" id="cp-box-border-color"></div>
            </div>

            <div class="cp-box-group">
              <div class="cp-box-group__title">Background image</div>
              <div class="cp-box-row"><span>Image</span><div class="cp-box-img-btns"><button type="button" id="cp-box-bg-choose">Choose…</button><button type="button" id="cp-box-bg-remove">Remove</button></div></div>
              <div class="cp-box-row"><span>Opacity %</span><input type="number" id="cp-box-bg-opacity" min="0" max="100" step="1"></div>
            </div>
          </div>`;
}

function writingStyleSection(
  showStyle: boolean | undefined,
  styles: string[] | undefined,
  selectedStyle: string | undefined
): string {
  if (!showStyle) return '';
  return `
        <div class="color-picker-section">
          <label>Writing Style</label>
          <select id="cp-style" class="cp-style-select">
            <option value="" ${!selectedStyle ? 'selected' : ''}>Template default</option>
            ${(styles || []).map(s => `<option value="${escapeAttr(s)}" ${selectedStyle === s ? 'selected' : ''}>${escapeAttr(s)}</option>`).join('')}
          </select>
        </div>
        `;
}

function createColorSwatch(
  color: string,
  cmd: string,
  selected: boolean,
  onPick: () => void
): HTMLButtonElement {
  const swatch = document.createElement("button");
  swatch.className = "color-swatch";
  // Nome per l'agente: ruolo + il colore, che è ciò che li distingue.
  swatch.dataset.cmd = cmd;
  swatch.dataset.cmdKey = color;
  if (selected) swatch.classList.add("selected");
  swatch.style.background = color;
  swatch.title = color;
  swatch.addEventListener("click", (e) => {
    e.stopPropagation();
    onPick();
  });
  return swatch;
}

function selectSwatch(container: HTMLElement, swatch: HTMLButtonElement | null): void {
  container.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("selected"));
  swatch?.classList.add("selected");
}

function syncShadowFields(overlay: HTMLElement, enabled: boolean): void {
  overlay.querySelectorAll(".cp-box-shadow-fields").forEach((el) => {
    (el as HTMLElement).hidden = !enabled;
  });
}

async function chooseBoxBackgroundImage(
  boxNow: ItemBoxStyle,
  setBoxImageUrl: (url: string) => void,
  paintBox: () => void
): Promise<void> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: false,
    filters: [{ name: "Images", extensions: [...IMAGE_EXTENSIONS] }],
  });
  if (picked && typeof picked === "string") {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const relativePath = await invoke<string>("copy_image_to_assets", { path: picked });
      boxNow.bgImage = relativePath;
      setBoxImageUrl(await resolveImageSrc(relativePath));
      paintBox();
    } catch (err) {
      console.error("[customize] failed to copy background image:", err);
    }
  }
}

function previewBackground(bg: string | undefined, bgAlpha: number | null, defaultAlpha: number): string {
  const rgb = hexToRgb(bg || "#3498db");
  const shownAlpha = bgAlpha === null ? defaultAlpha : bgAlpha / 100;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${shownAlpha})`;
}

function closeColorPickerWithoutSaving(
  overlay: HTMLElement,
  targetEl: HTMLElement | null | undefined,
  boxOriginal: ItemBoxStyle
): void {
  if (targetEl) applyItemBoxStyle(targetEl, boxOriginal);
  overlay.remove();
}

function bindColorPickerClose(overlay: HTMLElement, onClose: () => void): void {
  // Close
  overlay.querySelector(".color-picker-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    onClose();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) onClose();
  });
  document.addEventListener("keydown", function onEsc(ev) {
    if (ev.key === "Escape" && document.body.contains(overlay)) {
      document.removeEventListener("keydown", onEsc);
      onClose();
    }
  });
}

export function openColorPicker(options: ColorPickerOptions): void {
  const {
    itemType,
    currentName,
    currentBg,
    currentText,
    currentStyle,
    styles,
    currentBoxStyle,
    targetEl,
    canExtendToChildren,
    onSave,
    onReset,
  } = options;

  // Live box style: the window edits this copy and paints the row; Save
  // persists it, closing without saving puts the original back.
  const boxOriginal = parseItemBoxStyle(currentBoxStyle);
  const boxNow: ItemBoxStyle = { ...boxOriginal };
  let boxImageUrl: string | null = null;
  const paintBox = (): void => {
    if (!targetEl) return;
    applyItemBoxStyle(targetEl, boxNow);
    if (boxNow.bgImage && boxImageUrl) applyItemBoxImage(targetEl, boxNow, boxImageUrl);
  };

  let selectedBg: string | undefined = currentBg ?? undefined;
  let selectedText: string | undefined = currentText ?? undefined;
  let selectedStyle: string | undefined = currentStyle ?? undefined;
  const showStyle = (itemType === "section" || itemType === "document") && styles && styles.length > 0;

  const overlay = document.createElement("div");
  overlay.className = "color-picker-overlay active";

  const alpha = ALPHA_MAP[itemType] || 0.12;
  overlay.innerHTML = colorPickerMarkup(options, showStyle, selectedStyle);

  document.body.appendChild(overlay);

  // ---- The BOX of the row: painted live on the row, stored in `box_style`. ----
  paintBox();

  const boxNum = (
    id: string,
    min: number,
    max: number,
    fallback: number,
    apply: (v: number) => void
  ): void => {
    const input = overlay.querySelector(`#${id}`) as HTMLInputElement | null;
    if (!input) return;
    input.addEventListener("change", () => {
      apply(clampInputNum(input, min, max, fallback));
      paintBox();
    });
  };

  const boxInitNum = (id: string, value: number): void => {
    const input = overlay.querySelector(`#${id}`) as HTMLInputElement | null;
    if (input) input.value = String(value);
  };

  const boxColor = (id: string, value: string, apply: (v: string) => void): void => {
    const input = overlay.querySelector(`#${id}`) as HTMLInputElement | null;
    if (!input) return;
    input.value = value;
    input.addEventListener("input", () => {
      apply(input.value);
      paintBox();
    });
  };

  boxInitNum("cp-box-radius", boxNow.cornerRadius);
  boxNum("cp-box-radius", 0, 24, 4, (v) => { boxNow.cornerRadius = v; });

  const boxShadowToggle = overlay.querySelector("#cp-box-shadow") as HTMLInputElement | null;
  if (boxShadowToggle) {
    boxShadowToggle.checked = boxNow.shadowEnabled;
    boxShadowToggle.addEventListener("change", () => {
      boxNow.shadowEnabled = boxShadowToggle.checked;
      syncShadowFields(overlay, boxNow.shadowEnabled);
      paintBox();
    });
  }
  syncShadowFields(overlay, boxNow.shadowEnabled);

  boxInitNum("cp-box-shadow-distance", boxNow.shadowDistance);
  boxNum("cp-box-shadow-distance", 0, 40, 6, (v) => { boxNow.shadowDistance = v; });
  boxInitNum("cp-box-shadow-blur", boxNow.shadowBlur);
  boxNum("cp-box-shadow-blur", 0, 80, 12, (v) => { boxNow.shadowBlur = v; });
  boxInitNum("cp-box-shadow-opacity", boxNow.shadowOpacity);
  boxNum("cp-box-shadow-opacity", 0, 100, 30, (v) => { boxNow.shadowOpacity = v; });
  boxInitNum("cp-box-shadow-angle", boxNow.shadowAngle);
  boxNum("cp-box-shadow-angle", 0, 359, 315, (v) => { boxNow.shadowAngle = v; });
  boxColor("cp-box-shadow-color", boxNow.shadowColor, (v) => { boxNow.shadowColor = v; });

  boxInitNum("cp-box-border-width", boxNow.borderWidth);
  boxNum("cp-box-border-width", 0, 8, 0, (v) => {
    boxNow.borderWidth = v;
    if (v > 0 && boxNow.borderStyle === "none") boxNow.borderStyle = "solid";
  });

  const boxBorderStyle = overlay.querySelector("#cp-box-border-style") as HTMLSelectElement | null;
  if (boxBorderStyle) {
    boxBorderStyle.value = boxNow.borderStyle;
    boxBorderStyle.addEventListener("change", () => {
      boxNow.borderStyle = boxBorderStyle.value as ItemBorderStyle;
      if (boxNow.borderStyle !== "none" && boxNow.borderWidth === 0) {
        boxNow.borderWidth = 1;
        boxInitNum("cp-box-border-width", 1);
      }
      paintBox();
    });
  }
  boxColor("cp-box-border-color", boxNow.borderColor, (v) => { boxNow.borderColor = v; });

  const boxBgChoose = overlay.querySelector("#cp-box-bg-choose") as HTMLButtonElement | null;
  boxBgChoose?.addEventListener("click", async (e) => {
    e.stopPropagation();
    await chooseBoxBackgroundImage(
      boxNow,
      (url) => {
        boxImageUrl = url;
      },
      paintBox
    );
  });

  // The row background image needs its resolved URL on each paint.
  if (boxNow.bgImage) {
    const bgImage = boxNow.bgImage;
    void resolveImageSrc(bgImage).then((url) => {
      if (boxNow.bgImage !== bgImage) return;
      boxImageUrl = url;
      if (targetEl && url) applyItemBoxImage(targetEl, boxNow, url);
    });
  }

  const boxBgRemove = overlay.querySelector("#cp-box-bg-remove") as HTMLButtonElement | null;
  boxBgRemove?.addEventListener("click", (e) => {
    e.stopPropagation();
    boxNow.bgImage = null;
    paintBox();
  });

  boxInitNum("cp-box-bg-opacity", boxNow.bgOpacity);
  boxNum("cp-box-bg-opacity", 0, 100, 20, (v) => { boxNow.bgOpacity = v; });

  const nameInput = overlay.querySelector("#cp-name") as HTMLInputElement;
  const previewText = overlay.querySelector(".color-picker-preview-text") as HTMLSpanElement;
  previewText.textContent = currentName;

  nameInput.addEventListener("input", () => {
    previewText.textContent = nameInput.value || currentName;
  });

  // Populate bg swatches
  const bgSwatches = overlay.querySelector("#cp-bg-swatches") as HTMLDivElement;
  PRESET_COLORS.forEach((color) => {
    const swatch = createColorSwatch(color, "color-swatch-bg", color === selectedBg, () => {
      selectedBg = color;
      selectSwatch(bgSwatches, swatch);
      (overlay.querySelector("#cp-bg-custom") as HTMLInputElement).value = color;
      updatePreview();
    });
    bgSwatches.appendChild(swatch);
  });

  // Populate text swatches
  const textSwatches = overlay.querySelector("#cp-text-swatches") as HTMLDivElement;
  PRESET_TEXT_COLORS.forEach((color) => {
    const swatch = createColorSwatch(color, "color-swatch-text", color === selectedText, () => {
      selectedText = color;
      selectSwatch(textSwatches, swatch);
      (overlay.querySelector("#cp-text-custom") as HTMLInputElement).value = color;
      updatePreview();
    });
    textSwatches.appendChild(swatch);
  });

  // Custom color inputs
  const bgCustom = overlay.querySelector("#cp-bg-custom") as HTMLInputElement;
  bgCustom.addEventListener("input", () => {
    selectedBg = bgCustom.value;
    selectSwatch(bgSwatches, null);
    updatePreview();
  });

  const textCustom = overlay.querySelector("#cp-text-custom") as HTMLInputElement;
  textCustom.addEventListener("input", () => {
    selectedText = textCustom.value;
    selectSwatch(textSwatches, null);
    updatePreview();
  });

  // Opacity of the background colour: empty = the alpha the row has by type.
  const bgAlphaInput = overlay.querySelector("#cp-bg-alpha") as HTMLInputElement | null;
  if (bgAlphaInput) {
    bgAlphaInput.value = boxNow.bgAlpha === null ? "" : String(boxNow.bgAlpha);
    bgAlphaInput.addEventListener("change", () => {
      const raw = bgAlphaInput.value.trim();
      boxNow.bgAlpha = raw === "" ? null : clampInputNum(bgAlphaInput, 0, 100, 15);
      paintBox();
      updatePreview();
    });
  }

  // Style dropdown (sections only)
  if (showStyle) {
    const styleSelect = overlay.querySelector("#cp-style") as HTMLSelectElement;
    styleSelect.addEventListener("change", () => {
      selectedStyle = styleSelect.value || undefined;
    });
  }

  // Preview
  function updatePreview(): void {
    const box = overlay.querySelector("#cp-preview-box") as HTMLDivElement;
    box.style.background = previewBackground(selectedBg, boxNow.bgAlpha, alpha);
    box.style.color = selectedText || "#ffffff";
  }
  updatePreview();

  // Closing without saving puts the row back the way it was: the box style was
  // painted live, so an abandoned visit must not leave a changed row behind.
  const closeWithoutSaving = (): void => closeColorPickerWithoutSaving(overlay, targetEl, boxOriginal);
  bindColorPickerClose(overlay, closeWithoutSaving);

  // Reset: name and colours go back to the defaults, and so does the box.
  overlay.querySelector("#cp-reset")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (targetEl) applyItemBoxStyle(targetEl, { ...DEFAULT_ITEM_BOX_STYLE });
    await onReset();
    overlay.remove();
  });

  // Save
  overlay.querySelector("#cp-save")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    const newName = nameInput.value.trim();
    const extendInput = overlay.querySelector("#cp-extend") as HTMLInputElement | null;
    await onSave(
      newName || currentName,
      selectedBg,
      selectedText,
      showStyle ? selectedStyle : undefined,
      serializeItemBoxStyle(boxNow),
      !!extendInput?.checked,
    );
    overlay.remove();
  });

  nameInput.focus();
  nameInput.select();
}

// The row background does NOT live here anymore: `applyItemColors` only sets
// the custom properties (`--custom-bg`, `--custom-bg-rgb`, `--custom-text`) and
// the `has-custom-colors` class. The stylesheet composes the rest and the hover
// intensities from them — an inline background would beat the sheet and make
// every hover invisible on colored rows (the defect this fixes).
export function applyItemColors(
  el: HTMLElement,
  bgColor: string | null | undefined,
  textColor: string | null | undefined,
  _itemType: "project" | "section" | "document"
): void {
  if (bgColor) {
    const rgb = hexToRgb(bgColor);
    el.style.setProperty("--custom-bg", bgColor);
    el.style.setProperty("--custom-bg-rgb", `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    el.classList.add("has-custom-colors");
  } else {
    el.style.removeProperty("--custom-bg");
    el.style.removeProperty("--custom-bg-rgb");
    el.classList.remove("has-custom-colors");
  }

  // The custom text color travels on --custom-text: the stylesheet applies it
  // to the row name, no inline color to fight.
  if (textColor) {
    el.style.setProperty("--custom-text", textColor);
  } else {
    el.style.removeProperty("--custom-text");
  }
}

export function createColorBtn(role: string): HTMLButtonElement {
  const btn = document.createElement("button");
  // Nasce una volta per elemento a cui si attacca: il ruolo dice il tipo di riga
  // (`project-customize`, `section-customize`, …), la chiave è la riga e la mette
  // chi lo crea.
  btn.dataset.cmd = role;
  btn.className = "item-color-btn";
  btn.title = "Customize";
  // `palette` (Lucide, ISC), 24x24 al tratto 1,5 come gli altri segni della shell.
  btn.innerHTML = sign("palette");
  return btn;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}
