import { formatContextNumber, getContextWindow, type ContextWindowEntry } from "./context-window";
import { getSessionUsage } from "./chat-session-usage";
import type { TokenUsage } from "./token-counter";

let providerName = "minimax";
let modelName = "MiniMax-M3";

export function setContextFooterModel(provider: string, model: string): void {
  providerName = provider || providerName;
  modelName = model || modelName;
  updateContextFooter();
}

function footerContextText(usage: TokenUsage, window: ContextWindowEntry, pct: number): string {
  const used = formatContextNumber(usage.totalTokens);
  const cap = formatContextNumber(window.context);
  const pctStr = `${pct.toFixed(1)}%`;
  // The marker must cover both halves of the fraction: the measured usage AND
  // the limit itself (a manually registered service may report nothing, and
  // then the limit is only a guess).
  const estimated = usage.source === "estimated" || window.source === "estimated";
  return `Context ${used} / ${cap} (${pctStr})${estimated ? " ~est." : ""}`;
}

function paintContextBar(barEl: HTMLElement, clamped: number): void {
  const widthStr = `${clamped.toFixed(1)}%`;
  barEl.style.width = widthStr;
  barEl.classList.remove("warn", "danger");
  if (clamped >= 90) {
    barEl.classList.add("danger");
  } else if (clamped >= 70) {
    barEl.classList.add("warn");
  }
}

export function updateContextFooter(): void {
  const barEl = document.getElementById("ai-context-bar-fill");
  const textEl = document.getElementById("ai-context-text");
  if (!barEl || !textEl) return;

  const window = getContextWindow(providerName, modelName);
  const usage = getSessionUsage();
  const pct = window.context > 0 ? (usage.totalTokens / window.context) * 100 : 0;
  const clamped = Math.min(100, Math.max(0, pct));

  paintContextBar(barEl as HTMLElement, clamped);

  textEl.textContent = footerContextText(usage, window, pct);
}
