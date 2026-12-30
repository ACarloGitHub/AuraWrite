import { invoke, convertFileSrc } from "@tauri-apps/api/core";

/**
 * Image formats AuraWrite accepts, and the mime type each one has.
 *
 * One home on purpose: `chat.ts`, `toolbar.ts` and `image-node-view.ts` each
 * kept their own copy of the same two answers ("this name is an image" and
 * "this name is that mime"), and this file's own `getImageMimeType` was never
 * called. They import these now.
 *
 * `formats/html.ts` keeps its own, deliberately: its answer defaults to
 * `image/png` because the result goes into a data URI for the export, while an
 * unknown attachment must honestly say `application/octet-stream`.
 */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"];

const PASSTHROUGH_SCHEMES = [
  "http://",
  "https://",
  "data:",
  "file:",
  "blob:",
  "tauri:",
  "asset:",
];

export function isImageFilename(name: string): boolean {
  const lower = name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith("." + ext));
}

export function getImageMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

function hasPassthroughScheme(path: string): boolean {
  return PASSTHROUGH_SCHEMES.some((scheme) => path.startsWith(scheme));
}

function isAbsoluteLocalPath(path: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("/");
}

async function resolveAssetUrl(relativePath: string): Promise<string> {
  try {
    const absolutePath = await invoke<string>("get_image_asset_url", {
      relativePath,
    });
    return convertFileSrc(absolutePath);
  } catch (e) {
    console.warn("[image] get_image_asset_url failed:", e);
    return convertFileSrc(relativePath);
  }
}

function stripDataUrlPrefix(result: string): string {
  const commaIdx = result.indexOf(",");
  return commaIdx >= 0 ? result.substring(commaIdx + 1) : result;
}

async function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(stripDataUrlPrefix(result));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function assertImageFilename(name: string): void {
  if (!isImageFilename(name)) {
    throw new Error(`File ${name} is not a recognized image format`);
  }
}

export interface UploadedImage {
  src: string;
  filename: string;
  width: number | null;
  height: number | null;
}

export async function uploadImageFile(file: File): Promise<UploadedImage> {
  assertImageFilename(file.name);
  const base64 = await readFileAsBase64(file);
  const relativePath: string = await invoke("save_image_to_assets", {
    filename: file.name,
    base64Content: base64,
  });
  const dimensions = await getImageDimensionsFromFile(file);
  return {
    src: relativePath,
    filename: file.name,
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
  };
}

export async function resolveImageSrc(relativePath: string): Promise<string> {
  if (!relativePath) return "";
  if (hasPassthroughScheme(relativePath)) return relativePath;
  if (isAbsoluteLocalPath(relativePath)) {
    return convertFileSrc(relativePath);
  }
  return resolveAssetUrl(relativePath);
}

function measureImage(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function getImageDimensionsFromFile(
  file: File
): Promise<{ width: number; height: number } | null> {
  return measureImage(URL.createObjectURL(file));
}
