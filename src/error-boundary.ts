import { CLOSE_ICON } from "./ui/close-icon";

function asyncErrorMessage(reason: unknown): string {
  const message = (reason as { message?: string } | null | undefined)?.message;
  return message || String(reason) || "Unhandled async error";
}

export function initErrorBoundaries(): void {
  window.addEventListener("error", (event: ErrorEvent) => {
    showErrorToast(event.message || "An unexpected error occurred");
    console.error("[AuraWrite] Uncaught error:", event.error || event.message);
  });

  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    const msg = asyncErrorMessage(event.reason);
    showErrorToast(msg);
    console.error("[AuraWrite] Unhandled rejection:", event.reason);
  });
}

type ToastKind = "error" | "info" | "success";

function ensureToastContainer(): HTMLElement {
  let container = document.getElementById("error-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "error-toast-container";
    document.body.appendChild(container);
  }
  return container;
}

function fadeOutToast(toast: HTMLElement): void {
  toast.classList.add("error-toast--fade");
  setTimeout(() => toast.remove(), 300);
}

function toastCloseButton(toast: HTMLElement, cancelAutoDismiss: () => void): HTMLButtonElement {
  const closeBtn = document.createElement("button");
  closeBtn.dataset.cmd = "error-toast-close";
  closeBtn.className = "error-toast-close";
  closeBtn.innerHTML = CLOSE_ICON;
  closeBtn.addEventListener("click", () => {
    fadeOutToast(toast);
    cancelAutoDismiss();
  });
  return closeBtn;
}

export function showToast(
  message: string,
  kind: ToastKind = "info",
  duration = 5000
): void {
  const container = ensureToastContainer();

  const toast = document.createElement("div");
  toast.className = `error-toast error-toast--${kind}`;
  toast.textContent = message;

  let toastTimeout: ReturnType<typeof setTimeout> | null = null;

  const closeBtn = toastCloseButton(toast, () => {
    if (toastTimeout) clearTimeout(toastTimeout);
  });

  toast.appendChild(closeBtn);
  container.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.add("error-toast--visible");
  });

  toastTimeout = setTimeout(() => {
    fadeOutToast(toast);
  }, duration);
}

export function showErrorToast(message: string, duration = 5000): void {
  showToast(message, "error", duration);
}

export function showInfoToast(message: string, duration = 5000): void {
  showToast(message, "info", duration);
}