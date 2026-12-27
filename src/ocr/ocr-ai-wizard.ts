import { ocrAiDownloadModel, ocrAiCheckVram, ocrAiDownloadResources } from "./ocr-ai-engine";
import { escapeHtml } from "../html-escape";

const WIZARD_KEY = "aurawrite-ocr-ai-wizard-dismissed";

type VramInfo = {
  vram_available_bytes: number | null;
  vram_sufficient: boolean;
};

export function shouldShowOcrAiWizard(): boolean {
  return !localStorage.getItem(WIZARD_KEY);
}

export function showOcrAiWizard(): void {
  const modal = document.getElementById("ocr-ai-wizard-modal");
  if (!modal) return;
  modal.classList.remove("hidden");

  document.getElementById("ocr-ai-wizard-close")?.addEventListener("click", () => dismissOcrAiWizard(modal));
  document.getElementById("ocr-ai-wizard-skip")?.addEventListener("click", () => dismissOcrAiWizard(modal));
  modal.querySelector(".modal-overlay")?.addEventListener("click", () => dismissOcrAiWizard(modal));

  renderOcrWizardStep();
}

function dismissOcrAiWizard(modal: HTMLElement | null): void {
  localStorage.setItem(WIZARD_KEY, "1");
  if (modal) modal.classList.add("hidden");
}

let currentStep: "welcome" | "hardware" | "download" | "done" = "welcome";
let vramInfo: VramInfo | null = null;

function hardwareReportHtml(vramInfo: VramInfo | null): string {
  if (vramInfo && vramInfo.vram_available_bytes !== null) {
    const vramGb = (vramInfo.vram_available_bytes / 1024 / 1024 / 1024).toFixed(1);
    return `
            <div style="margin-bottom:12px;">
              <strong>GPU VRAM available:</strong> ${vramGb} GB<br>
              <strong>Status:</strong> ${vramInfo.vram_sufficient
                ? '<span style="color:#4caf50;">Sufficient for OCR AI</span>'
                : '<span style="color:#ff9800;">May be insufficient — OCR AI will use CPU (slower)</span>'}
            </div>
            <p class="preference-hint">
              LightOnOCR requires ~1.1 GB free VRAM + 1.5 GB safety margin. If another AI model is using the GPU, free VRAM will be lower.
            </p>
          `;
  }
  return `
            <div style="margin-bottom:12px;">
              <strong>GPU:</strong> No NVIDIA GPU detected<br>
              <strong>Status:</strong> <span style="color:#ff9800;">OCR AI will use CPU mode (slower)</span>
            </div>
            <p class="preference-hint">
              OCR AI can still run on CPU, but performance will be significantly slower.
              A dedicated NVIDIA GPU with at least 3 GB VRAM is recommended.
            </p>
          `;
}

function renderWelcomeStep(
  title: HTMLElement,
  body: HTMLElement,
  skipBtn: HTMLButtonElement | null,
  nextBtn: HTMLButtonElement,
): void {
  title.textContent = "Set Up OCR AI";
  body.innerHTML = `
    <p>AuraWrite can use <strong>LightOnOCR 2 1B</strong> — a local AI vision model for reading text from images and PDFs with high accuracy.</p>
    <p>Supported languages: English, Italian, French, German, Spanish, Portuguese, Dutch, Swedish, Danish, Chinese, Japanese.</p>
    <p class="preference-hint">
      The model runs locally via llama.cpp — no cloud service needed, all data stays on your machine.<br>
      For Russian, Arabic, and Hindi, Tesseract OCR is used as fallback.
    </p>
  `;
  if (skipBtn) skipBtn.style.display = "";
  nextBtn.textContent = "Get Started";
  nextBtn.onclick = () => { currentStep = "hardware"; renderOcrWizardStep(); };
}

function renderDoneStep(
  title: HTMLElement,
  body: HTMLElement,
  backBtn: HTMLButtonElement,
  nextBtn: HTMLButtonElement,
  skipBtn: HTMLButtonElement | null,
): void {
  title.textContent = "OCR AI Ready!";
  body.innerHTML = `
    <p style="color:#4caf50;">LightOnOCR is ready to use!</p>
    <p>When you open the OCR toolbar, select <strong>"AI (LightOnOCR)"</strong> as the engine to use it.</p>
    <p class="preference-hint">You can always manage the model from Preferences → OCR.</p>
  `;
  nextBtn.textContent = "Done";
  nextBtn.disabled = false;
  if (skipBtn) skipBtn.style.display = "none";
  backBtn.style.display = "none";
  nextBtn.onclick = () => {
    dismissOcrAiWizard(document.getElementById("ocr-ai-wizard-modal"));
  };
}

function renderHardwareStep(
  title: HTMLElement,
  body: HTMLElement,
  backBtn: HTMLButtonElement,
  nextBtn: HTMLButtonElement,
  skipBtn: HTMLButtonElement | null,
): void {
  title.textContent = "Hardware Check";
  body.innerHTML = `<p>Detecting GPU...</p>`;
  backBtn.style.display = "";
  if (skipBtn) skipBtn.style.display = "";
  nextBtn.textContent = "Next";
  nextBtn.disabled = true;
  backBtn.onclick = () => { currentStep = "welcome"; renderOcrWizardStep(); };

  (async () => {
    try {
      vramInfo = await ocrAiCheckVram();
    } catch {
      vramInfo = null;
    }

    if (currentStep !== "hardware") return;

    body.innerHTML = hardwareReportHtml(vramInfo);
    nextBtn.disabled = false;
    nextBtn.onclick = () => { currentStep = "download"; renderOcrWizardStep(); };
  })();
}

async function runDownloadFlow(
  backBtn: HTMLButtonElement,
  nextBtn: HTMLButtonElement,
  skipBtn: HTMLButtonElement | null,
): Promise<void> {
  backBtn.style.display = "none";
  nextBtn.style.display = "none";
  if (skipBtn) {
    skipBtn.textContent = "Cancel";
    skipBtn.style.display = "";
    skipBtn.onclick = () => {
      dismissOcrAiWizard(document.getElementById("ocr-ai-wizard-modal"));
    };
  }

  const statusEl = document.getElementById("wizard-download-status");

  try {
    if (statusEl) statusEl.innerHTML = `<p>Step 1/2: Downloading OCR AI runtime (GPU only)...</p>`;
    try {
      await ocrAiDownloadResources();
      if (statusEl) statusEl.innerHTML = `<p>Step 1/2: OCR AI runtime ✓</p><p>Step 2/2: Downloading Q8_0 model + mmproj (~1.1 GB)...</p><p class="preference-hint">Progress appears at the bottom of the screen.</p>`;
    } catch (resErr) {
      const resMsg = resErr instanceof Error ? resErr.message : String(resErr);
      if (resMsg.includes("requires a GPU") || resMsg.includes("No compatible GPU")) {
        if (statusEl) statusEl.innerHTML = `<p style="color:var(--error);">${escapeHtml(resMsg)}</p><p class="preference-hint">OCR AI requires an NVIDIA, AMD, or Apple GPU.</p>`;
        nextBtn.style.display = "";
        nextBtn.textContent = "Close";
        nextBtn.disabled = false;
        if (skipBtn) skipBtn.style.display = "none";
        nextBtn.onclick = () => {
          dismissOcrAiWizard(document.getElementById("ocr-ai-wizard-modal"));
        };
        return;
      }
      throw resErr;
    }

    if (statusEl) statusEl.innerHTML = `<p>Step 2/2: Downloading Q8_0 model + mmproj (~1.1 GB)...</p><p class="preference-hint">Progress appears at the bottom of the screen.</p>`;
    await ocrAiDownloadModel("q8_0");

    if (statusEl) statusEl.innerHTML = `<p style="color:#4caf50;">Download complete!</p>`;
    currentStep = "done";
    renderOcrWizardStep();
  } catch (e) {
    const errorMsg = e instanceof Error ? e.message : String(e);
    if (statusEl) {
      statusEl.innerHTML = `<p style="color:var(--error);">Download failed: ${escapeHtml(errorMsg)}</p>
        <p class="preference-hint">You can try again from Preferences → OCR.</p>`;
    }
    nextBtn.style.display = "";
    nextBtn.textContent = "Close";
    nextBtn.disabled = false;
    if (skipBtn) skipBtn.style.display = "none";
    nextBtn.onclick = () => {
      dismissOcrAiWizard(document.getElementById("ocr-ai-wizard-modal"));
    };
  }
}

function renderDownloadStep(
  title: HTMLElement,
  body: HTMLElement,
  backBtn: HTMLButtonElement,
  nextBtn: HTMLButtonElement,
  skipBtn: HTMLButtonElement | null,
): void {
  title.textContent = "Download Model";
  body.innerHTML = `
    <p>Download the OCR AI model (Q8_0 quantization, ~1.1 GB total):</p>
    <div style="margin:12px 0;padding:8px;border:1px solid var(--border-color);border-radius:4px;">
      <strong>Q8_0</strong> — Recommended: faster, smaller, good quality
    </div>
    <div id="wizard-download-status"></div>
  `;
  backBtn.style.display = "";
  backBtn.onclick = () => { currentStep = "hardware"; renderOcrWizardStep(); };
  if (skipBtn) skipBtn.style.display = "";
  nextBtn.textContent = "Download";
  nextBtn.disabled = false;

  nextBtn.onclick = () => runDownloadFlow(backBtn, nextBtn, skipBtn);
}

function renderOcrWizardStep(): void {
  const title = document.getElementById("ocr-ai-wizard-title");
  const body = document.getElementById("ocr-ai-wizard-body");
  const backBtn = document.getElementById("ocr-ai-wizard-back") as HTMLButtonElement | null;
  const nextBtn = document.getElementById("ocr-ai-wizard-next") as HTMLButtonElement | null;
  const skipBtn = document.getElementById("ocr-ai-wizard-skip") as HTMLButtonElement | null;
  if (!title || !body || !backBtn || !nextBtn) return;

  backBtn.style.display = "none";
  if (skipBtn) skipBtn.style.display = "none";
  nextBtn.style.display = "";
  nextBtn.disabled = false;

  switch (currentStep) {
    case "welcome":
      renderWelcomeStep(title, body, skipBtn, nextBtn);
      break;

    case "hardware":
      renderHardwareStep(title, body, backBtn, nextBtn, skipBtn);
      break;

    case "download":
      renderDownloadStep(title, body, backBtn, nextBtn, skipBtn);
      break;

    case "done":
      renderDoneStep(title, body, backBtn, nextBtn, skipBtn);
      break;
  }
}