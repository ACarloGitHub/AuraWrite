import type { AIProvider, AIContext, AIResponse, ContentPart, Attachment } from "./providers";
import { buildContentParts } from "./providers";
import { withRetry, isValidHttpUrl, fetchWithTimeout } from "./fetch-retry";

function invalidBaseUrlError(label: string, baseUrl: string): AIResponse {
  return {
    content: "",
    done: false,
    error: `${label}: invalid baseUrl "${baseUrl}". Must start with http:// or https://.`,
  };
}

function streamFailure(logLabel: string, error: unknown): AIResponse {
  if (error instanceof Error && error.name === "AbortError") {
    return { content: "", done: true, error: "Request cancelled" };
  }
  console.error(`[${logLabel}] Request failed:`, error);
  return {
    content: "",
    done: false,
    error: error instanceof Error ? error.message : String(error),
  };
}

function postAiRequest(
  url: string,
  headers: Record<string, string>,
  body: () => unknown,
  signal: AbortSignal,
): Promise<Response> {
  return withRetry(
    () =>
      fetchWithTimeout(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body()),
        signal,
      }),
    { signal },
  );
}

function openAICompatibleSuccessResponse(data: unknown): AIResponse {
  const content = (data as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content || "";
  const thinking = extractOpenAIStyleReasoning(data);
  const usage = extractOpenAICompatibleUsage(data);
  return { content, done: true, ...(thinking ? { thinking } : {}), ...(usage ? { usage } : {}) };
}

function anthropicSuccessResponse(data: unknown): AIResponse {
  const content = extractAnthropicText(data);
  const thinking = extractAnthropicThinking(data);
  const usage = extractAnthropicUsage(data);
  return { content, done: true, ...(thinking ? { thinking } : {}), ...(usage ? { usage } : {}) };
}

function openAICompatibleErrorResponse(
  label: string,
  response: Response,
  errorData: { error?: { message?: string } },
): AIResponse {
  return {
    content: "",
    done: false,
    error: `${label} error: ${response.status} - ${errorData.error?.message || response.statusText}`,
  };
}

function lenientErrorResponse(label: string, message: string): AIResponse {
  return { content: "", done: false, error: `${label} error: ${message}` };
}

function lenientErrorDetail(error: unknown): string {
  return typeof error === "string" ? error : (error as { message?: string }).message || JSON.stringify(error);
}

interface OpenAICompatibleStreamOptions {
  label: string;
  logLabel: string;
  baseUrl: string;
  endpoint: string;
  headers: Record<string, string>;
  body: () => unknown;
  bodyOnce?: boolean;
  strict: boolean;
  apiKey?: { value: string; error: string };
  model?: { value: string; error: string };
  specialError?: (errMsg: string, baseUrl: string) => string | null;
  attachController: (controller: AbortController) => void;
}

async function runOpenAICompatibleStream(options: OpenAICompatibleStreamOptions): Promise<AIResponse> {
  if (!isValidHttpUrl(options.baseUrl)) {
    return invalidBaseUrlError(options.label, options.baseUrl);
  }
  if (options.apiKey && !options.apiKey.value.trim()) {
    return { content: "", done: false, error: options.apiKey.error };
  }
  if (options.model && !options.model.value.trim()) {
    return { content: "", done: false, error: options.model.error };
  }
  const abortController = new AbortController();
  options.attachController(abortController);
  const signal = abortController.signal;

  try {
    let getBody = options.body;
    if (options.bodyOnce) {
      const fixedBody = options.body();
      getBody = () => fixedBody;
    }
    const response = await postAiRequest(
      `${options.baseUrl}${options.endpoint}`,
      options.headers,
      getBody,
      signal,
    );

    if (options.strict) {
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return openAICompatibleErrorResponse(options.label, response, errorData);
      }
      const data = await response.json();
      return openAICompatibleSuccessResponse(data);
    }

    const data = await response.json().catch(() => null);
    if (!data) {
      return lenientErrorResponse(options.label, `empty response (status ${response.status})`);
    }
    if (data.error) {
      const errMsg = lenientErrorDetail(data.error);
      const special = options.specialError?.(errMsg, options.baseUrl) ?? null;
      if (special) return { content: "", done: false, error: special };
      return lenientErrorResponse(options.label, errMsg);
    }
    if (!response.ok) {
      return lenientErrorResponse(options.label, `HTTP ${response.status} ${response.statusText}`);
    }
    return openAICompatibleSuccessResponse(data);
  } catch (error) {
    return streamFailure(options.logLabel, error);
  }
}

export function extractOpenAIStyleReasoning(data: unknown): string | undefined {
  const message = (data as { choices?: Array<{ message?: { reasoning?: string; reasoning_content?: string } }> })?.choices?.[0]?.message;
  if (!message || typeof message !== "object") return undefined;
  const candidates = [message.reasoning, message.reasoning_content];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

export function extractAnthropicThinking(data: unknown): string | undefined {
  const blocks = (data as { content?: Array<{ type?: string; thinking?: string }> })?.content;
  if (!Array.isArray(blocks)) return undefined;
  const parts: string[] = [];
  for (const block of blocks) {
    if (block && typeof block === "object" && block.type === "thinking" && typeof block.thinking === "string") {
      parts.push(block.thinking);
    }
  }
  return parts.length > 0 ? parts.join("\n") : undefined;
}

export function extractAnthropicText(data: unknown): string {
  const blocks = (data as { content?: unknown }).content;
  if (!Array.isArray(blocks)) return "";
  return blocks
    .filter(
      (block): block is { text: string } =>
        !!block && typeof block === "object" && typeof (block as { text?: unknown }).text === "string",
    )
    .map((block) => block.text)
    .join("");
}

export function extractOpenAICompatibleUsage(data: unknown): { inputTokens: number; outputTokens: number } | undefined {
  const usage = (data as { usage?: { prompt_tokens?: number; completion_tokens?: number } })?.usage;
  if (!usage) return undefined;
  const input = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
  const output = typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
  if (input === 0 && output === 0) return undefined;
  return { inputTokens: input, outputTokens: output };
}

export function extractAnthropicUsage(data: unknown): { inputTokens: number; outputTokens: number } | undefined {
  const usage = (data as { usage?: { input_tokens?: number; output_tokens?: number } })?.usage;
  if (!usage) return undefined;
  const input = typeof usage.input_tokens === "number" ? usage.input_tokens : 0;
  const output = typeof usage.output_tokens === "number" ? usage.output_tokens : 0;
  if (input === 0 && output === 0) return undefined;
  return { inputTokens: input, outputTokens: output };
}

export function buildOpenAICompatibleMessages(
  prompt: string,
  context?: AIContext,
): Array<{ role: string; content: string | ContentPart[] }> {
  const messages: Array<{ role: string; content: string | ContentPart[] }> = [
    { role: "system", content: buildOpenAICompatibleSystemPrompt(context) },
  ];

  if (context?.messageHistory && context.messageHistory.length > 0) {
    for (const msg of context.messageHistory) {
      messages.push({ role: msg.role, content: buildContentParts(msg.content, msg.attachments) });
    }
  }

  messages.push({ role: "user", content: buildContentParts(prompt, context?.attachments) });
  return messages;
}

export function buildOpenAICompatibleSystemPrompt(context?: AIContext): string {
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

  if (context?.projectType) {
    parts.push(`The current project is of type: ${context.projectType}`);
  }

  if (context?.documentTitle) {
    parts.push(`The current document is titled: ${context.documentTitle}`);
  }

  if (context?.writingStyleFragment) {
    parts.push(`WRITING STYLE:\n${context.writingStyleFragment}`);
  }

  if (context?.documentText) {
    parts.push(`\nDOCUMENT CONTENT:\n"""\n${context.documentText}\n"""`);
  }

  if (context?.selectedText) {
    parts.push(
      `\nSELECTED TEXT (you may ONLY modify this):\n"""\n${context.selectedText}\n"""`,
    );
  }

  parts.push(`
When the user explicitly asks you to modify, replace, or change text in the document, respond with the AURA_EDIT format:
<<<AURA_EDIT>>>
{"aura_edit": {"message": "Brief explanation", "operations": [{"op": "replace", "find": "exact text", "content": [{"type": "text", "text": "new text"}]}]}}
<<<END_AURA_EDIT>>>
Do NOT use AURA_EDIT for normal conversation - only for document edits.`);

  return parts.join("\n");
}

export class OpenAIProvider implements AIProvider {
  name = "openai";
  displayName = "OpenAI";
  isLocal = false;

  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    apiKey: string,
    model: string = "gpt-4o",
    baseUrl: string = "https://api.openai.com/v1",
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl;
  }

  setModel(model: string): void {
    this.model = model;
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    return runOpenAICompatibleStream({
      label: "OpenAI",
      logLabel: "OpenAI",
      baseUrl: this.baseUrl,
      endpoint: "/chat/completions",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      apiKey: { value: this.apiKey, error: "OpenAI: missing API key." },
      body: () => ({
        model: this.model,
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
      }),
      strict: true,
      attachController: (controller) => {
        this.abortController = controller;
      },
    });
  }

  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }
}

export class AnthropicProvider implements AIProvider {
  name = "anthropic";
  displayName = "Anthropic";
  isLocal = false;

  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    apiKey: string,
    model: string = "claude-sonnet-4-20250514",
    baseUrl: string = "https://api.anthropic.com/v1",
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl;
  }

  setModel(model: string): void {
    this.model = model;
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    if (!isValidHttpUrl(this.baseUrl)) {
      return invalidBaseUrlError("Anthropic", this.baseUrl);
    }
    if (!this.apiKey.trim()) {
      return { content: "", done: false, error: "Anthropic: missing API key." };
    }
    this.abortController = new AbortController();
    const signal = this.abortController.signal;

    try {
      const systemPrompt = buildAnthropicSystemPrompt(context);
      const userMessages = buildAnthropicMessages(prompt, context);

      const response = await postAiRequest(
        `${this.baseUrl}/messages`,
        {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": "2023-06-01",
        },
        () => ({
          model: this.model,
          max_tokens: 4096,
          system: systemPrompt,
          messages: userMessages,
        }),
        signal,
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        return openAICompatibleErrorResponse("Anthropic", response, errorData);
      }

      const data = await response.json();
      return anthropicSuccessResponse(data);
    } catch (error) {
      return streamFailure("Anthropic", error);
    }
  }

  stop(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }
}

/**
 * The instructions every model receives are ONE text.
 *
 * This is the same prompt as `buildOpenAICompatibleSystemPrompt`, called through: the two
 * versions in this file were kept in step by hand, and on 2026-09-29 they were compared line
 * by line - 58 lines each, identical - which nothing had been keeping true. One line added to
 * one of the two would have split the instructions between Anthropic-style services and the
 * rest. Both names stay because both are imported (manual-provider.ts and the Anthropic
 * provider below); the string itself is written once.
 *
 * The text is English on purpose: it is what the model reads, and every prompt this
 * program sends is written in English.
 */
export function buildAnthropicSystemPrompt(context?: AIContext): string {
  return buildOpenAICompatibleSystemPrompt(context);
}

export function buildAnthropicMessages(
  prompt: string,
  context?: AIContext,
): Array<{ role: string; content: unknown }> {
  const messages: Array<{ role: string; content: unknown }> = [];

  if (context?.messageHistory && context.messageHistory.length > 0) {
    for (const msg of context.messageHistory) {
      if (msg.role === "user" || msg.role === "assistant") {
        messages.push({ role: msg.role, content: toAnthropicContent(msg.content, msg.attachments) });
      }
    }
  }

  messages.push({ role: "user", content: toAnthropicContent(prompt, context?.attachments) });

  return messages;
}

export function toAnthropicContent(
  text: string,
  attachments?: Attachment[],
): string | Array<Record<string, unknown>> {
  if (!attachments || attachments.length === 0) return text;

  const blocks: Array<Record<string, unknown>> = [];
  const imageAttachments = attachments.filter((a) => a.kind === "image");
  const docAttachments = attachments.filter((a) => a.kind === "document");

  for (const img of imageAttachments) {
    blocks.push({
      type: "image",
      source: {
        type: "base64",
        media_type: img.mimeType,
        data: img.data,
      },
    });
  }

  let textContent = text;
  for (const doc of docAttachments) {
    textContent += `\n\n[Attached document: ${doc.filename}]\n"""\n${doc.data}\n"""`;
  }
  if (textContent.trim()) {
    blocks.push({ type: "text", text: textContent });
  }

  return blocks.length > 0 ? blocks : text;
}

export class DeepSeekProvider implements AIProvider {
  name = "deepseek";
  displayName = "DeepSeek";
  isLocal = false;

  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    apiKey: string,
    model: string = "deepseek-chat",
    baseUrl: string = "https://api.deepseek.com",
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl;
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    return runOpenAICompatibleStream({
      label: "DeepSeek",
      logLabel: "DeepSeek",
      baseUrl: this.baseUrl,
      endpoint: "/chat/completions",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      apiKey: { value: this.apiKey, error: "DeepSeek: missing API key." },
      body: () => ({
        model: this.model,
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
      }),
      strict: true,
      attachController: (controller) => {
        this.abortController = controller;
      },
    });
  }

  stop(): void {
    if (this.abortController) { this.abortController.abort(); this.abortController = null; }
  }
}

export class OpenRouterProvider implements AIProvider {
  name = "openrouter";
  displayName = "OpenRouter";
  isLocal = false;

  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    apiKey: string,
    model: string = "openai/gpt-4o",
    baseUrl: string = "https://openrouter.ai/api/v1",
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl;
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    return runOpenAICompatibleStream({
      label: "OpenRouter",
      logLabel: "OpenRouter",
      baseUrl: this.baseUrl,
      endpoint: "/chat/completions",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
        "HTTP-Referer": "https://aurawrite.app",
      },
      apiKey: { value: this.apiKey, error: "OpenRouter: missing API key." },
      body: () => ({
        model: this.model,
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
      }),
      strict: true,
      attachController: (controller) => {
        this.abortController = controller;
      },
    });
  }

  stop(): void {
    if (this.abortController) { this.abortController.abort(); this.abortController = null; }
  }
}

export class LMStudioProvider implements AIProvider {
  name = "lmstudio";
  displayName = "LM Studio";
  isLocal = true;

  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    model: string = "",
    baseUrl: string = "http://localhost:1234/v1",
  ) {
    this.model = model;
    this.baseUrl = this.normalizeBaseUrl(baseUrl);
  }

  private normalizeBaseUrl(url: string): string {
    let normalized = url.replace(/\/+$/, "");
    if (!normalized.match(/\/v1\/?$/)) {
      normalized = normalized + "/v1";
    }
    return normalized;
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    return runOpenAICompatibleStream({
      label: "LM Studio",
      logLabel: "LMStudio",
      baseUrl: this.baseUrl,
      endpoint: "/chat/completions",
      headers: { "Content-Type": "application/json" },
      model: {
        value: this.model,
        error: "LM Studio: missing model name. Type the model id exposed by your local server.",
      },
      body: () => ({
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
        model: this.model || "local-model",
      }),
      bodyOnce: true,
      strict: false,
      specialError: (errMsg, baseUrl) =>
        errMsg.includes("Unexpected endpoint or method")
          ? `LM Studio endpoint error: baseUrl must end with /v1. URL: ${baseUrl}/chat/completions. Server: ${errMsg}`
          : null,
      attachController: (controller) => {
        this.abortController = controller;
      },
    });
  }

  stop(): void {
    if (this.abortController) { this.abortController.abort(); this.abortController = null; }
  }
}

export class MiniMaxProvider implements AIProvider {
  name = "minimax";
  displayName = "MiniMax";
  isLocal = false;
  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    apiKey: string = "",
    model: string = "MiniMax-M3",
    baseUrl: string = "https://api.minimax.io/v1",
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  setModel(model: string): void {
    this.model = model;
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    return runOpenAICompatibleStream({
      label: "MiniMax",
      logLabel: "MiniMax",
      baseUrl: this.baseUrl,
      endpoint: "/chat/completions",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      apiKey: {
        value: this.apiKey,
        error: "MiniMax: missing API key. Add your MiniMax API key in Preferences > AI Provider.",
      },
      model: {
        value: this.model,
        error:
          "MiniMax: missing model name. Default: MiniMax-M3. See https://platform.minimax.io/docs/guides/models-intro for the full list.",
      },
      body: () => ({
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
        model: this.model,
      }),
      bodyOnce: true,
      strict: false,
      attachController: (controller) => {
        this.abortController = controller;
      },
    });
  }

  stop(): void {
    if (this.abortController) { this.abortController.abort(); this.abortController = null; }
  }
}

export class ZAIProvider implements AIProvider {
  name = "zai";
  displayName = "Z.ai (GLM)";
  isLocal = false;
  private apiKey: string;
  private model: string;
  private baseUrl: string;
  private abortController: AbortController | null = null;

  constructor(
    apiKey: string = "",
    model: string = "glm-5.1",
    baseUrl: string = "https://api.z.ai/api/paas/v4",
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  setModel(model: string): void {
    this.model = model;
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async stream(prompt: string, context?: AIContext): Promise<AIResponse> {
    return runOpenAICompatibleStream({
      label: "Z.ai",
      logLabel: "ZAI",
      baseUrl: this.baseUrl,
      endpoint: "/chat/completions",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${this.apiKey}`,
      },
      apiKey: {
        value: this.apiKey,
        error: "Z.ai: missing API key. Add your Z.ai API key in Preferences > AI Provider.",
      },
      model: {
        value: this.model,
        error: "Z.ai: missing model name. Default: glm-5.1. See https://docs.z.ai for the full list.",
      },
      body: () => ({
        messages: buildOpenAICompatibleMessages(prompt, context),
        stream: false,
        model: this.model,
      }),
      bodyOnce: true,
      strict: false,
      attachController: (controller) => {
        this.abortController = controller;
      },
    });
  }

  stop(): void {
    if (this.abortController) { this.abortController.abort(); this.abortController = null; }
  }
}
