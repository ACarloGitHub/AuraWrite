// ============================================================================
// Le finestre dell'app — quelle generiche, che ogni pannello può usare.
//
// Erano nate dentro `project-dialogs.ts` perché il primo posto che ne aveva
// bisogno erano i progetti, ma non hanno niente di «project»: sono la finestra di
// conferma e quella che chiede un nome. Qui le può importare anche chi non
// c'entra con i progetti (wiki: concepts/comandi-interfaccia.md §"Le finestre
// sono parte dell'interfaccia").
//
// Tutte e due hanno i campi e i pulsanti con un nome — `data-cmd` + `data-cmd-key`
// — perché l'agente le compila e le conferma come farebbe una persona. Una
// finestra nativa (`prompt`, `alert`, `confirm`) non può: blocca la finestra e il
// comando non torna più.
// ============================================================================

import { escapeHtml } from "../html-escape";

function createDialogOverlay(html: string): HTMLDivElement {
  const overlay = document.createElement('div');
  overlay.className = 'save-dialog-overlay';
  overlay.innerHTML = html;
  document.body.appendChild(overlay);
  return overlay;
}

function nameDialogMarkup(title: string, label: string, value: string, confirm: string): string {
  return `
      <div class="save-dialog">
        <h3>${escapeHtml(title)}</h3>
        <div class="form-group">
          <label for="nd-name">${escapeHtml(label)}</label>
          <input type="text" id="nd-name" data-cmd="name-dialog" data-cmd-key="name"
                 value="${escapeHtml(value)}" autofocus>
        </div>
        <div class="save-dialog-buttons">
          <button class="save-dialog-btn" data-cmd="name-dialog" data-cmd-key="cancel" data-action="cancel">Cancel</button>
          <button class="save-dialog-btn primary" data-cmd="name-dialog" data-cmd-key="create" data-action="create">${escapeHtml(confirm)}</button>
        </div>
      </div>
    `;
}

function confirmDialogMarkup(title: string, message: string, confirmLabel: string): string {
  return `
      <div class="save-dialog">
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
        <div class="save-dialog-buttons">
          <button class="save-dialog-btn" data-cmd="confirm-dialog" data-cmd-key="cancel" data-action="cancel">Cancel</button>
          <button class="save-dialog-btn danger" data-cmd="confirm-dialog" data-cmd-key="confirm" data-action="confirm">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;
}

function bindDialogButtons(
  overlay: HTMLElement,
  onAction: (action: string | null) => void,
): void {
  overlay.querySelectorAll('.save-dialog-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      onAction(btn.getAttribute('data-action'));
    });
  });
}

function bindOverlayCancel(overlay: HTMLElement, onCancel: () => void): void {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) onCancel();
  });
}

function settleNameDialog(
  overlay: HTMLElement,
  onKey: (e: KeyboardEvent) => void,
  resolve: (value: string | null) => void,
  value: string | null,
): void {
  overlay.remove();
  document.removeEventListener('keydown', onKey);
  resolve(value);
}

function submitNameDialog(input: HTMLInputElement | null): string | null {
  const value = (input?.value ?? '').trim();
  if (!value) {
    input?.focus();
    return null;
  }
  return value;
}

function bindConfirmEscape(overlay: HTMLElement, resolve: (value: boolean) => void): void {
  const handleEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      overlay.remove();
      resolve(false);
      document.removeEventListener('keydown', handleEscape);
    }
  };
  document.addEventListener('keydown', handleEscape);
}

export function showNameDialog(options: {
  title: string;
  label: string;
  value?: string;
  confirm?: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    const overlay = createDialogOverlay(
      nameDialogMarkup(options.title, options.label, options.value ?? "", options.confirm ?? "Create"),
    );

    const input = overlay.querySelector('#nd-name') as HTMLInputElement | null;

    const finish = (value: string | null): void => {
      settleNameDialog(overlay, onKey, resolve, value);
    };
    const submit = (): void => {
      const value = submitNameDialog(input);
      if (value === null) return;
      finish(value);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(null);
      }
    };

    bindDialogButtons(overlay, (action) => {
      if (action === 'create') submit();
      else finish(null);
    });
    bindOverlayCancel(overlay, () => finish(null));
    document.addEventListener('keydown', onKey);
    input?.focus();
    input?.select();
  });
}

export function showConfirmDialog(
  title: string,
  message: string,
  confirmLabel = "OK",
): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = createDialogOverlay(confirmDialogMarkup(title, message, confirmLabel));

    // Handle button clicks
    bindDialogButtons(overlay, (action) => {
      overlay.remove();
      resolve(action === 'confirm');
    });

    // Handle overlay click (cancel)
    bindOverlayCancel(overlay, () => {
      overlay.remove();
      resolve(false);
    });

    // Handle Escape key
    bindConfirmEscape(overlay, resolve);
  });
}
