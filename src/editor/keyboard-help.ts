/** Shows the keyboard shortcuts modal. */
function showHelpModal(modal: HTMLElement): void {
  modal.classList.remove("hidden");
}

/** Hides the keyboard shortcuts modal. */
function hideHelpModal(modal: HTMLElement): void {
  modal.classList.add("hidden");
}

/** Escape closes the modal only while it is shown. */
function closeHelpOnEscape(modal: HTMLElement, e: KeyboardEvent): void {
  if (e.key === "Escape" && !modal.classList.contains("hidden")) hideHelpModal(modal);
}

export function initKeyboardHelp(): void {
  const btnHelp = document.getElementById("btn-keyboard-help");
  const modal = document.getElementById("keyboard-help-modal");
  const btnClose = document.getElementById("keyboard-help-close");
  const overlay = modal?.querySelector(".modal-overlay");

  if (!btnHelp || !modal) return;

  btnHelp.addEventListener("click", () => {
    showHelpModal(modal);
  });

  btnClose?.addEventListener("click", () => {
    hideHelpModal(modal);
  });

  overlay?.addEventListener("click", () => {
    hideHelpModal(modal);
  });

  // Escape closes the modal. The "?" key no longer opens it: the dedicated
  // toolbar button (btn-keyboard-help) is the only way to show the shortcut
  // list, so typing a question mark while writing no longer triggers it.
  document.addEventListener("keydown", (e: KeyboardEvent) => closeHelpOnEscape(modal, e));
}