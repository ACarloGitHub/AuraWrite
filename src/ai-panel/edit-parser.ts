import type { AuraEdit } from "./operations";

function parseAuraEditJson(json: string): AuraEdit | null {
  try {
    const parsed = JSON.parse(json);
    if (parsed.aura_edit) return parsed;
  } catch {
    // continue
  }
  return null;
}

function balancedObjectText(text: string, startIdx: number): string {
  let endIdx = text.length - 1;
  let braceCount = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") braceCount++;
    else if (ch === "}") {
      braceCount--;
      if (braceCount === 0) {
        endIdx = i + 1;
        break;
      }
    }
  }
  return text.slice(startIdx, endIdx);
}

function parseKeyedAuraEdit(text: string): AuraEdit | null {
  const keyMatch = text.match(/\{\s*"aura_edit"\s*:/);
  if (!keyMatch) return null;
  try {
    const startIdx = keyMatch.index ?? 0;
    const jsonStr = balancedObjectText(text, startIdx);
    return parseAuraEditJson(jsonStr);
  } catch {
    return null;
  }
}

export function parseAuraEdit(response: string): AuraEdit | null {
  const trimmed = response.trim();

  const delimitedMatch = trimmed.match(
    /<<<AURA_EDIT>>>\s*([\s\S]*?)\s*<<<END_AURA_EDIT>>>/,
  );
  if (delimitedMatch) {
    const parsed = parseAuraEditJson(delimitedMatch[1]);
    if (parsed) return parsed;
  }

  const jsonBlockMatch = trimmed.match(/```json\n([\s\S]*?)\n```/);
  if (jsonBlockMatch) {
    const parsed = parseAuraEditJson(jsonBlockMatch[1]);
    if (parsed) return parsed;
  }

  const keyed = parseKeyedAuraEdit(trimmed);
  if (keyed) return keyed;

  return null;
}

export function hasValidOperations(edit: AuraEdit): boolean {
  return (
    edit.aura_edit !== undefined &&
    Array.isArray(edit.aura_edit.operations) &&
    edit.aura_edit.operations.length > 0
  );
}
