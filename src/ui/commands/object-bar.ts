/**
 * The bar of the selected object: image, text box, shape, balloon and table.
 *
 * Le voci seguono l'elenco vero del markup — id, tipo di controllo, etichetta — e la
 * descrizione è quella che l'interfaccia già mostra: un pulsante si preme, un campo si
 * scrive. Così il modello non deve indovinare a cosa serve un nome.
 */
import type { UiCommand } from "./registry";
import { clickCommand } from "./click";
import { setInputValue } from "./value";

export const OBJECT_BAR_COMMANDS: UiCommand[] = [
  clickCommand("sh-toggle", "object-bar", "Toggle drop shadow"),
  {
    name: "sh-distance",
    area: "object-bar",
    what: "sh-distance — the value of the field",
    run: () => {
      const element = document.getElementById("sh-distance");
      if (!element) throw new Error(`no control with id "sh-distance" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sh-distance", value),
    state: () => {
      const field = document.getElementById("sh-distance") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sh-blur",
    area: "object-bar",
    what: "sh-blur — the value of the field",
    run: () => {
      const element = document.getElementById("sh-blur");
      if (!element) throw new Error(`no control with id "sh-blur" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sh-blur", value),
    state: () => {
      const field = document.getElementById("sh-blur") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sh-opacity",
    area: "object-bar",
    what: "sh-opacity — the value of the field",
    run: () => {
      const element = document.getElementById("sh-opacity");
      if (!element) throw new Error(`no control with id "sh-opacity" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sh-opacity", value),
    state: () => {
      const field = document.getElementById("sh-opacity") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sh-color",
    area: "object-bar",
    what: "Shadow color (pick a lighter tone on dark backgrounds) — the value of the field",
    run: () => {
      const element = document.getElementById("sh-color");
      if (!element) throw new Error(`no control with id "sh-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sh-color", value),
    state: () => {
      const field = document.getElementById("sh-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "sh-angle",
    area: "object-bar",
    what: "sh-angle — the value of the field",
    run: () => {
      const element = document.getElementById("sh-angle");
      if (!element) throw new Error(`no control with id "sh-angle" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("sh-angle", value),
    state: () => {
      const field = document.getElementById("sh-angle") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-width",
    area: "object-bar",
    what: "img-width — the value of the field",
    run: () => {
      const element = document.getElementById("img-width");
      if (!element) throw new Error(`no control with id "img-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-width", value),
    state: () => {
      const field = document.getElementById("img-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-height",
    area: "object-bar",
    what: "img-height — the value of the field",
    run: () => {
      const element = document.getElementById("img-height");
      if (!element) throw new Error(`no control with id "img-height" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-height", value),
    state: () => {
      const field = document.getElementById("img-height") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-x",
    area: "object-bar",
    what: "img-x — the value of the field",
    run: () => {
      const element = document.getElementById("img-x");
      if (!element) throw new Error(`no control with id "img-x" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-x", value),
    state: () => {
      const field = document.getElementById("img-x") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-y",
    area: "object-bar",
    what: "img-y — the value of the field",
    run: () => {
      const element = document.getElementById("img-y");
      if (!element) throw new Error(`no control with id "img-y" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-y", value),
    state: () => {
      const field = document.getElementById("img-y") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  // Le tre coppie X/Y degli elementi che non sono foto: escono quando l'elemento
  // è fuori dal flusso (Free), e scrivono `free` con la stessa funzione del
  // trascinamento (free-position-fields.ts).
  ...(["box", "shape", "bubble"] as const).flatMap((kind): UiCommand[] => [
    {
      name: `${kind}-x`,
      area: "object-bar",
      what: `${kind}-x — horizontal position of a free element, in pixels from the left of the text column`,
      run: () => {
        const element = document.getElementById(`${kind}-x`);
        if (!element) throw new Error(`no control with id "${kind}-x" is in the page`);
        (element as HTMLInputElement).focus();
      },
      set: (value) => setInputValue(`${kind}-x`, value),
      state: () => {
        const field = document.getElementById(`${kind}-x`) as HTMLInputElement | null;
        if (!field) return "not in the page";
        return field.value === "" ? "empty" : field.value;
      },
    },
    {
      name: `${kind}-y`,
      area: "object-bar",
      what: `${kind}-y — vertical position of a free element, in pixels below its anchor paragraph`,
      run: () => {
        const element = document.getElementById(`${kind}-y`);
        if (!element) throw new Error(`no control with id "${kind}-y" is in the page`);
        (element as HTMLInputElement).focus();
      },
      set: (value) => setInputValue(`${kind}-y`, value),
      state: () => {
        const field = document.getElementById(`${kind}-y`) as HTMLInputElement | null;
        if (!field) return "not in the page";
        return field.value === "" ? "empty" : field.value;
      },
    },
  ]),
  clickCommand("img-aspect-lock", "object-bar", "Lock Aspect Ratio"),
  {
    name: "img-radius",
    area: "object-bar",
    what: "img-radius — the value of the field",
    run: () => {
      const element = document.getElementById("img-radius");
      if (!element) throw new Error(`no control with id "img-radius" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-radius", value),
    state: () => {
      const field = document.getElementById("img-radius") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-border-style",
    area: "object-bar",
    what: "Border style — the value of the field",
    run: () => {
      const element = document.getElementById("img-border-style");
      if (!element) throw new Error(`no control with id "img-border-style" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-border-style", value),
    state: () => {
      const field = document.getElementById("img-border-style") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-border-width",
    area: "object-bar",
    what: "img-border-width — the value of the field",
    run: () => {
      const element = document.getElementById("img-border-width");
      if (!element) throw new Error(`no control with id "img-border-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-border-width", value),
    state: () => {
      const field = document.getElementById("img-border-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-border-color",
    area: "object-bar",
    what: "Border color — the value of the field",
    run: () => {
      const element = document.getElementById("img-border-color");
      if (!element) throw new Error(`no control with id "img-border-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-border-color", value),
    state: () => {
      const field = document.getElementById("img-border-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-frame-effect",
    area: "object-bar",
    what: "Frame effect — the value of the field",
    run: () => {
      const element = document.getElementById("img-frame-effect");
      if (!element) throw new Error(`no control with id "img-frame-effect" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-frame-effect", value),
    state: () => {
      const field = document.getElementById("img-frame-effect") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("img-shadow-toggle", "object-bar", "Toggle drop shadow"),
  {
    name: "img-shadow-distance",
    area: "object-bar",
    what: "img-shadow-distance — the value of the field",
    run: () => {
      const element = document.getElementById("img-shadow-distance");
      if (!element) throw new Error(`no control with id "img-shadow-distance" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-shadow-distance", value),
    state: () => {
      const field = document.getElementById("img-shadow-distance") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-shadow-blur",
    area: "object-bar",
    what: "img-shadow-blur — the value of the field",
    run: () => {
      const element = document.getElementById("img-shadow-blur");
      if (!element) throw new Error(`no control with id "img-shadow-blur" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-shadow-blur", value),
    state: () => {
      const field = document.getElementById("img-shadow-blur") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-shadow-opacity",
    area: "object-bar",
    what: "img-shadow-opacity — the value of the field",
    run: () => {
      const element = document.getElementById("img-shadow-opacity");
      if (!element) throw new Error(`no control with id "img-shadow-opacity" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-shadow-opacity", value),
    state: () => {
      const field = document.getElementById("img-shadow-opacity") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-shadow-color",
    area: "object-bar",
    what: "Shadow color (pick a lighter tone on dark backgrounds) — the value of the field",
    run: () => {
      const element = document.getElementById("img-shadow-color");
      if (!element) throw new Error(`no control with id "img-shadow-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-shadow-color", value),
    state: () => {
      const field = document.getElementById("img-shadow-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-shadow-angle",
    area: "object-bar",
    what: "img-shadow-angle — the value of the field",
    run: () => {
      const element = document.getElementById("img-shadow-angle");
      if (!element) throw new Error(`no control with id "img-shadow-angle" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-shadow-angle", value),
    state: () => {
      const field = document.getElementById("img-shadow-angle") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("img-add-caption", "object-bar", "Add a caption"),
  {
    name: "fig-caption-layout",
    area: "object-bar",
    what: "Caption position relative to the image — the value of the field",
    run: () => {
      const element = document.getElementById("fig-caption-layout");
      if (!element) throw new Error(`no control with id "fig-caption-layout" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("fig-caption-layout", value),
    state: () => {
      const field = document.getElementById("fig-caption-layout") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-caption-bg",
    area: "object-bar",
    what: "img-caption-bg — the value of the field",
    run: () => {
      const element = document.getElementById("img-caption-bg");
      if (!element) throw new Error(`no control with id "img-caption-bg" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-caption-bg", value),
    state: () => {
      const field = document.getElementById("img-caption-bg") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("img-caption-bg-clear", "object-bar", "No caption background (transparent)"),
  {
    name: "img-caption-pad-top",
    area: "object-bar",
    what: "img-caption-pad-top — the value of the field",
    run: () => {
      const element = document.getElementById("img-caption-pad-top");
      if (!element) throw new Error(`no control with id "img-caption-pad-top" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-caption-pad-top", value),
    state: () => {
      const field = document.getElementById("img-caption-pad-top") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "img-caption-pad-bottom",
    area: "object-bar",
    what: "img-caption-pad-bottom — the value of the field",
    run: () => {
      const element = document.getElementById("img-caption-pad-bottom");
      if (!element) throw new Error(`no control with id "img-caption-pad-bottom" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("img-caption-pad-bottom", value),
    state: () => {
      const field = document.getElementById("img-caption-pad-bottom") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "box-bg",
    area: "object-bar",
    what: "box-bg — the value of the field",
    run: () => {
      const element = document.getElementById("box-bg");
      if (!element) throw new Error(`no control with id "box-bg" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("box-bg", value),
    state: () => {
      const field = document.getElementById("box-bg") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("box-bg-clear", "object-bar", "No background (transparent)"),
  {
    name: "box-border-style",
    area: "object-bar",
    what: "Border stroke — the value of the field",
    run: () => {
      const element = document.getElementById("box-border-style");
      if (!element) throw new Error(`no control with id "box-border-style" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("box-border-style", value),
    state: () => {
      const field = document.getElementById("box-border-style") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "box-border-width",
    area: "object-bar",
    what: "box-border-width — the value of the field",
    run: () => {
      const element = document.getElementById("box-border-width");
      if (!element) throw new Error(`no control with id "box-border-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("box-border-width", value),
    state: () => {
      const field = document.getElementById("box-border-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "box-border-color",
    area: "object-bar",
    what: "Border color — the value of the field",
    run: () => {
      const element = document.getElementById("box-border-color");
      if (!element) throw new Error(`no control with id "box-border-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("box-border-color", value),
    state: () => {
      const field = document.getElementById("box-border-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "box-radius",
    area: "object-bar",
    what: "box-radius — the value of the field",
    run: () => {
      const element = document.getElementById("box-radius");
      if (!element) throw new Error(`no control with id "box-radius" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("box-radius", value),
    state: () => {
      const field = document.getElementById("box-radius") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "box-width",
    area: "object-bar",
    what: "box-width — the value of the field",
    run: () => {
      const element = document.getElementById("box-width");
      if (!element) throw new Error(`no control with id "box-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("box-width", value),
    state: () => {
      const field = document.getElementById("box-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-kind",
    area: "object-bar",
    what: "Shape — the value of the field",
    run: () => {
      const element = document.getElementById("shape-kind");
      if (!element) throw new Error(`no control with id "shape-kind" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-kind", value),
    state: () => {
      const field = document.getElementById("shape-kind") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-dash",
    area: "object-bar",
    what: "Pattern of the contour — the value of the field",
    run: () => {
      const element = document.getElementById("shape-dash");
      if (!element) throw new Error(`no control with id "shape-dash" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-dash", value),
    state: () => {
      const field = document.getElementById("shape-dash") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-width",
    area: "object-bar",
    what: "shape-width — the value of the field",
    run: () => {
      const element = document.getElementById("shape-width");
      if (!element) throw new Error(`no control with id "shape-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-width", value),
    state: () => {
      const field = document.getElementById("shape-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-height",
    area: "object-bar",
    what: "shape-height — the value of the field",
    run: () => {
      const element = document.getElementById("shape-height");
      if (!element) throw new Error(`no control with id "shape-height" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-height", value),
    state: () => {
      const field = document.getElementById("shape-height") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-stroke-color",
    area: "object-bar",
    what: "Colour of the contour — the value of the field",
    run: () => {
      const element = document.getElementById("shape-stroke-color");
      if (!element) throw new Error(`no control with id "shape-stroke-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-stroke-color", value),
    state: () => {
      const field = document.getElementById("shape-stroke-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-stroke-width",
    area: "object-bar",
    what: "shape-stroke-width — the value of the field",
    run: () => {
      const element = document.getElementById("shape-stroke-width");
      if (!element) throw new Error(`no control with id "shape-stroke-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-stroke-width", value),
    state: () => {
      const field = document.getElementById("shape-stroke-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-fill",
    area: "object-bar",
    what: "shape-fill — the value of the field",
    run: () => {
      const element = document.getElementById("shape-fill");
      if (!element) throw new Error(`no control with id "shape-fill" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-fill", value),
    state: () => {
      const field = document.getElementById("shape-fill") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("shape-fill-clear", "object-bar", "No separate fill: the inside takes the contour's colour"),
  {
    name: "shape-head-size",
    area: "object-bar",
    what: "shape-head-size — the value of the field",
    run: () => {
      const element = document.getElementById("shape-head-size");
      if (!element) throw new Error(`no control with id "shape-head-size" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-head-size", value),
    state: () => {
      const field = document.getElementById("shape-head-size") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-body-height",
    area: "object-bar",
    what: "shape-body-height — the value of the field",
    run: () => {
      const element = document.getElementById("shape-body-height");
      if (!element) throw new Error(`no control with id "shape-body-height" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-body-height", value),
    state: () => {
      const field = document.getElementById("shape-body-height") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-curve",
    area: "object-bar",
    what: "shape-curve — the value of the field",
    run: () => {
      const element = document.getElementById("shape-curve");
      if (!element) throw new Error(`no control with id "shape-curve" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-curve", value),
    state: () => {
      const field = document.getElementById("shape-curve") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-points",
    area: "object-bar",
    what: "shape-points — the value of the field",
    run: () => {
      const element = document.getElementById("shape-points");
      if (!element) throw new Error(`no control with id "shape-points" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-points", value),
    state: () => {
      const field = document.getElementById("shape-points") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "shape-depth",
    area: "object-bar",
    what: "shape-depth — the value of the field",
    run: () => {
      const element = document.getElementById("shape-depth");
      if (!element) throw new Error(`no control with id "shape-depth" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("shape-depth", value),
    state: () => {
      const field = document.getElementById("shape-depth") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-body",
    area: "object-bar",
    what: "Shape of the body — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-body");
      if (!element) throw new Error(`no control with id "bubble-body" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-body", value),
    state: () => {
      const field = document.getElementById("bubble-body") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-at",
    area: "object-bar",
    what: "bubble-at — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-at");
      if (!element) throw new Error(`no control with id "bubble-at" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-at", value),
    state: () => {
      const field = document.getElementById("bubble-at") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-width",
    area: "object-bar",
    what: "bubble-width — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-width");
      if (!element) throw new Error(`no control with id "bubble-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-width", value),
    state: () => {
      const field = document.getElementById("bubble-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-height",
    area: "object-bar",
    what: "bubble-height — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-height");
      if (!element) throw new Error(`no control with id "bubble-height" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-height", value),
    state: () => {
      const field = document.getElementById("bubble-height") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-bg",
    area: "object-bar",
    what: "bubble-bg — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-bg");
      if (!element) throw new Error(`no control with id "bubble-bg" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-bg", value),
    state: () => {
      const field = document.getElementById("bubble-bg") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("bubble-bg-clear", "object-bar", "No background: the contour alone"),
  {
    name: "bubble-border-style",
    area: "object-bar",
    what: "Pattern of the contour — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-border-style");
      if (!element) throw new Error(`no control with id "bubble-border-style" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-border-style", value),
    state: () => {
      const field = document.getElementById("bubble-border-style") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-border-width",
    area: "object-bar",
    what: "bubble-border-width — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-border-width");
      if (!element) throw new Error(`no control with id "bubble-border-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-border-width", value),
    state: () => {
      const field = document.getElementById("bubble-border-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-border-color",
    area: "object-bar",
    what: "Colour of the contour — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-border-color");
      if (!element) throw new Error(`no control with id "bubble-border-color" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-border-color", value),
    state: () => {
      const field = document.getElementById("bubble-border-color") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "bubble-radius",
    area: "object-bar",
    what: "bubble-radius — the value of the field",
    run: () => {
      const element = document.getElementById("bubble-radius");
      if (!element) throw new Error(`no control with id "bubble-radius" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("bubble-radius", value),
    state: () => {
      const field = document.getElementById("bubble-radius") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("tbl-row-before", "object-bar", "Add a row above"),
  clickCommand("tbl-row-after", "object-bar", "Add a row below"),
  clickCommand("tbl-row-delete", "object-bar", "Delete this row"),
  clickCommand("tbl-col-before", "object-bar", "Add a column on the left"),
  clickCommand("tbl-col-after", "object-bar", "Add a column on the right"),
  clickCommand("tbl-col-delete", "object-bar", "Delete this column"),
  {
    name: "tbl-col-width",
    area: "object-bar",
    what: "Width of the column under the caret, in percent of the text column — the neighbour gives way",
    run: () => {
      const element = document.getElementById("tbl-col-width");
      if (!element) throw new Error(`no control with id "tbl-col-width" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => {
      const wanted = Number(String(value).replace(",", "."));
      if (!Number.isFinite(wanted) || wanted < 5 || wanted > 95) {
        throw new Error(`"tbl-col-width" takes a percentage from 5 to 95, not "${value}"`);
      }
      setInputValue("tbl-col-width", wanted);
    },
    state: () => {
      const field = document.getElementById("tbl-col-width") as HTMLInputElement | null;
      if (!field) return "not in the page";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("tbl-merge", "object-bar", "Merge the selected cells into one"),
  {
    name: "tbl-valign",
    area: "object-bar",
    what: "tbl-valign — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-valign");
      if (!element) throw new Error(`no control with id "tbl-valign" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-valign", value),
    state: () => {
      const field = document.getElementById("tbl-valign") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "tbl-style",
    area: "object-bar",
    what: "tbl-style — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-style");
      if (!element) throw new Error(`no control with id "tbl-style" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-style", value),
    state: () => {
      const field = document.getElementById("tbl-style") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("tbl-split", "object-bar", "Distribute the selection into columns and rows of your choosing"),
  clickCommand("tbl-sort", "object-bar", "Sort the body rows by a column"),
  clickCommand("tbl-padding", "object-bar", "Space between the text and the cell border"),
  clickCommand("tbl-title", "object-bar", "A title above this table"),
  clickCommand("tbl-note", "object-bar", "A note below this table"),
  {
    name: "tbl-bg",
    area: "object-bar",
    what: "tbl-bg — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-bg");
      if (!element) throw new Error(`no control with id "tbl-bg" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-bg", value),
    state: () => {
      const field = document.getElementById("tbl-bg") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("tbl-bg-clear", "object-bar", "No fill"),
  clickCommand("tbl-borders", "object-bar", "Borders of the selected cells"),
  clickCommand("tbl-sum", "object-bar", "Sum of what is above (or on the left)"),
  {
    name: "tbl-fn",
    area: "object-bar",
    what: "Function to apply to a direction — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-fn");
      if (!element) throw new Error(`no control with id "tbl-fn" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-fn", value),
    state: () => {
      const field = document.getElementById("tbl-fn") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "tbl-dir",
    area: "object-bar",
    what: "Which cells the function reads — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-dir");
      if (!element) throw new Error(`no control with id "tbl-dir" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-dir", value),
    state: () => {
      const field = document.getElementById("tbl-dir") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "tbl-formula",
    area: "object-bar",
    what: "tbl-formula — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-formula");
      if (!element) throw new Error(`no control with id "tbl-formula" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-formula", value),
    state: () => {
      const field = document.getElementById("tbl-formula") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "tbl-format",
    area: "object-bar",
    what: "How the number of the cell is written — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-format");
      if (!element) throw new Error(`no control with id "tbl-format" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-format", value),
    state: () => {
      const field = document.getElementById("tbl-format") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  {
    name: "tbl-language",
    area: "object-bar",
    what: "Language of this cell's number — the value of the field",
    run: () => {
      const element = document.getElementById("tbl-language");
      if (!element) throw new Error(`no control with id "tbl-language" is in the page`);
      (element as HTMLInputElement).focus();
    },
    set: (value) => setInputValue("tbl-language", value),
    state: () => {
      const field = document.getElementById("tbl-language") as HTMLInputElement | null;
      if (!field) return "not in the page";
      if (field.type === "checkbox") return field.checked ? "checked" : "unchecked";
      return field.value === "" ? "empty" : field.value;
    },
  },
  clickCommand("tbl-formula-clear", "object-bar", "No formula"),
  clickCommand("tbl-delete", "object-bar", "Delete the whole table"),
];
