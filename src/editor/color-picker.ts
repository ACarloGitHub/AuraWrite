// ============================================================================
// Color Picker - Modal for item customization (name, bg_color, text_color)
// ============================================================================

import { escapeAttr } from "../html-escape";
import { createItemStyleForm } from "./item-style-form";
import { parseItemStyle, serializeItemStyle } from "./item-style";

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
  /** Lo stile della riga (`style_json`): solo per progetto, sezione, documento. */
  currentStyleJson?: string | null;
  onSave: (
    newName: string,
    bgColor: string | undefined,
    textColor: string | undefined,
    selectedStyle?: string | undefined,
    styleJson?: string | null
  ) => Promise<void>;
  onReset: () => Promise<void>;
}

export function openColorPicker(options: ColorPickerOptions): void {
  const { itemType, currentName, currentBg, currentText, currentStyle, styles, onSave, onReset } = options;
  const showItemStyle = itemType === "project" || itemType === "section" || itemType === "document";

  let selectedBg: string | undefined = currentBg ?? undefined;
  let selectedText: string | undefined = currentText ?? undefined;
  let selectedStyle: string | undefined = currentStyle ?? undefined;
  const showStyle = (itemType === "section" || itemType === "document") && styles && styles.length > 0;

  const overlay = document.createElement("div");
  overlay.className = "color-picker-overlay active";

  const alpha = ALPHA_MAP[itemType] || 0.12;
  const labelMap: Record<string, string> = { project: "Project", section: "Section", document: "Document", ebook: "Ebook", reader: "Reader book" };

  overlay.innerHTML = `
    <div class="color-picker-modal">
      <div class="color-picker-header">
        <span>Customize ${labelMap[itemType]}</span>
        <button class="color-picker-close" title="Close"><svg class="segno-chiudi" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></svg></button>
      </div>
      <div class="color-picker-body">
        <div class="color-picker-section">
          <label>Name</label>
          <input type="text" id="cp-name" class="cp-name-input" value="${escapeAttr(currentName)}" placeholder="Enter name...">
        </div>
        <div class="color-picker-section">
          <label>Background</label>
          <div class="color-swatches" id="cp-bg-swatches"></div>
          <div class="color-custom-row">
            <input type="color" id="cp-bg-custom" value="${currentBg || "#3498db"}" title="Custom color">
            <span class="color-custom-label">Custom</span>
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
        ${showStyle ? `
        <div class="color-picker-section">
          <label>Writing Style</label>
          <select id="cp-style" class="cp-style-select">
            <option value="" ${!selectedStyle ? 'selected' : ''}>Template default</option>
            ${(styles || []).map(s => `<option value="${escapeAttr(s)}" ${selectedStyle === s ? 'selected' : ''}>${escapeAttr(s)}</option>`).join('')}
          </select>
        </div>
        ` : ''}
        ${showItemStyle ? '<div id="cp-item-style"></div>' : ''}
        <div class="color-picker-preview" id="cp-preview">
          <div class="color-picker-preview-label">Preview</div>
          <div class="color-picker-preview-box" id="cp-preview-box">
            <span class="color-picker-preview-text"></span>
          </div>
        </div>
      </div>
      <div class="color-picker-footer">
        <button class="color-picker-btn reset" id="cp-reset">Reset</button>
        <button class="color-picker-btn save" id="cp-save">Save</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const nameInput = overlay.querySelector("#cp-name") as HTMLInputElement;
  const previewText = overlay.querySelector(".color-picker-preview-text") as HTMLSpanElement;
  previewText.textContent = currentName;

  nameInput.addEventListener("input", () => {
    previewText.textContent = nameInput.value || currentName;
  });

  // Populate bg swatches
  const bgSwatches = overlay.querySelector("#cp-bg-swatches") as HTMLDivElement;
  PRESET_COLORS.forEach((color) => {
    const swatch = document.createElement("button");
    swatch.className = "color-swatch";
    if (color === selectedBg) swatch.classList.add("selected");
    swatch.style.background = color;
    swatch.title = color;
    swatch.addEventListener("click", (e) => {
      e.stopPropagation();
      selectedBg = color;
      bgSwatches.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("selected"));
      swatch.classList.add("selected");
      (overlay.querySelector("#cp-bg-custom") as HTMLInputElement).value = color;
      updatePreview();
    });
    bgSwatches.appendChild(swatch);
  });

  // Populate text swatches
  const textSwatches = overlay.querySelector("#cp-text-swatches") as HTMLDivElement;
  PRESET_TEXT_COLORS.forEach((color) => {
    const swatch = document.createElement("button");
    swatch.className = "color-swatch";
    if (color === selectedText) swatch.classList.add("selected");
    swatch.style.background = color;
    swatch.title = color;
    swatch.addEventListener("click", (e) => {
      e.stopPropagation();
      selectedText = color;
      textSwatches.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("selected"));
      swatch.classList.add("selected");
      (overlay.querySelector("#cp-text-custom") as HTMLInputElement).value = color;
      updatePreview();
    });
    textSwatches.appendChild(swatch);
  });

  // Custom color inputs
  const bgCustom = overlay.querySelector("#cp-bg-custom") as HTMLInputElement;
  bgCustom.addEventListener("input", () => {
    selectedBg = bgCustom.value;
    bgSwatches.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("selected"));
    updatePreview();
  });

  const textCustom = overlay.querySelector("#cp-text-custom") as HTMLInputElement;
  textCustom.addEventListener("input", () => {
    selectedText = textCustom.value;
    textSwatches.querySelectorAll(".color-swatch").forEach((s) => s.classList.remove("selected"));
    updatePreview();
  });

  // Style dropdown (sections only)
  if (showStyle) {
    const styleSelect = overlay.querySelector("#cp-style") as HTMLSelectElement;
    styleSelect.addEventListener("change", () => {
      selectedStyle = styleSelect.value || undefined;
    });
  }

  const itemStyleForm = showItemStyle
    ? createItemStyleForm(parseItemStyle(options.currentStyleJson))
    : null;
  const itemStyleHost = overlay.querySelector("#cp-item-style");
  if (itemStyleForm && itemStyleHost) itemStyleHost.appendChild(itemStyleForm.element);

  // Preview
  function updatePreview(): void {
    const box = overlay.querySelector("#cp-preview-box") as HTMLDivElement;
    const rgb = hexToRgb(selectedBg || "#3498db");
    box.style.background = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
    box.style.color = selectedText || "#ffffff";
  }
  updatePreview();

  // Close
  overlay.querySelector(".color-picker-close")?.addEventListener("click", (e) => {
    e.stopPropagation();
    overlay.remove();
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });

  // Reset
  overlay.querySelector("#cp-reset")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    await onReset();
    overlay.remove();
  });

  // Save
  overlay.querySelector("#cp-save")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    const newName = nameInput.value.trim();
    await onSave(
      newName || currentName,
      selectedBg,
      selectedText,
      showStyle ? selectedStyle : undefined,
      itemStyleForm ? serializeItemStyle(itemStyleForm.read()) : undefined
    );
    overlay.remove();
  });

  nameInput.focus();
  nameInput.select();
}

export function applyItemColors(
  el: HTMLElement,
  bgColor: string | null | undefined,
  textColor: string | null | undefined
): void {
  // Il fondo non si scrive qui: la riga porta solo le variabili del colore
  // (l'alfa per tipo vive nel foglio di stile, `10-project.css`). Scriverlo
  // inline spegneva il passaggio del mouse sulle righe colorate.
  if (bgColor) {
    const rgb = hexToRgb(bgColor);
    el.style.setProperty("--custom-bg", bgColor);
    el.style.setProperty("--custom-bg-rgb", `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    el.classList.add("has-custom-colors");
  } else {
    el.style.removeProperty("--custom-bg");
    el.style.removeProperty("--custom-bg-rgb");
    el.style.removeProperty("background");
    el.classList.remove("has-custom-colors");
  }

  if (textColor) {
    el.style.setProperty("--custom-text", textColor);
    const nameEl = el.querySelector(".item-name") as HTMLElement | null;
    if (nameEl) nameEl.style.color = textColor;
  } else {
    el.style.removeProperty("--custom-text");
    const nameEl = el.querySelector(".item-name") as HTMLElement | null;
    if (nameEl) nameEl.style.removeProperty("color");
  }
}

export function createColorBtn(): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = "item-color-btn";
  btn.title = "Customize";
  // `palette` (Lucide, ISC), 24x24 al tratto 1,5 come gli altri segni della shell.
  btn.innerHTML = `<svg class="toolbar__icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/>
    <circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/>
    <circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/>
    <circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/>
    <circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>
  </svg>`;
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
