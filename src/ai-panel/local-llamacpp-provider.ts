import type { AIProvider, AIContext, AIResponse, ContentPart } from "./providers";
import { buildContentParts } from "./providers";
import { invoke } from "@tauri-apps/api/core";
import { fetchWithTimeout } from "./fetch-retry";

const DEFAULT_PORT = 11435;
const DEFAULT_HOST = "127.0.0.1";

interface LlamaServerConfig {
  modelPath: string;
  port?: number;
  ctxSize?: number;
  ngl?: string;
  flashAttn?: string;
  cacheTypeK?: string;
  cacheTypeV?: string;
  threads?: number;
  mmprojPath?: string;
  noMmprojOffload?: boolean;
  fitTarget?: number;
}

/** Status of the llama-server process, shared with the preferences tabs.
 * Mirrors `LlamaServerStatus` in src-tauri/src/resources.rs. */
export interface LlamaServerStatus {
  running: boolean;
  pid: number | null;
  port: number | null;
  model_path: string | null;
}

function extractLlamaCppUsage(data: unknown): { inputTokens: number; outputTokens: number } | undefined {
  const usage = (data as { usage?: { prompt_tokens?: number; completion_tokens?: number } })?.usage;
  if (!usage) return undefined;
  const input = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
  const output = typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
  if (input === 0 && output === 0) return undefined;
  return { inputTokens: input, outputTokens: output };
}

function buildLlamaCppMessages(
  prompt: string,
  context?: AIContext,
): Array<{ role: string; content: string | ContentPart[] }> {
  const messages: Array<{ role: string; content: string | ContentPart[] }> = [
    { role: "system", content: buildLlamaCppSystemPrompt(context) },
  ];

  if (context?.messageHistory && context.messageHistory.length > 0) {
    for (const msg of context.messageHistory) {
      messages.push({ role: msg.role, content: buildContentParts(msg.content, msg.attachments) });
    }
  }

  messages.push({ role: "user", content: buildContentParts(prompt, context?.attachments) });
  return messages;
}

function llamaCppPersonaParts(context?: AIContext): string[] {
  const parts: string[] = [];

  if (context?.customAssistantPrompt) {
    parts.push(context.customAssistantPrompt);
  } else {
    parts.push("You are an AI assistant for AuraWrite, a writing application.");
    parts.push("Help the user with writing, editing, and organizing their documents.");
  }

  if (context?.assistantName) {
    parts.push(`Your name is ${context.assistantName}.`);
  }
  if (context?.userName) {
    parts.push(`The user's name is ${context.userName}.`);
  }
  if (context?.interfaceLanguage) {
    parts.push(`Respond to the user in ${context.interfaceLanguage}.`);
  }
  if (context?.writingLanguage && context.writingLanguage !== context.interfaceLanguage) {
    parts.push(`When writing or suggesting text for the document, write in ${context.writingLanguage}.`);
  }

  if (context?.toolInstructions) {
    parts.push(context.toolInstructions);
  }

  return parts;
}

function llamaCppContextSection(context?: AIContext): string | null {
  if (!context) return null;

  const contextParts: string[] = [];
  if (context.documentText) {
    contextParts.push(`DOCUMENT:\n"""\n${context.documentText}\n"""`);
  }
  if (context.selectedText) {
    contextParts.push(`SELECTED TEXT:\n"${context.selectedText}" (you may ONLY modify this)`);
  }
  if (context.documentTitle) {
    contextParts.push(`Document: ${context.documentTitle}`);
  }
  if (context.writingStyleFragment) {
    contextParts.push(`WRITING STYLE:\n${context.writingStyleFragment}`);
  }
  if (context.projectType) {
    contextParts.push(`Project type: ${context.projectType}`);
  }
  if (contextParts.length === 0) return null;

  return `[Context]\n${contextParts.join("\n\n")}`;
}

const LLAMA_CPP_EDIT_INSTRUCTIONS = `
IMPORTANT: When the user asks you to modify the document, you MUST use the AURA_EDIT format.

When you need to make an edit, respond with EXACTLY this format:
<<<AURA_EDIT>>>
{"aura_edit": {"message": "Brief explanation", "operations": [{"op": "replace", "find": "exact text to find", "content": [{"type": "text", "text": "new text"}]}]}}
<<<END_AURA_EDIT>>>

Supported operations:
- replace: {"op": "replace", "find": "text", "content": [{"type": "text", "text": "new", "marks": ["strong", "em"]}]}
- format: {"op": "format", "find": "text", "addMark": "bold"}
- insert: {"op": "insert", "find": "after this", "position": "after", "content": [...]}
- delete: {"op": "delete", "find": "text to remove"}

You may ONLY modify the SELECTED TEXT if text is selected. Otherwise you may modify the document.
Do NOT use this format for normal conversation - only for document edits.`;

function buildLlamaCppSystemPrompt(context?: AIContext): string {
  const parts = llamaCppPersonaParts(context);
  const contextSection = llamaCppContextSection(context);
  if (contextSection) {
    parts.push(contextSection);
  }
  parts.push(LLAMA_CPP_EDIT_INSTRUCTIONS);
  return parts.join("\n\n");
}

const LLAMA_CPP_SERVER_START_ERROR =
  "Local llama.cpp server failed to start. Try starting it manually from Preferences > Local Models > Server Status, or check that a model is selected in the AI Provider tab.";

type LlamaCppMessage = { role: string; content: string | ContentPart[] };

function buildLlamaCppChatRequest(modelAlias: string, messages: LlamaCppMessage[]): {
  model: string;
  messages: LlamaCppMessage[];
  temperature: number;
  top_p: number;
  stream: boolean;
} {
  return {
    model: modelAlias,
    messages,
    temperature: 0.7,
    top_p: 0.95,
    stream: false,
  };
}

function llamaCppSuccessResponse(data: { choices?: Array<{ message?: { content?: string } }> }): AIResponse {
  const choice = data.choices?.[0];
  const content = choice?.message?.content || "";
  const thinking = extractLlamaCppThinking(data);
  const usage = extractLlamaCppUsage(data);

  return {
    content,
    done: true,
    ...(thinking ? { thinking } : {}),
    ...(usage ? { usage } : {}),
  };
}

function llamaCppHttpErrorResponse(status: number, errorText: string): AIResponse {
  return {
    content: "",
    done: false,
    error: `llama.cpp error: ${status} - ${errorText}`,
  };
}

function llamacppSpawnArgs(config: LlamaServerConfig, mmprojPath: string | undefined) {
  return {
    modelPath: config.modelPath,
    port: config.port || DEFAULT_PORT,
    ctxSize: config.ctxSize,
    ngl: config.ngl,
    flashAttn: config.flashAttn,
    cacheTypeK: config.cacheTypeK,
    cacheTypeV: config.cacheTypeV,
    threads: config.threads,
    mmprojPath,
    noMmprojOffload: config.noMmprojOffload,
    fitTarget: config.fitTarget,
  };
}

function llamaCppBaseUrl(port?: number): string {
  return `http://${DEFAULT_HOST}:${port || DEFAULT_PORT}`;
}

function llamaCppModelAlias(modelPath: string): string {
  const filename = modelPath.split("/").pop()?.split("\\").pop() || "model";
  return filename.replace(/\.gguf$/i, "");
}

function mmprojPathFromChatModels(
  models: Array<{ path: string; mmproj_path: string | null }>,
  modelPath: string,
): string | undefined {
  return models.find((m) => m.path === modelPath)?.mmproj_path || undefined;
}

export class LocalLlamacppProvider implements AIProvider {
  name = "local-llamacpp";
  displayName = "Local (llama.cpp)";
  isLocal = true;

  private config: LlamaServerConfig;
  private abortController: AbortController | null = null;
  private serverRunning: boolean = false;
  private currentModelPath: string | null = null;
  private currentMmprojPath: string | null = null;
  private resolvedMmproj: { modelPath: string; path: string | undefined } | null = null;

  constructor(config: LlamaServerConfig) {
    this.config = config;
  }

  private getBaseUrl(): string {
    return llamaCppBaseUrl(this.config.port);
  }

  getConfig(): LlamaServerConfig {
    return this.config;
  }

  private async resolveMmprojPath(): Promise<string | undefined> {
    if (this.config.mmprojPath !== undefined) return this.config.mmprojPath;
    if (this.resolvedMmproj && this.resolvedMmproj.modelPath === this.config.modelPath) {
      return this.resolvedMmproj.path;
    }
    let path: string | undefined;
    try {
      const models = await invoke<Array<{ path: string; mmproj_path: string | null }>>("resources_list_chat_models");
      path = mmprojPathFromChatModels(models, this.config.modelPath);
    } catch {
      path = undefined;
    }
    this.resolvedMmproj = { modelPath: this.config.modelPath, path };
    return path;
  }

  private async adoptOrStopRunningServer(newModelPath: string, newMmprojPath: string | null): Promise<boolean> {
    if (this.currentModelPath === newModelPath && this.currentMmprojPath === newMmprojPath) {
      return true;
    }
    console.log("[LocalLlamacpp] Model changed, restarting server:", this.currentModelPath, "→", newModelPath);
    await this.shutdownServer();
    return false;
  }

  private async adoptBackendServer(newModelPath: string, newMmprojPath: string | null): Promise<boolean> {
    try {
      const status: LlamaServerStatus = await invoke("llamacpp_server_status");
      if (status.running && status.model_path === newModelPath) {
        this.serverRunning = true;
        this.currentModelPath = newModelPath;
        this.currentMmprojPath = newMmprojPath;
        return true;
      }
      if (status.running) {
        await invoke("llamacpp_stop_server");
      }
    } catch {
      // Server not running, try to start it
    }
    return false;
  }

  private async startServer(
    newModelPath: string,
    newMmprojPath: string | null,
    mmprojPath: string | undefined,
  ): Promise<boolean> {
    try {
      const result: LlamaServerStatus = await invoke(
        "llamacpp_spawn_server",
        llamacppSpawnArgs(this.config, mmprojPath),
      );
      this.serverRunning = result.running;
      if (result.running) {
        this.currentModelPath = newModelPath;
        this.currentMmprojPath = newMmprojPath;
        await this.waitForServerReady();
      }
      return result.running;
    } catch (e) {
      console.error("[LocalLlamacpp] Failed to start server:", e);
      return false;
    }
  }

  async ensureServerRunning(): Promise<boolean> {
    const newModelPath = this.config.modelPath;
    const mmprojPath = await this.resolveMmprojPath();
    const newMmprojPath = mmprojPath || null;

    if (this.serverRunning) {
      if (await this.adoptOrStopRunningServer(newModelPath, newMmprojPath)) {
        return true;
      }
    }

    if (await this.adoptBackendServer(newModelPath, newMmprojPath)) {
      return true;
    }

    return this.startServer(newModelPath, newMmprojPath, mmprojPath);
  }

  private async isServerHealthy(url: string): Promise<boolean> {
    try {
      const resp = await fetchWithTimeout(url, { method: "GET" });
      return resp.ok;
    } catch {
      // Connection refused — server process not up yet
      return false;
    }
  }

  private async waitForServerReady(maxRetries: number = 60, delayMs: number = 2000): Promise<void> {
    const url = `${this.getBaseUrl()}/health`;
    for (let i = 0; i < maxRetries; i++) {
      if (await this.isServerHealthy(url)) return;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    throw new Error("llama-server did not become ready in time (120s timeout)");
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    const running = await this.ensureServerRunning();
    if (!running) {
      return { content: "", done: false, error: LLAMA_CPP_SERVER_START_ERROR };
    }

    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    const messages = buildLlamaCppMessages(prompt, context);
    const modelAlias = llamaCppModelAlias(this.config.modelPath);

    try {
      const response = await fetchWithTimeout(`${this.getBaseUrl()}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildLlamaCppChatRequest(modelAlias, messages)),
        signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        return llamaCppHttpErrorResponse(response.status, errorText);
      }

      const data = await response.json();
      return llamaCppSuccessResponse(data);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return { content: "", done: true, error: "Request cancelled" };
      }
      console.error("[LocalLlamacpp] Request failed:", error);
      return {
        content: "",
        done: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  setModel(modelPath: string, mmprojPath?: string): void {
    this.config.modelPath = modelPath;
    this.config.mmprojPath = mmprojPath;
    this.resolvedMmproj = null;
  }

  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  async shutdownServer(): Promise<void> {
    try {
      await invoke("llamacpp_stop_server");
    } catch (e) {
      console.error("[LocalLlamacpp] Failed to stop server:", e);
    }
    this.serverRunning = false;
    this.currentModelPath = null;
    this.currentMmprojPath = null;
    this.resolvedMmproj = null;
  }

}

function extractLlamaCppThinking(data: unknown): string | undefined {
  const message = (data as { choices?: Array<{ message?: { reasoning_content?: string } }> })?.choices?.[0]?.message;
  if (!message || typeof message !== "object") return undefined;
  if (typeof message.reasoning_content === "string" && message.reasoning_content.trim()) {
    return message.reasoning_content;
  }
  return undefined;
}

/** Shapes of the data the Rust engine returns. Declared ONCE here and shared
 * by every consumer (preferences tabs, wizards), so a field renamed on one
 * side stops the build instead of showing an empty line on screen.
 * Verified against src-tauri/src/resources.rs (GpuInfo, HardwareInfo,
 * ModelInfo, LlamaServerStatus). */
export interface GpuInfo {
  vendor: string;
  model: string;
  vram_bytes: number;
  vram_free_bytes: number;
  /** "cuda" | "vulkan" | "metal" | "none" */
  backend: string;
}

export interface HardwareInfo {
  os: string;
  arch: string;
  ram_total_bytes: number;
  ram_available_bytes: number;
  gpus: GpuInfo[];
  /** "cpu" | "cuda" | "vulkan" | "metal" */
  recommended_llamacpp_variant: string;
  disk_free_bytes: number;
  disk_total_bytes: number;
}

export interface DownloadedChatModel {
  id: string;
  filename: string;
  path: string;
  size_bytes: number;
  mmproj_present: boolean;
  mmproj_path: string | null;
  mmproj_size_bytes: number | null;
}

export async function getHardwareInfo(): Promise<HardwareInfo> {
  return invoke("resources_detect_hardware");
}

export async function downloadChatModel(
  modelId: string,
  url: string,
  filename: string,
  mmprojUrl?: string,
  mmprojFilename?: string,
  sha256?: string,
  mmprojSha256?: string,
): Promise<DownloadedChatModel> {
  return invoke("resources_download_chat_model", {
    modelId,
    url,
    filename,
    mmprojUrl: mmprojUrl || null,
    mmprojFilename: mmprojFilename || null,
    sha256: sha256 || null,
    mmprojSha256: mmprojSha256 || null,
  });
}

export async function listChatModels(): Promise<DownloadedChatModel[]> {
  return invoke("resources_list_chat_models");
}

/** Status of the llama-server process managed by AuraWrite. */
export async function getLlamaServerStatus(): Promise<LlamaServerStatus> {
  return invoke("llamacpp_server_status");
}

export async function removeChatModel(modelId: string): Promise<void> {
  return invoke("resources_remove_chat_model", { modelId });
}

export async function registerLocalModel(
  modelId: string,
  filePath: string,
): Promise<DownloadedChatModel> {
  return invoke("resources_register_local_model", { modelId, filePath });
}

export async function verifyModel(filePath: string): Promise<boolean> {
  return invoke("resources_verify_model", { filePath });
}

export async function downloadLlamacppVariant(variant: string): Promise<{
  present: boolean;
  path: string;
  size_bytes: number;
  version: string;
  license: string;
  download_url: string;
}> {
  return invoke("resources_download_llamacpp_variant", { variant });
}

export async function getLlamacppVariant(): Promise<string> {
  return invoke("resources_llamacpp_variant");
}