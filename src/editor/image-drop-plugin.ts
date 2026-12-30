import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { insertImageFromFile } from "./image-commands";

const imageDropPluginKey = new PluginKey("imageDrop");

/** Whether a drag carries files (the browser's "Files" drag type). */
function dragHasFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

/** The image files of a drop, recognised by extension. */
function imageFilesOf(files: FileList): File[] {
  return Array.from(files).filter((f) =>
    /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(f.name)
  );
}

/** The pasted items that are image files. */
function imageItemsOf(items: DataTransferItemList): DataTransferItem[] {
  return Array.from(items).filter(
    (item) => item.kind === "file" && item.type.startsWith("image/")
  );
}

/** Insert dropped image files one after the other. */
async function insertImageFiles(view: EditorView, files: File[]): Promise<void> {
  for (const file of files) {
    await insertImageFromFile(view, file);
  }
}

/** Insert the pasted image items one after the other, skipping empty ones. */
async function insertImageItems(view: EditorView, items: DataTransferItem[]): Promise<void> {
  for (const item of items) {
    const file = item.getAsFile();
    if (file) await insertImageFromFile(view, file);
  }
}

export function createImageDropPlugin() {
  return new Plugin({
    key: imageDropPluginKey,
    props: {
      handleDOMEvents: {
        dragover(view: EditorView, event: DragEvent) {
          if (!dragHasFiles(event)) return false;
          event.preventDefault();
          return true;
        },
        drop(view: EditorView, event: DragEvent) {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          event.preventDefault();
          const imageFiles = imageFilesOf(files);
          if (imageFiles.length === 0) return false;
          void insertImageFiles(view, imageFiles);
          return true;
        },
      },
    },
  });
}

export function createImagePastePlugin() {
  return new Plugin({
    key: new PluginKey("imagePaste"),
    props: {
      handleDOMEvents: {
        paste(view: EditorView, event: ClipboardEvent) {
          const items = event.clipboardData?.items;
          if (!items) return false;
          const imageItems = imageItemsOf(items);
          if (imageItems.length === 0) return false;
          event.preventDefault();
          void insertImageItems(view, imageItems);
          return true;
        },
      },
    },
  });
}
