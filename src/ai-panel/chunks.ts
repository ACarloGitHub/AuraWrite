import { CHARS_PER_TOKEN, estimateTokensFromText } from "./token-counter";

export interface Chunk {
  id: string;
  index: number;
  title: string;
  content: string;
  startOffset: number;
  endOffset: number;
}

export interface ChunkSettings {
  maxTokens: number;
  tokensPerChunk: number;
}

const DEFAULT_MAX_TOKENS = 8000;

export function getChunkSettings(): ChunkSettings {
  const saved = localStorage.getItem("aurawrite-ai-settings");
  if (saved) {
    const settings = JSON.parse(saved);
    return {
      maxTokens: settings.maxContextTokens || DEFAULT_MAX_TOKENS,
      tokensPerChunk: settings.tokensPerChunk || DEFAULT_MAX_TOKENS,
    };
  }
  return { maxTokens: DEFAULT_MAX_TOKENS, tokensPerChunk: DEFAULT_MAX_TOKENS };
}

export function saveChunkSettings(settings: ChunkSettings): void {
  const saved = localStorage.getItem("aurawrite-ai-settings");
  const current = saved ? JSON.parse(saved) : {};
  current.maxContextTokens = settings.maxTokens;
  current.tokensPerChunk = settings.tokensPerChunk;
  localStorage.setItem("aurawrite-ai-settings", JSON.stringify(current));
}

/**
 * The weight of a text, in tokens — the same estimate the context bar and the
 * request accounting use (`token-counter.ts`). The formula lives there and is
 * called from here; a rough rule kept in two places starts lying to one of its
 * users the moment either copy is tuned.
 */
export function estimateTokenCount(text: string): number {
  return estimateTokensFromText(text);
}

function splitIntoSentences(text: string): string[] {
  return text.match(/[^.!?]+[.!?]*/g) || [text];
}

function makeChunk(
  documentTitle: string,
  index: number,
  content: string,
  startOffset: number,
  endOffset: number,
): Chunk {
  const paddedTitle = String(index + 1).padStart(3, "0");
  return {
    id: `${documentTitle}-chunk_${paddedTitle}`,
    index,
    title: `${documentTitle}-chunk_${paddedTitle}`,
    content,
    startOffset,
    endOffset,
  };
}

export function splitIntoChunks(
  text: string,
  documentTitle: string,
  maxTokens?: number,
): Chunk[] {
  const settings = getChunkSettings();
  const limit = maxTokens || settings.tokensPerChunk;
  const charLimit = limit * CHARS_PER_TOKEN;

  if (text.length <= charLimit) {
    return [makeChunk(documentTitle, 0, text, 0, text.length)];
  }

  const chunks: Chunk[] = [];
  const sentences = splitIntoSentences(text);
  let currentChunk = "";
  let currentLength = 0;
  let chunkIndex = 0;
  let startOffset = 0;
  let chunkStartOffset = 0;

  for (const sentence of sentences) {
    const sentenceLen = sentence.length;

    if (currentLength + sentenceLen > charLimit && currentChunk.length > 0) {
      chunks.push(makeChunk(documentTitle, chunkIndex, currentChunk.trim(), chunkStartOffset, startOffset));

      chunkIndex++;
      currentChunk = "";
      currentLength = 0;
      chunkStartOffset = startOffset;
    }

    currentChunk += sentence;
    currentLength += sentenceLen;
    startOffset += sentenceLen;
  }

  if (currentChunk.trim().length > 0) {
    chunks.push(makeChunk(documentTitle, chunkIndex, currentChunk.trim(), chunkStartOffset, startOffset));
  }

  return chunks;
}

export function findChunkForPosition(
  chunks: Chunk[],
  position: number,
): Chunk | null {
  for (const chunk of chunks) {
    if (position >= chunk.startOffset && position <= chunk.endOffset) {
      return chunk;
    }
  }
  return null;
}

export function getChunkById(chunks: Chunk[], id: string): Chunk | null {
  return chunks.find((c) => c.id === id) || null;
}
