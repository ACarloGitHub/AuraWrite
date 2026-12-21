import type { AIProvider, AIContext, AIResponse } from "./providers";
import { withRetry, isValidHttpUrl, fetchWithTimeout } from "./fetch-retry";

function extractOllamaUsage(data: unknown): { inputTokens: number; outputTokens: number } | undefined {
  const d = data as { prompt_eval_count?: number; eval_count?: number };
  const input = typeof d.prompt_eval_count === "number" ? d.prompt_eval_count : 0;
  const output = typeof d.eval_count === "number" ? d.eval_count : 0;
  if (input === 0 && output === 0) return undefined;
  return { inputTokens: input, outputTokens: output };
}

export type OllamaMode = "local" | "cloud";

const OLLAMA_LOCAL_BASE_URL = "http://localhost:11434";
const OLLAMA_CLOUD_BASE_URL = "https://ollama.com/api";

const OLLAMA_EDIT_INSTRUCTIONS = `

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

function ollamaPersonaSection(context?: AIContext): string {
  let section = "";

  if (context?.customAssistantPrompt) {
    section += context.customAssistantPrompt + "\n\n";
  }

  if (context?.assistantName) {
    section += `Your name is ${context.assistantName}.\n`;
  }
  if (context?.userName) {
    section += `The user's name is ${context.userName}.\n`;
  }
  if (context?.interfaceLanguage) {
    section += `Respond to the user in ${context.interfaceLanguage}.\n`;
  }
  if (context?.writingLanguage && context.writingLanguage !== context.interfaceLanguage) {
    section += `When writing or suggesting text for the document, write in ${context.writingLanguage}.\n`;
  }

  if (context?.toolInstructions) {
    section += context.toolInstructions + "\n\n";
  }

  return section;
}

function ollamaContextSection(context?: AIContext): string {
  if (!context) return "";
  const parts: string[] = [];

  if (context.documentText) {
    parts.push(`DOCUMENT:\n"""\n${context.documentText}\n"""`);
  }

  if (context.selectedText) {
    parts.push(`SELECTED TEXT:\n"${context.selectedText}" (you may ONLY modify this)`);
  }

  if (context.documentTitle) {
    parts.push(`Document: ${context.documentTitle}`);
  }

  if (context.writingStyleFragment) {
    parts.push(`WRITING STYLE:\n${context.writingStyleFragment}`);
  }

  if (context.projectType) {
    parts.push(`Project type: ${context.projectType}`);
  }

  if (parts.length === 0) return "";
  return `[Context]\n${parts.join("\n\n")}\n\n`;
}

function ollamaHistorySection(context?: AIContext): string {
  if (!context?.messageHistory || context.messageHistory.length === 0) return "";
  let section = "[Conversation History]\n";
  for (const msg of context.messageHistory) {
    if (msg.role === "user") {
      section += `User: ${msg.content}\n`;
    } else if (msg.role === "assistant") {
      section += `Assistant: ${msg.content}\n`;
    }
  }
  section += "\n";
  return section;
}

function ollamaEndpoint(mode: OllamaMode): string {
  return mode === "cloud" ? "/generate" : "/api/generate";
}

function ollamaHeaders(mode: OllamaMode, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (mode === "cloud" && apiKey.trim()) {
    headers["Authorization"] = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function buildOllamaRequestBody(
  model: string,
  prompt: string,
  context?: AIContext,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model,
    prompt,
    stream: false,
  };

  const images = context?.attachments
    ?.filter((a) => a.kind === "image")
    .map((a) => a.data) || [];
  if (images.length > 0) {
    body.images = images;
  }

  return body;
}

function ollamaSuccessResponse(data: {
  response?: unknown;
  thinking?: unknown;
  prompt_eval_count?: unknown;
  eval_count?: unknown;
}): AIResponse {
  const content = (data.response || "") as string;
  const thinking = typeof data.thinking === "string" && data.thinking.trim()
    ? data.thinking
    : undefined;
  const usage = extractOllamaUsage(data);
  return {
    content,
    done: true,
    ...(thinking ? { thinking } : {}),
    ...(usage ? { usage } : {}),
  };
}

function ollamaHttpErrorResponse(status: number, errorText: string): AIResponse {
  return {
    content: "",
    done: false,
    error: `Ollama error: ${status} - ${errorText}`,
  };
}

function ollamaModeDefaults(mode: OllamaMode): {
  baseUrl: string;
  isLocal: boolean;
  displayName: string;
} {
  if (mode === "cloud") {
    return {
      baseUrl: OLLAMA_CLOUD_BASE_URL,
      isLocal: false,
      displayName: "Ollama (Cloud)",
    };
  }
  return {
    baseUrl: OLLAMA_LOCAL_BASE_URL,
    isLocal: true,
    displayName: "Ollama (Local)",
  };
}

function ollamaConstructorBaseUrl(mode: OllamaMode, baseUrl?: string): string {
  if (baseUrl && baseUrl.trim() !== "") {
    return baseUrl.replace(/\/+$/, "");
  }
  return ollamaModeDefaults(mode).baseUrl;
}

function ollamaPreflightError(
  mode: OllamaMode,
  baseUrl: string,
  model: string,
  apiKey: string,
): AIResponse | null {
  if (!isValidHttpUrl(baseUrl)) {
    return {
      content: "",
      done: false,
      error: `Ollama: invalid baseUrl "${baseUrl}". Must start with http:// or https://.`,
    };
  }
  if (mode === "cloud" && !apiKey.trim()) {
    return {
      content: "",
      done: false,
      error: "Ollama Cloud requires an API key. Add your OLLAMA_API_KEY in Preferences > AI Provider.",
    };
  }
  if (!model.trim()) {
    return { content: "", done: false, error: "Ollama: missing model name." };
  }
  return null;
}

async function postOllamaRequest(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<Response> {
  return withRetry(
    () => fetchWithTimeout(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    }),
    { signal },
  );
}

function ollamaFailureResponse(error: unknown): AIResponse {
  if (error instanceof Error && error.name === "AbortError") {
    return {
      content: "",
      done: true,
      error: "Request cancelled",
    };
  }
  console.error(`[Ollama] Request failed:`, error);
  return {
    content: "",
    done: false,
    error: error instanceof Error ? error.message : String(error),
  };
}

export class OllamaProvider implements AIProvider {
  name = "ollama";
  displayName: string;
  isLocal: boolean;

  private baseUrl: string;
  private model: string;
  private mode: OllamaMode;
  private apiKey: string;
  private abortController: AbortController | null = null;

  constructor(
    model: string = "kimi-k2.5:cloud",
    baseUrl?: string,
    mode: OllamaMode = "local",
    apiKey: string = "",
  ) {
    this.mode = mode;
    this.apiKey = apiKey;
    this.model = model;
    const defaults = ollamaModeDefaults(mode);
    this.baseUrl = ollamaConstructorBaseUrl(mode, baseUrl);
    this.isLocal = defaults.isLocal;
    this.displayName = defaults.displayName;
  }

  setModel(model: string): void {
    this.model = model;
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl;
  }

  setMode(mode: OllamaMode, apiKey: string = ""): void {
    this.mode = mode;
    this.apiKey = apiKey;
    const defaults = ollamaModeDefaults(mode);
    this.baseUrl = defaults.baseUrl;
    this.isLocal = defaults.isLocal;
    this.displayName = defaults.displayName;
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    const preflight = ollamaPreflightError(this.mode, this.baseUrl, this.model, this.apiKey);
    if (preflight) return preflight;

    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    try {
      const headers = ollamaHeaders(this.mode, this.apiKey);
      const body = buildOllamaRequestBody(
        this.model,
        this.buildPrompt(prompt, context),
        context,
      );
      const endpoint = ollamaEndpoint(this.mode);

      const response = await postOllamaRequest(
        `${this.baseUrl}${endpoint}`,
        headers,
        body,
        signal,
      );

      if (!response.ok) {
        const errorText = await response.text();
        return ollamaHttpErrorResponse(response.status, errorText);
      }

      const data = await response.json();
      return ollamaSuccessResponse(data);
    } catch (error) {
      return ollamaFailureResponse(error);
    }
  }

  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private buildPrompt(prompt: string, context?: AIContext): string {
    return (
      ollamaPersonaSection(context) +
      ollamaContextSection(context) +
      ollamaHistorySection(context) +
      `[User Request]\n${prompt}` +
      OLLAMA_EDIT_INSTRUCTIONS
    );
  }
}
