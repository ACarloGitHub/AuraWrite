/**
 * ManualProvider: talks to a user-defined AI service.
 *
 * The user registers a profile (name, base URL, optional API key, model) in
 * Preferences > AI Provider; this class speaks one of the two wire dialects
 * AuraWrite already knows:
 *   - "openai":    POST {baseUrl}/chat/completions   (OpenAI-compatible
 *                  servers: Alibaba/Model Studio, llama-server, vLLM, Ollama,
 *                  LM Studio, Groq, OpenRouter-style gateways, ...)
 *   - "anthropic": POST {baseUrl}/messages           (Anthropic Messages API
 *                  and servers exposing it, llama-server included)
 *
 * Both dialects are used with the same message builders as the built-in
 * providers, so prompts, AURA_EDIT, attachments and tool instructions behave
 * identically.
 *
 * The API key is ALWAYS optional here: local servers usually need none, but a
 * local llama-server started with `--api-key` does, and cloud services do.
 * The key is sent only when non-empty.
 */
import type { AIContext, AIProvider, AIResponse } from "./providers";
import {
  buildOpenAICompatibleMessages,
  buildAnthropicSystemPrompt,
  buildAnthropicMessages,
  extractOpenAIStyleReasoning,
  extractOpenAICompatibleUsage,
  extractAnthropicText,
  extractAnthropicThinking,
  extractAnthropicUsage,
} from "./remote-providers";
import { isValidHttpUrl, fetchWithTimeout, withRetry } from "./fetch-retry";
import type { ManualApiType } from "./manual-providers";

/** Anthropic requires max_tokens; same value the built-in provider uses. */
const ANTHROPIC_MAX_TOKENS = 4096;
const ANTHROPIC_VERSION = "2023-06-01";

export interface ManualProviderOptions {
  profileName: string;
  apiType: ManualApiType;
  baseUrl: string;
  apiKey: string;
  model: string;
}

function manualBaseUrl(baseUrl?: string): string {
  return (baseUrl || "").replace(/\/+$/, "");
}

function manualApiType(apiType: ManualApiType): ManualApiType {
  return apiType === "anthropic" ? "anthropic" : "openai";
}

function manualDisplayName(name?: string): string {
  return name || "Manual";
}

function manualDetectLocal(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0"
      || host.startsWith("127.") || host === "::";
  } catch {
    return false;
  }
}

function manualLabel(displayName: string): string {
  return `Manual provider "${displayName}"`;
}

/**
 * One line that says what to check, for the answers a local server gives.
 * `status` is null when the request never got an answer at all.
 */
function manualLocalHint(isLocal: boolean, status: number | null): string {
  if (!isLocal) return "";
  if (status === 401 || status === 403) {
    return " The server refused the request: check that it accepts connections from this app, and if it was started with a key, that the API key in the profile is the same one.";
  }
  if (status === null) {
    return " The address did not answer: check that the server is running and that the port in the address is the right one.";
  }
  return "";
}

function manualPreflightError(label: string, baseUrl: string, model: string): AIResponse | null {
  if (!baseUrl) {
    return {
      content: "",
      done: false,
      error: `${label}: no base URL set. Type the full service address (including its version path, e.g. /v1) in Preferences > AI Provider.`,
    };
  }
  if (!isValidHttpUrl(baseUrl)) {
    return { content: "", done: false, error: `${label}: invalid base URL "${baseUrl}". Must start with http:// or https://.` };
  }
  if (!model.trim()) {
    return {
      content: "",
      done: false,
      error: `${label}: no model set. Load the model list with the refresh button (the first model is picked automatically) or type the model name in Preferences > AI Provider.`,
    };
  }
  return null;
}

function manualEndpoint(apiType: ManualApiType, baseUrl: string): string {
  return apiType === "anthropic"
    ? `${baseUrl}/messages`
    : `${baseUrl}/chat/completions`;
}

function manualHeaders(apiType: ManualApiType, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (!apiKey.trim()) return headers;
  if (apiType === "anthropic") {
    headers["x-api-key"] = apiKey.trim();
    headers["anthropic-version"] = ANTHROPIC_VERSION;
  } else {
    headers["Authorization"] = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function buildManualRequestBody(
  apiType: ManualApiType,
  model: string,
  prompt: string,
  context?: AIContext,
): Record<string, unknown> {
  return apiType === "anthropic"
    ? {
        model,
        max_tokens: ANTHROPIC_MAX_TOKENS,
        system: buildAnthropicSystemPrompt(context),
        messages: buildAnthropicMessages(prompt, context),
      }
    : {
        model,
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
      };
}

async function postManualRequest(
  getEndpoint: () => string,
  getHeaders: () => Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<Response> {
  return withRetry(
    () => fetchWithTimeout(getEndpoint(), {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify(body),
      signal,
    }),
    { signal },
  );
}

function manualSuccessResponse(
  apiType: ManualApiType,
  data: {
    content?: unknown;
    choices?: Array<{ message?: { content?: string } }>;
    usage?: unknown;
  },
): AIResponse {
  const anthropic = apiType === "anthropic";
  const content = anthropic
    ? extractAnthropicText(data)
    : (data.choices?.[0]?.message?.content || "");
  const thinking = anthropic ? extractAnthropicThinking(data) : extractOpenAIStyleReasoning(data);
  const usage = anthropic ? extractAnthropicUsage(data) : extractOpenAICompatibleUsage(data);
  return { content, done: true, ...(thinking ? { thinking } : {}), ...(usage ? { usage } : {}) };
}

function manualEmptyResponse(
  label: string,
  status: number,
  endpoint: string,
  isLocal: boolean,
): AIResponse {
  return {
    content: "",
    done: false,
    error: `${label}: empty response (status ${status}) from ${endpoint}` + manualLocalHint(isLocal, status),
  };
}

function manualErrorMessage(dataError: unknown): string {
  if (typeof dataError === "string") return dataError;
  const message = (dataError as { message?: unknown }).message;
  return (message || JSON.stringify(dataError)) as string;
}

function manualApiErrorResponse(
  label: string,
  dataError: unknown,
  status: number,
  isLocal: boolean,
): AIResponse {
  return {
    content: "",
    done: false,
    error: `${label}: ${manualErrorMessage(dataError)}` + manualLocalHint(isLocal, status),
  };
}

function manualHttpErrorResponse(
  label: string,
  status: number,
  statusText: string,
  endpoint: string,
  isLocal: boolean,
): AIResponse {
  return {
    content: "",
    done: false,
    error: `${label}: HTTP ${status} ${statusText || ""} from ${endpoint}` + manualLocalHint(isLocal, status),
  };
}

function manualFailureResponse(label: string, isLocal: boolean, error: unknown): AIResponse {
  if (error instanceof Error && error.name === "AbortError") {
    return { content: "", done: true, error: "Request cancelled" };
  }
  console.error(`[ManualProvider] Request failed:`, error);
  return {
    content: "",
    done: false,
    error: `${label}: ${error instanceof Error ? error.message : String(error)}` + manualLocalHint(isLocal, null),
  };
}

export class ManualProvider implements AIProvider {
  name = "manual";
  displayName: string;
  isLocal = false;

  private apiType: ManualApiType;
  private baseUrl: string;
  private apiKey: string;
  private model: string;
  private abortController: AbortController | null = null;

  constructor(options: ManualProviderOptions) {
    this.displayName = manualDisplayName(options.profileName);
    this.apiType = manualApiType(options.apiType);
    this.baseUrl = manualBaseUrl(options.baseUrl);
    this.apiKey = options.apiKey || "";
    this.model = options.model || "";
    this.isLocal = manualDetectLocal(this.baseUrl);
  }

  setModel(model: string): void {
    this.model = model || "";
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey || "";
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = manualBaseUrl(baseUrl);
    this.isLocal = manualDetectLocal(this.baseUrl);
  }

  setApiType(apiType: ManualApiType): void {
    this.apiType = manualApiType(apiType);
  }

  setProfileName(name: string): void {
    this.displayName = manualDisplayName(name);
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    const preflight = manualPreflightError(
      manualLabel(this.displayName),
      this.baseUrl,
      this.model,
    );
    if (preflight) return preflight;

    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    const anthropic = this.apiType === "anthropic";
    const body = buildManualRequestBody(this.apiType, this.model, prompt, context);

    try {
      const response = await postManualRequest(
        () => manualEndpoint(this.apiType, this.baseUrl),
        () => manualHeaders(this.apiType, this.apiKey),
        body,
        signal,
      );

      const data = await response.json().catch(() => null);
      if (!data) {
        return manualEmptyResponse(
          manualLabel(this.displayName),
          response.status,
          manualEndpoint(this.apiType, this.baseUrl),
          this.isLocal,
        );
      }
      if (data.error) {
        return manualApiErrorResponse(
          manualLabel(this.displayName),
          data.error,
          response.status,
          this.isLocal,
        );
      }
      if (!response.ok) {
        return manualHttpErrorResponse(
          manualLabel(this.displayName),
          response.status,
          response.statusText,
          manualEndpoint(this.apiType, this.baseUrl),
          this.isLocal,
        );
      }

      return manualSuccessResponse(anthropic ? "anthropic" : "openai", data);
    } catch (error) {
      return manualFailureResponse(manualLabel(this.displayName), this.isLocal, error);
    }
  }

  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }
}
