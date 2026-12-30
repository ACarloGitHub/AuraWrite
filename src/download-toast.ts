// download-toast.ts - Persistent download progress UI for llama.cpp / nomic
//
// Shows a fixed bottom-center card with name, progress bar,
// percent, speed, ETA, and Cancel/Retry buttons. Used by the
// embeddings tab during llama.cpp and nomic downloads.
//
// Reuses the same visual language as the other toasts in
// error-boundary.ts (info/error/success) but is intentionally
// persistent (it does not auto-dismiss) and shows a progress
// bar, not just text. The bar color is orange so it stands out
// against the gray-blue palette and does not collide with the
// green "success" toast or the red "error" toast.

import { invoke } from "@tauri-apps/api/core";

interface DownloadProgress {
  name: string;
  phase: "downloading" | "verifying" | "extracting" | "done" | "error" | "cancelled";
  bytes: number;
  total: number;
  speed_bps: number;
  eta_seconds: number;
  error?: string;
}

interface DownloadState extends DownloadProgress {
  id: string;
  toastEl: HTMLElement;
  barEl: HTMLElement;
  pctEl: HTMLElement;
  metaEl: HTMLElement;
  cancelBtn: HTMLButtonElement;
  retryBtn: HTMLButtonElement;
  closeBtn: HTMLButtonElement;
  cancelled: boolean;
  onRetry?: () => void;
  detachTimer?: ReturnType<typeof setTimeout>;
}

const STATES: Map<string, DownloadState> = new Map();
const ORDER: string[] = [];
const PENDING_RETRY: Map<string, () => void> = new Map();

function ensureContainer(): HTMLElement {
  let c = document.getElementById("download-progress-container");
  if (c) return c as HTMLElement;
  c = document.createElement("div");
  c.id = "download-progress-container";
  document.body.appendChild(c);
  return c;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatSpeed(bps: number): string {
  if (bps <= 0) return "— MB/s";
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
}

function formatEta(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

function progressPercent(bytes: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((bytes / total) * 100)) : 0;
}

function renderOne(s: DownloadState): void {
  const pct = progressPercent(s.bytes, s.total);
  s.barEl.style.width = `${pct}%`;
  s.pctEl.textContent = `${pct}%`;

  if (s.phase === "error") {
    s.barEl.classList.add("download-progress-bar--error");
    s.barEl.classList.remove("download-progress-bar--done");
    s.metaEl.textContent = s.error ? `Error: ${s.error}` : "Error";
    s.cancelBtn.style.display = "none";
    s.retryBtn.style.display = "";
    s.toastEl.classList.add("download-progress-toast--error");
    s.toastEl.classList.remove("download-progress-toast--done");
    return;
  }
  if (s.phase === "done") {
    s.barEl.style.width = "100%";
    s.barEl.classList.add("download-progress-bar--done");
    s.barEl.classList.remove("download-progress-bar--error");
    s.metaEl.textContent = `Done · ${formatBytes(s.total)}`;
    s.cancelBtn.style.display = "none";
    s.retryBtn.style.display = "none";
    s.toastEl.classList.add("download-progress-toast--done");
    s.toastEl.classList.remove("download-progress-toast--error");
    return;
  }
  if (s.phase === "cancelled") {
    s.metaEl.textContent = "Cancelled";
    s.cancelBtn.style.display = "none";
    s.retryBtn.style.display = "";
    s.toastEl.classList.add("download-progress-toast--cancelled");
    return;
  }
  s.barEl.classList.remove("download-progress-bar--done");
  s.barEl.classList.remove("download-progress-bar--error");
  s.cancelBtn.style.display = "";
  s.retryBtn.style.display = "none";
  s.toastEl.classList.remove("download-progress-toast--error");
  s.toastEl.classList.remove("download-progress-toast--done");
  s.toastEl.classList.remove("download-progress-toast--cancelled");

  if (s.phase === "verifying") {
    s.metaEl.textContent = "Verifying integrity (SHA-256)...";
    return;
  }
  if (s.phase === "extracting") {
    s.metaEl.textContent = "Extracting archive...";
    return;
  }
  s.metaEl.textContent = `${formatBytes(s.bytes)} / ${formatBytes(s.total)} · ${formatSpeed(s.speed_bps)} · ETA ${formatEta(s.eta_seconds)}`;
}

function toastMarkup(): string {
  return `
    <div class="download-progress-header">
      <span class="download-progress-name"></span>
      <button class="download-progress-close" aria-label="Dismiss"><svg class="segno-chiudi" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" /></svg></button>
    </div>
    <div class="download-progress-track">
      <div class="download-progress-bar"></div>
    </div>
    <div class="download-progress-footer">
      <span class="download-progress-pct">0%</span>
      <span class="download-progress-meta">Preparing...</span>
      <button class="download-progress-cancel" style="display:none;">Cancel</button>
      <button class="download-progress-retry" style="display:none;">Retry</button>
    </div>
  `;
}

function toastElementsOf(toastEl: HTMLElement): {
  barEl: HTMLElement;
  pctEl: HTMLElement;
  metaEl: HTMLElement;
  cancelBtn: HTMLButtonElement;
  retryBtn: HTMLButtonElement;
  closeBtn: HTMLButtonElement;
} {
  return {
    barEl: toastEl.querySelector(".download-progress-bar") as HTMLElement,
    pctEl: toastEl.querySelector(".download-progress-pct") as HTMLElement,
    metaEl: toastEl.querySelector(".download-progress-meta") as HTMLElement,
    cancelBtn: toastEl.querySelector(".download-progress-cancel") as HTMLButtonElement,
    retryBtn: toastEl.querySelector(".download-progress-retry") as HTMLButtonElement,
    closeBtn: toastEl.querySelector(".download-progress-close") as HTMLButtonElement,
  };
}

function resetForRetry(state: DownloadState): void {
  state.cancelled = false;
  state.phase = "downloading";
  state.bytes = 0;
  state.total = 0;
  state.speed_bps = 0;
  state.eta_seconds = Infinity;
  state.error = undefined;
  cancelDetach(state);
  renderOne(state);
}

function wireToastButtons(state: DownloadState): void {
  state.cancelBtn.addEventListener("click", () => {
    state.cancelled = true;
    state.phase = "cancelled";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const t = (window as any).__TAURI__;
    t?.event?.emit?.("download-cancel", { id: state.id });
    // Stop the real backend download and remove its partial files.
    void invoke("download_cancel", { id: state.id }).catch(() => {});
    renderOne(state);
  });
  state.closeBtn.addEventListener("click", () => {
    detach(state.id);
  });
  state.retryBtn.addEventListener("click", () => {
    resetForRetry(state);
    if (state.onRetry) state.onRetry();
  });
}

function attach(id: string, name: string): DownloadState {
  const container = ensureContainer();
  const toastEl = document.createElement("div");
  toastEl.className = "download-progress-toast";
  toastEl.innerHTML = toastMarkup();
  (toastEl.querySelector(".download-progress-name") as HTMLElement).textContent = name;
  const { barEl, pctEl, metaEl, cancelBtn, retryBtn, closeBtn } = toastElementsOf(toastEl);

  const pendingRetry = PENDING_RETRY.get(id);
  PENDING_RETRY.delete(id);
  const state: DownloadState = {
    id,
    name,
    phase: "downloading",
    bytes: 0,
    total: 0,
    speed_bps: 0,
    eta_seconds: Infinity,
    toastEl,
    barEl,
    pctEl,
    metaEl,
    cancelBtn,
    retryBtn,
    closeBtn,
    cancelled: false,
    onRetry: pendingRetry,
  };

  wireToastButtons(state);

  container.appendChild(toastEl);
  requestAnimationFrame(() => toastEl.classList.add("download-progress-toast--visible"));
  renderOne(state);
  return state;
}

function cancelDetach(s: DownloadState): void {
  if (s.detachTimer !== undefined) {
    clearTimeout(s.detachTimer);
    s.detachTimer = undefined;
  }
}

function scheduleDetach(s: DownloadState, delay: number): void {
  cancelDetach(s);
  s.detachTimer = setTimeout(() => detach(s.id), delay);
}

function detach(id: string): void {
  const s = STATES.get(id);
  if (!s) return;
  cancelDetach(s);
  s.toastEl.classList.add("download-progress-toast--fade");
  setTimeout(() => s.toastEl.remove(), 300);
  STATES.delete(id);
  const idx = ORDER.indexOf(id);
  if (idx >= 0) ORDER.splice(idx, 1);
}

export function updateDownloadProgress(p: DownloadProgress & { id: string }): void {
  let s = STATES.get(p.id);
  if (!s) {
    s = attach(p.id, p.name);
    STATES.set(p.id, s);
    if (!ORDER.includes(p.id)) ORDER.push(p.id);
  }
  s.phase = p.phase;
  s.bytes = p.bytes;
  s.total = p.total;
  s.speed_bps = p.speed_bps;
  s.eta_seconds = p.eta_seconds;
  if (p.error) s.error = p.error;
  cancelDetach(s);
  if (s.cancelled && p.phase === "downloading") {
    return;
  }
  renderOne(s);

  if (p.phase === "done") {
    scheduleDetach(s, 3000);
  } else if (p.phase === "error" && s.onRetry === undefined) {
    scheduleDetach(s, 12000);
  }
}

export function setDownloadRetryHandler(id: string, handler: () => void): void {
  const s = STATES.get(id);
  if (s) {
    s.onRetry = handler;
    return;
  }
  PENDING_RETRY.set(id, handler);
}

export function clearDownload(id: string): void {
  detach(id);
}
