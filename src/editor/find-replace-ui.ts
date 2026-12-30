/**
 * Find & Replace bar wiring: open/close, input handling, next/prev/replace.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.6).
 */
import type { EditorView } from "prosemirror-view";
import {
  setFindQuery,
  setFindOptions,
  getFindState,
  findNext,
  findPrev,
  replaceOne,
  replaceAll,
  clearFind,
  goToFirstMatch,
} from "./find-replace";
import { closeOnEscape, setSecondaryRowOpen } from "./secondary-bar";
import { setPressed } from "../ui/pressed";

/** Paint the three rule buttons with the engine's current state. */
function syncFindRules(): void {
  const s = getFindState();
  const pressed: [string, boolean][] = [
    ["find-case", s.caseSensitive],
    ["find-word", s.wholeWord],
    ["find-regex", s.regex],
  ];
  for (const [id, on] of pressed) {
    setPressed(document.getElementById(id), on);
  }
}

export function openFindBar(): void {
  const findInput = document.getElementById("find-input") as HTMLInputElement | null;
  setSecondaryRowOpen("find", true);
  // The three rules survive the bar's close (they are the writer's choice,
  // not the bar's): the buttons must say what the engine is actually doing,
  // or the next open shows a stale face. Caught by the screenshot proof.
  syncFindRules();
  findInput?.focus();
  findInput?.select();
}

/** Close the find row and forget the search. */
function closeFindRow(view: EditorView): void {
  setSecondaryRowOpen("find", false);
  clearFind(view);
}

/** The find field: typing refreshes the query and Enter jumps to the first match. */
function wireFindInput(editorView: EditorView, findInput: HTMLInputElement | null): void {
  findInput?.addEventListener("input", () => {
    setFindQuery(findInput.value, editorView);
  });

  findInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      goToFirstMatch(editorView, true);
    }
  });
}

/** The three rule toggles: each click flips its rule and re-runs the query. */
function wireFindToggles(editorView: EditorView, findInput: HTMLInputElement | null): void {
  const toggles: { id: string; key: "caseSensitive" | "wholeWord" | "regex" }[] = [
    { id: "find-case", key: "caseSensitive" },
    { id: "find-word", key: "wholeWord" },
    { id: "find-regex", key: "regex" },
  ];
  for (const { id, key } of toggles) {
    const btn = document.getElementById(id);
    btn?.addEventListener("click", () => toggleFindRule(editorView, key, btn, findInput));
  }
}

/** One click on a rule: flip it, repaint the button, re-run the query and return to the field. */
function toggleFindRule(
  editorView: EditorView,
  key: "caseSensitive" | "wholeWord" | "regex",
  btn: HTMLElement,
  findInput: HTMLInputElement | null,
): void {
  const next = !getFindState()[key];
  setFindOptions(editorView, { [key]: next });
  setPressed(btn, next);
  if (findInput) setFindQuery(findInput.value, editorView);
  findInput?.focus();
}

/** The two replace buttons: the field's value is read when the button is pressed. */
function wireReplaceButtons(editorView: EditorView, replaceInput: HTMLInputElement | null): void {
  document.getElementById("replace-one")?.addEventListener("click", () => {
    if (replaceInput) replaceOne(editorView, replaceInput.value);
  });
  document.getElementById("replace-all")?.addEventListener("click", () => {
    if (replaceInput) replaceAll(editorView, replaceInput.value);
  });
}

export function setupFindReplaceUI(editorView: EditorView): void {
  const findInput = document.getElementById("find-input") as HTMLInputElement | null;
  const replaceInput = document.getElementById("replace-input") as HTMLInputElement | null;

  function closeFindBar(): void {
    closeFindRow(editorView);
  }

  const btnFind = document.getElementById("btn-find");
  btnFind?.addEventListener("click", () => openFindBar());

  document.getElementById("find-close")?.addEventListener("click", closeFindBar);

  wireFindInput(editorView, findInput);

  // Esc closes the row from anywhere in it (the same rule as the other rows),
  // not only from the input.
  closeOnEscape("find-bar", "btn-find", closeFindBar);

  document.getElementById("find-next")?.addEventListener("click", () => findNext(editorView));
  document.getElementById("find-prev")?.addEventListener("click", () => findPrev(editorView));

  // The three rules: each toggle re-runs the query under the new rule.
  wireFindToggles(editorView, findInput);
  wireReplaceButtons(editorView, replaceInput);
}
