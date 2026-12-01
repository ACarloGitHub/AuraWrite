/**
 * I campi dello stile della riga nella finestra Customize: smussatura, ombra,
 * cornice, effetto cornice, immagine di sfondo e opacità dell'immagine.
 *
 * Sta fuori da `color-picker.ts` perché la finestra ha già il suo (nome,
 * colori, stile di scrittura, anteprima) e questo è un blocco che si legge e si
 * rilegge da solo. Le opzioni sono quelle dell'elemento immagine: chi le
 * conosce è `image-style.ts`, qui si costruisce solo la forma.
 */
import { DEFAULT_ITEM_STYLE, type ItemStyle } from "./item-style";
import { uploadImageFile } from "./image-uploader";

export interface ItemStyleForm {
  element: HTMLElement;
  read(): ItemStyle;
}

const BORDER_STYLES = ["none", "solid", "dashed", "dotted", "double"] as const;
const FRAME_EFFECTS = ["none", "raised", "inset"] as const;

function field(label: string, control: HTMLElement): HTMLElement {
  const row = document.createElement("label");
  row.className = "cp-field";
  const text = document.createElement("span");
  text.className = "cp-field__label";
  text.textContent = label;
  row.appendChild(text);
  row.appendChild(control);
  return row;
}

function numberInput(value: number, min: number, max: number, step = 1): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.className = "cp-number";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  return input;
}

function colorInput(value: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "color";
  input.className = "cp-color";
  input.value = value;
  return input;
}

function selectInput(values: readonly string[], current: string): HTMLSelectElement {
  const select = document.createElement("select");
  select.className = "cp-style-select";
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    if (value === current) option.selected = true;
    select.appendChild(option);
  }
  return select;
}

function readNumber(input: HTMLInputElement, min: number, max: number, fallback: number): number {
  const n = Number(input.value);
  if (!isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Costruisce i campi dello stile e sa rileggere quello che l'utente ha scelto. */
export function createItemStyleForm(initial: ItemStyle): ItemStyleForm {
  const base = DEFAULT_ITEM_STYLE;
  let backgroundImage: string | null = initial.backgroundImage;

  const element = document.createElement("div");
  element.className = "cp-item-style";

  // --- forma ---
  const radius = numberInput(initial.cornerRadius, 0, 500);
  element.appendChild(field("Corner radius", radius));

  // --- ombra ---
  const shadowToggle = document.createElement("input");
  shadowToggle.type = "checkbox";
  shadowToggle.checked = initial.shadowEnabled;
  element.appendChild(field("Shadow", shadowToggle));

  const shadowBox = document.createElement("div");
  shadowBox.className = "cp-item-style__group";
  const shadowDistance = numberInput(initial.shadowDistance, 0, 100);
  const shadowBlur = numberInput(initial.shadowBlur, 0, 100);
  const shadowOpacity = numberInput(initial.shadowOpacity, 0, 100);
  const shadowAngle = numberInput(initial.shadowAngle, 0, 359);
  const shadowColor = colorInput(initial.shadowColor);
  shadowBox.appendChild(field("Distance", shadowDistance));
  shadowBox.appendChild(field("Blur", shadowBlur));
  shadowBox.appendChild(field("Opacity", shadowOpacity));
  shadowBox.appendChild(field("Angle", shadowAngle));
  shadowBox.appendChild(field("Colour", shadowColor));
  element.appendChild(shadowBox);

  const syncShadow = (): void => {
    shadowBox.hidden = !shadowToggle.checked;
  };
  shadowToggle.addEventListener("change", syncShadow);
  syncShadow();

  // --- cornice ---
  const borderWidth = numberInput(initial.borderWidth, 0, 40);
  const borderStyle = selectInput(BORDER_STYLES, initial.borderStyle);
  const borderColor = colorInput(initial.borderColor);
  element.appendChild(field("Border width", borderWidth));
  element.appendChild(field("Border style", borderStyle));
  element.appendChild(field("Border colour", borderColor));
  const frameEffect = selectInput(FRAME_EFFECTS, initial.frameEffect);
  element.appendChild(field("Frame effect", frameEffect));

  // --- immagine di sfondo ---
  const imageRow = document.createElement("div");
  imageRow.className = "cp-item-style__image";
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.className = "cp-file";
  const clearButton = document.createElement("button");
  clearButton.type = "button";
  clearButton.className = "color-picker-btn reset";
  clearButton.textContent = "Clear image";
  const imageName = document.createElement("span");
  imageName.className = "cp-field__label";
  const paintImageName = (): void => {
    imageName.textContent = backgroundImage ? backgroundImage.split(/[/\\]/).pop() || "image" : "none";
    clearButton.disabled = !backgroundImage;
  };
  paintImageName();

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const uploaded = await uploadImageFile(file);
      backgroundImage = uploaded.src;
      paintImageName();
    } catch (e) {
      console.error("[customize] image upload failed:", e);
      alert("Could not use that image.");
    } finally {
      fileInput.value = "";
    }
  });
  clearButton.addEventListener("click", () => {
    backgroundImage = null;
    paintImageName();
  });

  imageRow.appendChild(fileInput);
  imageRow.appendChild(clearButton);
  element.appendChild(field("Background image", imageRow));
  element.appendChild(field("Current", imageName));

  const imageOpacity = numberInput(initial.backgroundImageOpacity, 0, 100);
  element.appendChild(field("Image opacity", imageOpacity));

  return {
    element,
    read(): ItemStyle {
      return {
        cornerRadius: readNumber(radius, 0, 500, base.cornerRadius),
        shadowEnabled: shadowToggle.checked,
        shadowDistance: readNumber(shadowDistance, 0, 100, base.shadowDistance),
        shadowBlur: readNumber(shadowBlur, 0, 100, base.shadowBlur),
        shadowOpacity: readNumber(shadowOpacity, 0, 100, base.shadowOpacity),
        shadowColor: shadowColor.value,
        shadowAngle: readNumber(shadowAngle, 0, 359, base.shadowAngle),
        borderWidth: readNumber(borderWidth, 0, 40, base.borderWidth),
        borderColor: borderColor.value,
        borderStyle: borderStyle.value as ItemStyle["borderStyle"],
        frameEffect: frameEffect.value as ItemStyle["frameEffect"],
        backgroundImage,
        backgroundImageOpacity: readNumber(imageOpacity, 0, 100, base.backgroundImageOpacity),
      };
    },
  };
}