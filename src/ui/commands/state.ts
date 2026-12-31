/**
 * Reading back what a command did.
 *
 * The agent's answer has to state the fact, not the promise: «Pressed» alone
 * leaves the model with nothing to check, and a model with nothing to check
 * invents. These readers look at the same place the interface looks at.
 */

/** Reads an element by id, or says it is not in the page; the reader gets the element. */
function elementState(id: string, read: (element: HTMLElement) => string): () => string {
  return () => {
    const element = document.getElementById(id);
    if (!element) return "not in the page";
    return read(element);
  };
}

/** Reads one attribute of a control as one of two words: `"true"` is the first. */
function attributeState(
  id: string,
  attribute: string,
  trueWord: string,
  falseWord: string,
): () => string {
  return elementState(id, (element) =>
    element.getAttribute(attribute) === "true" ? trueWord : falseWord,
  );
}

/** A panel or a window: the `hidden` class is the truth of whether it is on screen. */
export function visibilityState(
  id: string,
  shownWord = "open",
  hiddenWord = "closed",
): () => string {
  return elementState(id, (element) =>
    element.classList.contains("hidden") ? hiddenWord : shownWord,
  );
}

/** The document's `data-theme`: absent means the light theme. */
export function themeState(): () => string {
  return () => document.documentElement.getAttribute("data-theme") || "light";
}

/**
 * A control that is on or off: `aria-pressed` is the fact, and the bar paints it. The two
 * words are the interface's own (on/off), not a promise that something ran.
 */
export function pressedState(id: string): () => string {
  return attributeState(id, "aria-pressed", "on", "off");
}

/**
 * Una scheda della toolbar: `aria-selected` è il fatto, e lo scrive il gestore delle schede.
 * Le due parole sono quelle dell'interfaccia (selected / not selected).
 */
export function selectedState(id: string): () => string {
  return attributeState(id, "aria-selected", "selected", "not selected");
}

/** The zoom, as the footer writes it (`130%`). */
export function zoomState(): () => string {
  return () => {
    const text = document.getElementById("zoom-level")?.textContent?.trim();
    return text && text.length > 0 ? text : "unknown";
  };
}