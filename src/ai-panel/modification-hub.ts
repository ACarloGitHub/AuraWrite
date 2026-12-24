type DocumentChange = {
  from: number;
  oldLen: number;
  newLen: number;
};

type Source = "suggestions" | "ai_assistant" | "external";

type ChangeListener = (change: DocumentChange, source: Source) => void;

const listeners: Map<string, ChangeListener> = new Map();

function removeListener(id: string): void {
  listeners.delete(id);
}

export function subscribeToChanges(
  id: string,
  listener: ChangeListener,
): () => void {
  listeners.set(id, listener);
  return () => {
    removeListener(id);
  };
}

export function unsubscribe(id: string): void {
  removeListener(id);
}

export function notifyDocumentChange(
  change: DocumentChange,
  source: Source,
): void {
  listeners.forEach((listener) => {
    listener(change, source);
  });
}

export function getActiveListeners(): string[] {
  return Array.from(listeners.keys());
}
