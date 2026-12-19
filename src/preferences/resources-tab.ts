/**
 * Resources preferences tabs: Embeddings, Local Models and llama.cpp Params.
 * Extracted from main.ts (2026-08-21, refactoring plan step 1.5).
 *
 * Fixes applied during the extraction (planned):
 * - Embeddings tab: button handlers installed only ONCE (guard flag moved
 *   into this module, same behavior but now explicit and co-located).
 * - llama.cpp server status polling: the 5s setInterval now has a single
 *   instance guard (previously it relied on setup being called once; the
 *   timer is still never cleared, matching app lifetime semantics).
 */
import { invoke } from "@tauri-apps/api/core";
import { setDownloadRetryHandler } from "../download-toast";
import { formatBytes } from "../utils/format";
import { shouldShowWizard, showAIWizard } from "../setup/ai-wizard";
import { updateLlamacppServerStatusAI } from "./ai-provider-tab";
import {
  getHardwareInfo,
  listChatModels,
  getLlamaServerStatus,
  type LlamaServerStatus,
} from "../ai-panel/local-llamacpp-provider";
import { MODEL_CATALOG, recommendModelsForHardware, getRecommendedQuantization } from "../ai-panel/model-catalog";
import { showErrorToast } from "../error-boundary";
import { getCachedLlamaCppUpdate } from "../updates";

export const EMBED_ONBOARDING_KEY = "aurawrite-embeddings-onboarding-dismissed";

interface ResourceInfo {
  present: boolean;
  path: string;
  size_bytes: number;
  version: string;
  pinned_version?: string;
  update_available?: boolean;
  license: string;
  download_url: string;
}
interface ResourcesStatus {
  llamacpp: ResourceInfo;
  llamacpp_embeddings: ResourceInfo;
  llamacpp_ocr?: ResourceInfo;
  nomic: ResourceInfo;
  ollama_installed: boolean;
  ollama_path: string;
  data_dir: string;
  platform: string;
  arch: string;
}

async function refreshEmbeddingsStatus(): Promise<ResourcesStatus | null> {
  try {
    return (await invoke("resources_get_status")) as ResourcesStatus;
  } catch (e) {
    console.warn("[embeddings] status failed:", e);
    return null;
  }
}

function applyEmbeddingsStatus(status: ResourcesStatus): void {
  const llamaStatus = document.getElementById("embed-llamacpp-status");
  const llamaMeta = document.getElementById("embed-llamacpp-meta");
  const llamaDownload = document.getElementById("embed-llamacpp-download") as HTMLButtonElement | null;
  const llamaRemove = document.getElementById("embed-llamacpp-remove") as HTMLButtonElement | null;
  const nomicStatus = document.getElementById("embed-nomic-status");
  const nomicMeta = document.getElementById("embed-nomic-meta");
  const nomicDownload = document.getElementById("embed-nomic-download") as HTMLButtonElement | null;
  const nomicRemove = document.getElementById("embed-nomic-remove") as HTMLButtonElement | null;

  if (llamaStatus) llamaStatus.textContent = `Status: ${status.llamacpp_embeddings.present ? "installed" : "not installed"} (${status.platform}/${status.arch})`;
  if (llamaMeta) {
    const emb = status.llamacpp_embeddings;
    if (!emb.present) {
      llamaMeta.textContent = `Will download: ${emb.download_url}`;
    } else if (emb.update_available) {
      llamaMeta.textContent = `Installed: ${emb.version || "unknown"} · Update available: ${emb.pinned_version || "?"} · Size: ${formatBytes(emb.size_bytes)}`;
    } else {
      llamaMeta.textContent = `Version: ${emb.version} · Size: ${formatBytes(emb.size_bytes)}`;
    }
  }
  if (llamaDownload) {
    const emb = status.llamacpp_embeddings;
    llamaDownload.style.display = !emb.present || emb.update_available ? "" : "none";
    llamaDownload.textContent = emb.update_available ? "Update llama.cpp (embeddings)" : "Download llama.cpp (embeddings)";
  }
  if (llamaRemove) llamaRemove.style.display = status.llamacpp_embeddings.present ? "" : "none";

  if (nomicStatus) nomicStatus.textContent = `Status: ${status.nomic.present ? "installed" : "not installed"}`;
  if (nomicMeta) nomicMeta.textContent = status.nomic.present ? `Version: ${status.nomic.version} · Size: ${formatBytes(status.nomic.size_bytes)}` : `Will download: ${status.nomic.download_url}`;
  if (nomicDownload) nomicDownload.style.display = status.nomic.present ? "none" : "";
  if (nomicRemove) nomicRemove.style.display = status.nomic.present ? "" : "none";
}

export async function setupEmbeddingsTab(): Promise<void> {
  const status = await refreshEmbeddingsStatus();
  if (!status) return;

  const removeAll = document.getElementById("embed-remove-all") as HTMLButtonElement | null;
  const reshowOnboarding = document.getElementById("embed-reshow-onboarding") as HTMLButtonElement | null;
  applyEmbeddingsStatus(status);
  installEmbeddingsButtonHandlers();
  removeAll?.addEventListener("click", async () => {
    if (!window.confirm("Remove all local AI resources (llama.cpp, embeddings, nomic)? You can re-download at any time.")) return;
    await invoke("resources_remove_all");
    await setupEmbeddingsTab();
  });
  reshowOnboarding?.addEventListener("click", () => {
    localStorage.removeItem(EMBED_ONBOARDING_KEY);
    maybeShowEmbeddingsOnboarding();
  });
}

function wireEmbeddingsDownload(
  button: HTMLButtonElement,
  command: string,
  retryKey: string,
  idleLabel: string,
): void {
  button.addEventListener("click", async () => {
    button.disabled = true;
    setDownloadRetryHandler(retryKey, () => {
      button.click();
    });
    try {
      if (command === "resources_download_llamacpp") {
        await invoke("llamacpp_stop_embeddings_server").catch(() => {});
      }
      await invoke(command);
      await setupEmbeddingsTab();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[${retryKey}] download failed:`, msg);
    } finally {
      button.disabled = false;
      button.textContent = idleLabel;
    }
  });
}

let embeddingsButtonHandlersInstalled = false;
function installEmbeddingsButtonHandlers(): void {
  if (embeddingsButtonHandlersInstalled) return;
  embeddingsButtonHandlersInstalled = true;
  const llamaDownload = document.getElementById("embed-llamacpp-download") as HTMLButtonElement | null;
  const llamaRemove = document.getElementById("embed-llamacpp-remove") as HTMLButtonElement | null;
  const nomicDownload = document.getElementById("embed-nomic-download") as HTMLButtonElement | null;
  const nomicRemove = document.getElementById("embed-nomic-remove") as HTMLButtonElement | null;

  if (llamaDownload) {
    wireEmbeddingsDownload(
      llamaDownload,
      "resources_download_llamacpp",
      "llamacpp",
      "Download llama.cpp (embeddings)",
    );
  }
  llamaRemove?.addEventListener("click", async () => {
    if (!window.confirm("Remove llama.cpp (embeddings)? You can re-download it at any time.")) return;
    await invoke("resources_remove_llamacpp_embeddings");
    await setupEmbeddingsTab();
  });
  if (nomicDownload) {
    wireEmbeddingsDownload(nomicDownload, "resources_download_nomic", "nomic", "Download nomic");
  }
  nomicRemove?.addEventListener("click", async () => {
    if (!window.confirm("Remove nomic? You can re-download it at any time.")) return;
    await invoke("resources_remove_nomic");
    await setupEmbeddingsTab();
  });
}

function dismissEmbeddingsOnboarding(download: boolean): void {
  localStorage.setItem(EMBED_ONBOARDING_KEY, "1");
  const modal = document.getElementById("embeddings-onboarding-modal")!;
  modal.classList.add("hidden");
  if (download) {
    Promise.allSettled([
      invoke("resources_download_llamacpp"),
      invoke("resources_download_nomic"),
    ])
      .then(() => setupEmbeddingsTab())
      .catch((e) => console.warn("[embeddings onboarding] download failed:", e));
  }
  // After embeddings wizard is dismissed, show AI wizard if needed
  if (shouldShowWizard()) {
    showAIWizard();
  }
}

export function maybeShowEmbeddingsOnboarding(): void {
  if (localStorage.getItem(EMBED_ONBOARDING_KEY)) return;
  const modal = document.getElementById("embeddings-onboarding-modal");
  if (!modal) return;
  modal.classList.remove("hidden");

  document.getElementById("embeddings-onboarding-close")?.addEventListener("click", () => dismissEmbeddingsOnboarding(false));
  document.getElementById("embeddings-onboarding-skip")?.addEventListener("click", () => dismissEmbeddingsOnboarding(false));
  document.getElementById("embeddings-onboarding-download")?.addEventListener("click", () => dismissEmbeddingsOnboarding(true));
}

async function loadModelsDirectory(): Promise<void> {
  try {
    const currentDir = await invoke<string>("resources_get_models_dir");
    const dirInput = document.getElementById("local-models-dir") as HTMLInputElement;
    if (dirInput) dirInput.value = currentDir;
  } catch (e) {
    console.warn("[models-dir] failed to get models dir:", e);
  }
}

function wireModelsDirectoryControls(): void {
  document.getElementById("local-models-dir-browse")?.addEventListener("click", async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({ directory: true, multiple: false });
    if (!selected || typeof selected !== "string") return;
    try {
      const newDir = await invoke<string>("resources_set_models_dir", { path: selected });
      const dirInput = document.getElementById("local-models-dir") as HTMLInputElement;
      if (dirInput) dirInput.value = newDir;
      await refreshLocalModelList();
    } catch (e) {
      showErrorToast("Failed to set models directory: " + (e instanceof Error ? e.message : String(e)));
    }
  });

  document.getElementById("local-models-dir-reset")?.addEventListener("click", async () => {
    try {
      const defaultDir = await invoke<string>("resources_reset_models_dir");
      const dirInput = document.getElementById("local-models-dir") as HTMLInputElement;
      if (dirInput) dirInput.value = defaultDir;
      await refreshLocalModelList();
    } catch (e) {
      showErrorToast("Failed to reset models directory: " + (e instanceof Error ? e.message : String(e)));
    }
  });
}

async function downloadModelFromUrl(): Promise<void> {
  const urlInput = document.getElementById("local-model-url") as HTMLInputElement;
  const idInput = document.getElementById("local-model-url-id") as HTMLInputElement;
  const url = urlInput.value.trim();
  const id = idInput.value.trim();
  if (!url || !id) {
    showErrorToast("Please provide both a URL and a Model ID.");
    return;
  }
  if (!url.toLowerCase().endsWith(".gguf")) {
    showErrorToast("The URL must point to a .gguf file.");
    return;
  }
  const filename = url.split("/").pop() || `${id}.gguf`;
  setDownloadRetryHandler(id, () => {
    (document.getElementById("local-model-url-download") as HTMLButtonElement)?.click();
  });
  try {
    await invoke("resources_download_chat_model", { modelId: id, url, filename, mmprojUrl: null, mmprojFilename: null, sha256: null, mmprojSha256: null });
    urlInput.value = "";
    idInput.value = "";
    await refreshLocalModelList();
  } catch (e) {
    showErrorToast("Download failed: " + (e instanceof Error ? e.message : String(e)));
  }
}

async function registerModelFromPath(): Promise<void> {
  const pathInput = document.getElementById("local-model-path") as HTMLInputElement;
  const idInput = document.getElementById("local-model-path-id") as HTMLInputElement;
  const filePath = pathInput.value.trim();
  const id = idInput.value.trim();
  if (!filePath || !id) {
    showErrorToast("Please provide both a file path and a Model ID.");
    return;
  }
  try {
    const valid = await invoke("resources_verify_model", { filePath }) as boolean;
    if (!valid) {
      showErrorToast("The file does not appear to be a valid GGUF model.");
      return;
    }
    await invoke("resources_register_local_model", { modelId: id, filePath });
    pathInput.value = "";
    idInput.value = "";
    await refreshLocalModelList();
  } catch (e) {
    showErrorToast("Registration failed: " + (e instanceof Error ? e.message : String(e)));
  }
}

async function downloadLlamacppVariant(): Promise<void> {
  const select = document.getElementById("local-llamacpp-variant-select") as HTMLSelectElement;
  let variant = select.value;
  if (variant === "auto") {
    const hw = await getHardwareInfo();
    variant = hw.recommended_llamacpp_variant || "cpu";
  }
  const btn = document.getElementById("local-llamacpp-download-variant") as HTMLButtonElement;
  btn.disabled = true;
  btn.textContent = "Downloading...";
  setDownloadRetryHandler("llamacpp-" + variant, () => {
    btn?.click();
  });
  try {
    try {
      const status = await getLlamaServerStatus();
      if (status.running) await invoke("llamacpp_stop_server");
    } catch {
      // Server not running or status unavailable: nothing to stop.
    }
    await invoke("resources_download_llamacpp_variant", { variant });
    await refreshLlamacppVariant();
  } catch (e) {
    showErrorToast("Download failed: " + (e instanceof Error ? e.message : String(e)));
  } finally {
    btn.disabled = false;
    btn.textContent = "Download llama.cpp variant";
  }
}

export async function setupLocalModelsTab(): Promise<void> {
  await loadModelsDirectory();
  wireModelsDirectoryControls();

  await refreshHardwareInfo();
  await refreshLocalModelList();
  await refreshLocalModelCatalog();
  await refreshLlamacppVariant();

  document.getElementById("local-hardware-refresh")?.addEventListener("click", async () => {
    await refreshHardwareInfo();
    await refreshLocalModelCatalog();
  });
  document.getElementById("local-model-url-download")?.addEventListener("click", downloadModelFromUrl);
  document.getElementById("local-model-path-register")?.addEventListener("click", registerModelFromPath);
  document.getElementById("local-llamacpp-download-variant")?.addEventListener("click", downloadLlamacppVariant);
}

async function refreshHardwareInfo(): Promise<void> {
  const el = document.getElementById("local-hardware-info");
  if (!el) return;
  try {
    const hw = await getHardwareInfo();
    const gpus = hw.gpus.map((g) => `${g.vendor} ${g.model} (${formatBytes(g.vram_bytes)} VRAM, ${g.backend})`).join(", ") || "None detected";
    el.innerHTML = `<strong>OS:</strong> ${hw.os}/${hw.arch} &nbsp;|&nbsp; <strong>RAM:</strong> ${formatBytes(hw.ram_total_bytes)} total, ${formatBytes(hw.ram_available_bytes)} available &nbsp;|&nbsp; <strong>GPU:</strong> ${gpus} &nbsp;|&nbsp; <strong>Disk:</strong> ${formatBytes(hw.disk_free_bytes)} free of ${formatBytes(hw.disk_total_bytes)} &nbsp;|&nbsp; <strong>Recommended:</strong> ${hw.recommended_llamacpp_variant}`;
  } catch (e) {
    el.textContent = "Failed to detect hardware: " + (e instanceof Error ? e.message : String(e));
  }
}

async function refreshLocalModelList(): Promise<void> {
  const container = document.getElementById("local-model-list");
  if (!container) return;
  try {
    const models = await listChatModels();
    if (models.length === 0) {
      container.innerHTML = '<p class="preference-hint">No models downloaded yet. Choose one from the catalog above or provide a URL.</p>';
      return;
    }
    container.innerHTML = models.map((m) => `
      <div class="preference-row" style="margin-bottom:8px;padding:8px;border:1px solid var(--border-color);border-radius:4px;">
        <div style="flex:1;">
          <strong>${m.id}</strong> &nbsp; ${m.filename} &nbsp; ${formatBytes(m.size_bytes)}
          ${m.mmproj_present ? ' &nbsp; <span style="color:#4caf50;">+ mmproj</span>' : ''}
        </div>
        <button data-cmd="local-model-remove" data-cmd-key="${m.id}" class="pref-btn pref-btn-danger local-model-remove" data-model-id="${m.id}">Remove</button>
      </div>
    `).join("");
    container.querySelectorAll(".local-model-remove").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const modelId = (btn as HTMLElement).dataset.modelId || "";
        try {
          await invoke("resources_remove_chat_model", { modelId });
          await refreshLocalModelList();
          await refreshLocalModelCatalog();
        } catch (e) {
          showErrorToast("Failed to remove model: " + (e instanceof Error ? e.message : String(e)));
        }
      });
    });
  } catch (e) {
    container.innerHTML = '<p class="preference-hint">Error loading models: ' + (e instanceof Error ? e.message : String(e)) + '</p>';
  }
}

function catalogCardHtml(
  model: (typeof MODEL_CATALOG)[number],
  isRecommended: boolean,
  isDownloaded: boolean,
  bestQuant: ReturnType<typeof getRecommendedQuantization>,
  vram: number,
  ram: number,
): string {
  const canFit = model.quantizations.some((q) =>
    q.recommended_vram_bytes <= vram || (vram === 0 && q.recommended_ram_bytes <= ram)
  );
  if (!canFit && vram > 0) return "";

  return `
        <div class="catalog-model-card" data-model-id="${model.id}" style="margin-bottom:12px;padding:10px;border:1px solid var(--border-color);border-radius:6px;${isRecommended ? 'border-color:#4caf50;' : ''}${isDownloaded ? 'background:rgba(76,175,80,0.08);' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div>
              <strong>${model.name}</strong>
              ${isRecommended ? '<span style="color:#4caf50;">★ Recommended</span>' : ''}
              ${isDownloaded ? '<span style="color:#4caf50;">✓ Downloaded</span>' : ''}
              <br><span class="preference-hint">${model.description}</span>
              <br><span class="preference-hint">${model.total_params} params · ${model.architecture} · ${model.context_length.toLocaleString()} ctx · ${model.license}</span>
            </div>
          </div>
          <div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;" class="catalog-quant-group" data-model-id="${model.id}">
            ${model.quantizations
              .filter((q) => q.recommended_vram_bytes <= vram || (vram === 0 && q.recommended_ram_bytes <= ram))
              .map((q) => `
                <button data-cmd="catalog-quant" data-cmd-key="${model.id}:${q.id}" class="pref-btn catalog-quant-btn${bestQuant && bestQuant.id === q.id ? ' pref-btn-primary' : ''}" data-model-id="${model.id}" data-quant-id="${q.id}" data-url="${q.url}" data-filename="${q.filename}" data-quant-name="${q.name}" data-model-name="${model.name}" data-size="${q.size_bytes}">${q.name}</button>
              `).join("")}
          </div>
          ${model.is_multimodal ? '<span class="preference-hint" style="color:#ff9800;">⚡ Multimodal (vision + audio) — mmproj will be downloaded automatically</span>' : ''}
          <div class="catalog-confirm-area" id="catalog-confirm-${model.id}" style="display:none;margin-top:8px;padding:8px;background:var(--color-surface,rgba(0,0,0,0.05));border-radius:4px;"></div>
        </div>
      `;
}

function renderLocalModelCatalog(
  container: HTMLElement,
  vram: number,
  ram: number,
  recommended: ReturnType<typeof recommendModelsForHardware>,
  downloadedIds: Set<string>,
): void {
  container.innerHTML = MODEL_CATALOG.map((model) => {
    const isRecommended = recommended.some((r) => r.id === model.id);
    const isDownloaded = downloadedIds.has(model.id);
    const bestQuant = getRecommendedQuantization(model, vram, ram);
    return catalogCardHtml(model, isRecommended, isDownloaded, bestQuant, vram, ram);
  }).join("");
}

function showCatalogQuantConfirm(btn: HTMLElement): void {
  const modelId = btn.dataset.modelId || "";
  const url = btn.dataset.url || "";
  const filename = btn.dataset.filename || "";
  const quantName = btn.dataset.quantName || "";
  const modelName = btn.dataset.modelName || "";
  const sizeBytes = parseInt(btn.dataset.size || "0");

  // Deselect all quant buttons in this model card
  const card = btn.closest(".catalog-model-card");
  card?.querySelectorAll(".catalog-quant-btn").forEach((b) => b.classList.remove("pref-btn-primary"));
  btn.classList.add("pref-btn-primary");

  // Show confirmation area
  const confirmArea = document.getElementById(`catalog-confirm-${modelId}`);
  if (confirmArea) {
    confirmArea.style.display = "block";
    confirmArea.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div>
                <strong>Download ${modelName} (${quantName})?</strong><br>
                <span class="preference-hint">${formatBytes(sizeBytes)} — ${url.split('/').pop()}</span>
              </div>
              <button class="pref-btn pref-btn-primary catalog-confirm-download" data-model-id="${modelId}" data-url="${url}" data-filename="${filename}" data-quant-name="${quantName}">Download</button>
            </div>
          `;
    const confirmBtn = confirmArea.querySelector(".catalog-confirm-download");
    if (confirmBtn) {
      (confirmBtn as HTMLButtonElement).addEventListener("click", () => {
        void downloadCatalogModel(confirmBtn as HTMLButtonElement, modelId, url, filename);
      });
    }
  }
}

async function downloadCatalogModel(
  confirmBtn: HTMLButtonElement,
  modelId: string,
  url: string,
  filename: string,
): Promise<void> {
  const model = MODEL_CATALOG.find((m) => m.id === modelId);
  const mmprojUrl = model?.mmproj_url || null;
  const mmprojFilename = model?.mmproj_filename || null;
  const mmprojSha256 = model?.mmproj_sha256 || null;
  const quant = model?.quantizations.find((q) => q.url === url);
  const sha256 = quant?.sha256 || null;
  confirmBtn.disabled = true;
  confirmBtn.textContent = "Downloading...";
  setDownloadRetryHandler(modelId, () => {
    confirmBtn.click();
  });
  try {
    await invoke("resources_download_chat_model", {
      modelId,
      url,
      filename,
      mmprojUrl,
      mmprojFilename,
      sha256,
      mmprojSha256,
    });
    confirmBtn.textContent = "✓ Done";
    await refreshLocalModelList();
    await refreshLocalModelCatalog();
  } catch (e) {
    confirmBtn.textContent = "Failed";
    showErrorToast("Download failed: " + (e instanceof Error ? e.message : String(e)));
    setTimeout(() => {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "Download";
    }, 2000);
  }
}

async function refreshLocalModelCatalog(): Promise<void> {
  const container = document.getElementById("local-model-catalog");
  if (!container) return;
  try {
    const hw = await getHardwareInfo();
    const vram = hw.gpus.length > 0 ? hw.gpus[0].vram_bytes : 0;
    const ram = hw.ram_total_bytes;
    const recommended = recommendModelsForHardware(vram, ram);
    const downloaded = await listChatModels();
    const downloadedIds = new Set(downloaded.map((m) => m.id));

    renderLocalModelCatalog(container, vram, ram, recommended, downloadedIds);

    container.querySelectorAll(".catalog-quant-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        showCatalogQuantConfirm(btn as HTMLElement);
      });
    });
  } catch (e) {
    container.innerHTML = '<p class="preference-hint">Error loading catalog: ' + (e instanceof Error ? e.message : String(e)) + '</p>';
  }
}

async function refreshLlamacppVariant(): Promise<void> {
  const el = document.getElementById("local-llamacpp-variant");
  if (!el) return;
  try {
    const variant = await invoke("resources_llamacpp_variant") as string;
    let line = `llama.cpp variant installed: ${variant}`;
    try {
      const status = await invoke("resources_get_status") as ResourcesStatus;
      const ai = status.llamacpp;
      if (ai.update_available) {
        line = `llama.cpp ${ai.version || "unknown"} installed · Update available: ${ai.pinned_version || "?"}`;
      } else if (ai.present && ai.version && ai.pinned_version) {
        line = `llama.cpp variant installed: ${variant} · ${ai.version}`;
      }
    } catch {
      // Version info unavailable: keep the variant-only label.
    }
    el.textContent = line;
  } catch {
    el.textContent = "llama.cpp not installed yet";
  }
  const upstream = document.getElementById("local-llamacpp-upstream");
  if (upstream) {
    const info = getCachedLlamaCppUpdate();
    upstream.textContent = info
      ? `Upstream llama.cpp ${info.latest_tag} is available (this app pins ${info.pinned_version}); it arrives with an AuraWrite release.`
      : "";
  }
}

function saveLlamacppParams(): void {
  const val = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement)?.value || "";
  localStorage.setItem("aurawrite-llamacpp-ctx-size", val("llamacpp-ctx-size"));
  localStorage.setItem("aurawrite-llamacpp-ngl", val("llamacpp-ngl"));
  if (val("llamacpp-ngl-custom")) {
    localStorage.setItem("aurawrite-llamacpp-ngl-custom", val("llamacpp-ngl-custom"));
  }
  localStorage.setItem("aurawrite-llamacpp-fit-target", val("llamacpp-fit-target"));
  localStorage.setItem("aurawrite-llamacpp-cache-type-k", val("llamacpp-cache-type-k"));
  localStorage.setItem("aurawrite-llamacpp-cache-type-v", val("llamacpp-cache-type-v"));
  localStorage.setItem("aurawrite-llamacpp-flash-attn", val("llamacpp-flash-attn"));
  localStorage.setItem("aurawrite-llamacpp-threads", val("llamacpp-threads"));
  localStorage.setItem("aurawrite-llamacpp-port", val("llamacpp-port"));
  localStorage.setItem("aurawrite-llamacpp-batch-size", val("llamacpp-batch-size"));
}

function wireLlamacppParamSaves(
  nglSelect: HTMLSelectElement,
  nglCustom: HTMLInputElement,
): void {
  if (nglSelect && nglCustom) {
    nglSelect.addEventListener("change", () => {
      nglCustom.style.display = nglSelect.value === "custom" ? "" : "none";
      saveLlamacppParams();
    });
  }

  // Save all llamacpp params to localStorage when they change
  document.querySelectorAll(
    "#llamacpp-ctx-size, #llamacpp-ngl-custom, #llamacpp-fit-target, #llamacpp-cache-type-k, #llamacpp-cache-type-v, #llamacpp-flash-attn, #llamacpp-threads, #llamacpp-port, #llamacpp-batch-size",
  ).forEach((el) => {
    el.addEventListener("change", saveLlamacppParams);
    el.addEventListener("input", saveLlamacppParams);
  });
}

async function startLlamacppServer(
  nglSelect: HTMLSelectElement,
  nglCustom: HTMLInputElement,
): Promise<void> {
  const startBtn = document.getElementById("llamacpp-start-server") as HTMLButtonElement | null;
  if (startBtn) {
    startBtn.disabled = true;
    startBtn.textContent = "Starting...";
  }
  try {
    const modelPath = (document.getElementById("pref-ai-model") as HTMLInputElement | null)?.value?.trim();
    if (!modelPath) {
      showErrorToast("No model selected. Please select a model in the AI Provider tab first.");
      return;
    }
    const nglValue = nglSelect?.value === "custom" ? nglCustom?.value : nglSelect?.value;
    let mmprojPath: string | null = null;
    try {
      const models = await invoke("resources_list_chat_models") as Array<{ path: string; mmproj_path: string | null }>;
      const matched = models.find((m) => m.path === modelPath);
      mmprojPath = matched?.mmproj_path || null;
    } catch {
      // ignore
    }
    const result = await invoke("llamacpp_spawn_server", {
      modelPath,
      port: parseInt(localStorage.getItem("aurawrite-llamacpp-port") || "11435"),
      ctxSize: parseInt(localStorage.getItem("aurawrite-llamacpp-ctx-size") || "4096"),
      ngl: nglValue || "all",
      flashAttn: localStorage.getItem("aurawrite-llamacpp-flash-attn") || "auto",
      cacheTypeK: localStorage.getItem("aurawrite-llamacpp-cache-type-k") || "f16",
      cacheTypeV: localStorage.getItem("aurawrite-llamacpp-cache-type-v") || "f16",
      threads: parseInt(localStorage.getItem("aurawrite-llamacpp-threads") || "0") || null,
      mmprojPath,
      noMmprojOffload: false,
      fitTarget: parseInt(localStorage.getItem("aurawrite-llamacpp-fit-target") || "1024") || 1024,
    });
    const status = result as { running: boolean; pid: number | null; port: number | null; model_path: string | null };
    updateLlamacppServerStatus(status);
    if (!status.running) {
      showErrorToast("Server failed to start. Check the server status and try again.");
    }
  } catch (e) {
    showErrorToast("Failed to start server: " + (e instanceof Error ? e.message : String(e)));
  } finally {
    if (startBtn) {
      startBtn.disabled = false;
      startBtn.textContent = "Start server";
    }
  }
}

async function refreshLlamacppServerStatus(): Promise<void> {
  try {
    const status = await getLlamaServerStatus();
    updateLlamacppServerStatus(status);
  } catch {
    // Server not started yet, that's fine
  }
}

export function setupLlamacppParamsTab(): void {
  const nglSelect = document.getElementById("llamacpp-ngl") as HTMLSelectElement;
  const nglCustom = document.getElementById("llamacpp-ngl-custom") as HTMLInputElement;
  wireLlamacppParamSaves(nglSelect, nglCustom);

  document.getElementById("llamacpp-start-server")?.addEventListener("click", () => {
    void startLlamacppServer(nglSelect, nglCustom);
  });

  document.getElementById("llamacpp-stop-server")?.addEventListener("click", async () => {
    try {
      await invoke("llamacpp_stop_server");
      updateLlamacppServerStatus({ running: false, pid: null, port: null, model_path: null });
    } catch (e) {
      console.error("[llamacpp] stop failed:", e);
    }
  });

  // Initial status check
  void refreshLlamacppServerStatus();

  // Periodic status polling every 5 seconds.
  // FIX (refactoring plan step 1.5): guard against multiple intervals if this
  // setup function is ever called more than once.
  if (!llamacppStatusTimer) {
    llamacppStatusTimer = setInterval(() => {
      void refreshLlamacppServerStatus();
    }, 5000);
  }
}

let llamacppStatusTimer: ReturnType<typeof setInterval> | null = null;

function updateLlamacppServerStatus(status: LlamaServerStatus): void {
  const el = document.getElementById("llamacpp-server-status");
  const startBtn = document.getElementById("llamacpp-start-server") as HTMLButtonElement | null;
  const stopBtn = document.getElementById("llamacpp-stop-server") as HTMLButtonElement | null;
  if (!el) return;
  if (status.running) {
    el.innerHTML = `<span style="color:#4caf50;">● Running</span> (PID ${status.pid}, port ${status.port})<br>Model: ${status.model_path || "unknown"}`;
    if (startBtn) startBtn.style.display = "none";
    if (stopBtn) stopBtn.style.display = "";
  } else {
    el.innerHTML = '<span style="color:#999;">○ Not running</span>';
    if (startBtn) startBtn.style.display = "";
    if (stopBtn) stopBtn.style.display = "none";
  }
  updateLlamacppServerStatusAI(status);
}
