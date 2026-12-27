// ============================================================================
// Obsidian Vault Export (D1)
//
// Exports an AuraWrite project as an Obsidian-compatible vault.
//
// Vault structure:
//   <root>/<vaultName>/
//     _Index.md                      ← mechanical structure index
//     <Section 1>/
//       <Doc 1>.md
//       <Doc 1>/
//         _attachments/
//           <Doc 1>/image1.png
//       <Subsection 1.1>/
//         <Doc 2>.md
//     <Section 2>/
//       ...
//
// Wikilink convention: [[Title]] (without .md). The slug is the document title.
// If two documents in the vault share the same title, the wikilink is ambiguous
// and Obsidian will resolve it by selecting the first match.
//
// Frontmatter (YAML, parser custom, no library):
//   ---
//   title: "Doc title"
//   date: 2026-06-11
//   tags: [tag1, tag2]
//   ---
//
// Image references in the .md files use Obsidian embed syntax:
//   ![[_attachments/<doc-title>/image.png]]
//
// Atomicity: all file writes go through `vault_write_file` Tauri command which
// uses a .tmp + rename pattern. If the export fails mid-way, the partially
// written vault folder is left in place (caller is responsible for cleanup).
// ============================================================================

import { invoke } from "@tauri-apps/api/core";
import { getProject, getSections } from "../database/db";
import type { Project, Section, Document } from "../types/database";
import { toMarkdownWithRewrites } from "./markdown";

// ---------------------------------------------------------------------------
// Tauri command wrappers (mirror src-tauri/src/vault_export.rs)
// ---------------------------------------------------------------------------

async function vaultCreateDir(path: string): Promise<void> {
  await invoke("vault_create_dir", { path });
}

async function vaultCheckPath(path: string): Promise<"missing" | "file" | "dir"> {
  return (await invoke<string>("vault_check_path", { path })) as
    | "missing"
    | "file"
    | "dir";
}

async function vaultWriteFile(path: string, contents: string): Promise<void> {
  await invoke("vault_write_file", { path, contents });
}

async function vaultCopyFile(src: string, dest: string): Promise<string> {
  return await invoke<string>("vault_copy_file", { src, dest });
}

// ---------------------------------------------------------------------------
// Filename sanitization
// ---------------------------------------------------------------------------

/**
 * Sanitize a string so it can be used as a file/folder name across Windows,
 * macOS, and Linux. Replaces illegal chars with `-`, collapses whitespace,
 * trims dots/spaces at the edges.
 */
export function sanitizeFilename(name: string): string {
  if (!name) return "untitled";
  // Replace illegal chars (Windows-forbidden: \ / : * ? " < > |, plus control chars)
  let s = name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-") // eslint-disable-line no-control-regex
    .replace(/\s+/g, " ")
    .trim();
  // Trim trailing dots and spaces (Windows hates them)
  s = s.replace(/[.\s]+$/, "");
  if (!s) s = "untitled";
  return s;
}

// ---------------------------------------------------------------------------
// YAML frontmatter (parser custom, no library)
// ---------------------------------------------------------------------------

function escapeYamlString(s: string): string {
  // Wrap in double quotes, escape backslashes and double quotes
  return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function formatDate(timestamp: number): string {
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function buildFrontmatter(doc: Document): string {
  const title = escapeYamlString(doc.title || "Untitled");
  const date = formatDate(doc.updated_at || doc.created_at || Date.now());
  const tagsLine = doc.tags
    ? doc.tags
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
        .map((t) => escapeYamlString(t))
        .join(", ")
    : "";
  const tags = tagsLine ? `[${tagsLine}]` : "[]";
  return `---\ntitle: ${title}\ndate: ${date}\ntags: ${tags}\n---\n\n`;
}

// ---------------------------------------------------------------------------
// Document content conversion
// ---------------------------------------------------------------------------

/** The attachments/ path for an image source, or null to keep it as-is. */
function vaultImagePath(src: string, safeDocTitle: string): string | null {
  if (
    src.startsWith("asset://") ||
    src.startsWith("http://asset.localhost")
  ) {
    const fileName = srcFilenameFromAssetUrl(src);
    return `attachments/${safeDocTitle}-${fileName}`;
  }
  if (src.startsWith("images/")) {
    const fileName = src.substring("images/".length);
    return `attachments/${safeDocTitle}-${fileName}`;
  }
  return null; // keep as-is for data: or http(s) URLs
}

/** The wikilink for an internal document link, or null to keep it as-is. */
function vaultLinkPath(href: string, allDocs: Document[]): string | null {
  const m = href.match(/^aurawrite-doc:\/\/([a-zA-Z0-9-]+)$/);
  if (m) {
    const id = m[1];
    const target = allDocs.find((d) => d.id === id);
    return `[[${target ? target.title : id}]]`;
  }
  return null; // keep as-is for http(s), mailto, etc.
}

/**
 * Convert a single document's ProseMirror JSON content to a .md file string,
 * including the YAML frontmatter and the markdown body.
 *
 * Wikilink conversion: internal links (link mark) that point to other documents
 * in the same project are emitted as `[[Title]]`. External links stay as
 * `[label](url)`. Images are left as-is (handled separately by the caller when
 * copying attachments).
 */
function documentToMarkdown(
  doc: Document,
  allDocs: Document[]
): string {
  const frontmatter = buildFrontmatter(doc);
  const bodyJson = doc.content_json || "";
  if (!bodyJson.trim()) {
    return frontmatter + "(empty document)\n";
  }
  const safeDocTitle = sanitizeFilename(doc.title);
  let body = "";
  try {
    const json = JSON.parse(bodyJson);
    body = toMarkdownWithRewrites(json, {
      // Image: rewrite asset://, http://asset.localhost/, or images/
      // relative paths into the vault's flat attachments/ folder.
      // The link uses Obsidian wikilink syntax ![[attachments/<file>]] so
      // Obsidian resolves it regardless of the .md file's depth in the
      // vault tree.
      useObsidianWikilinks: true,
      imagePathFor: (src: string) => vaultImagePath(src, safeDocTitle),
      // Link: rewrite aurawrite-doc://<id> to [[Title]]
      linkPathFor: (href: string) => vaultLinkPath(href, allDocs),
    });
  } catch (e) {
    // Fallback: emit a warning block with the raw JSON
    body = `> ⚠ Could not parse ProseMirror content: ${(e as Error).message}\n\n\`\`\`json\n${bodyJson}\n\`\`\`\n`;
  }
  return frontmatter + body;
}

// ---------------------------------------------------------------------------
// Image extraction (copy from app data to _attachments)
// ---------------------------------------------------------------------------

/**
 * Walk the document's ProseMirror JSON and collect all image src URLs.
 * Returns the list of image sources to copy to the _attachments folder.
 *
 * Supports:
 *  - `asset://localhost/...` and `http://asset.localhost/...` (Tauri asset protocol)
 *  - Relative paths like `images/1234-foo.png` (the format saved by
 *    `save_image_to_assets` Rust command)
 *  - `http://` and `https://` URLs (skipped — too risky to fetch during export)
 *  - `data:` URIs (skipped — too large to round-trip through base64)
 */
function collectImageSources(docJson: string): string[] {
  if (!docJson) return [];
  let json: any;
  try {
    json = JSON.parse(docJson);
  } catch {
    return [];
  }
  const sources: string[] = [];
  const walk = (node: any) => {
    if (!node) return;
    if ((node.type === "image" || node.type === "figure") && typeof node.attrs?.src === "string") {
      const src: string = node.attrs.src;
      if (
        src.startsWith("asset://") ||
        src.startsWith("http://asset.localhost") ||
        src.startsWith("images/")
      ) {
        sources.push(src);
      }
    }
    if (Array.isArray(node.content)) {
      node.content.forEach(walk);
    }
  };
  walk(json);
  return sources;
}

/**
 * Resolve a relative image src (e.g. `images/1234-foo.png`) to its absolute
 * filesystem path via the `read_image_asset_path` Tauri command. Returns
 * null if the path cannot be resolved (e.g. file not found).
 */
async function resolveImageAssetPath(
  src: string
): Promise<string | null> {
  try {
    const path = await invoke<string>("read_image_asset_path", {
      relativePath: src,
    });
    return path;
  } catch (e) {
    console.warn(
      `[vault-export] Could not resolve image path ${src}:`,
      (e as Error).message
    );
    return null;
  }
}

// ---------------------------------------------------------------------------
// Section tree helpers
// ---------------------------------------------------------------------------

/**
 * Build a tree of sections from a flat list. Root sections have
 * parent_id === null/undefined. Children are grouped under their parent.
 */
interface SectionNode {
  section: Section;
  children: SectionNode[];
}

/** The documents of a section, in order_index order. */
function sectionDocs(allDocs: Document[], sectionId: string): Document[] {
  return allDocs
    .filter((d) => d.section_id === sectionId)
    .sort((a, b) => a.order_index - b.order_index);
}

function buildSectionTree(sections: Section[]): SectionNode[] {
  const byId = new Map<string, SectionNode>();
  for (const s of sections) {
    byId.set(s.id, { section: s, children: [] });
  }
  const roots: SectionNode[] = [];
  for (const s of sections) {
    const node = byId.get(s.id)!;
    if (s.parent_id && byId.has(s.parent_id)) {
      byId.get(s.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  // Sort by order_index at every level
  const sortRec = (nodes: SectionNode[]) => {
    nodes.sort((a, b) => a.section.order_index - b.section.order_index);
    nodes.forEach((n) => sortRec(n.children));
  };
  sortRec(roots);
  return roots;
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export interface ExportResult {
  /** Total number of .md files written. */
  filesWritten: number;
  /** Total number of images copied. */
  imagesCopied: number;
  /** The absolute path of the vault root. */
  vaultPath: string;
}

export interface ExportOptions {
  /** The project ID to export. */
  projectId: string;
  /** The parent directory where the vault folder will be created. */
  parentDir: string;
  /** The name of the vault folder (will be sanitized). */
  vaultName: string;
  /** If true, refuses to overwrite if the target folder already exists. */
  failIfExists?: boolean;
  /** Callback to report progress (0..1). */
  onProgress?: (fraction: number, message: string) => void;
}

/** Copy a document's images into <vaultPath>/attachments; returns how many were copied. */
async function copyDocumentImages(doc: Document, vaultPath: string): Promise<number> {
  // Images: write to vault-root /attachments/ with a name that
  // includes the doc title to avoid collisions across docs.
  // The .md file uses Obsidian wikilink syntax ![[attachments/<file>]]
  // which Obsidian resolves reliably regardless of where the .md sits.
  const imgSources = collectImageSources(doc.content_json);
  if (imgSources.length === 0) return 0;
  const vaultAttachmentsDir = joinPath(vaultPath, "attachments");
  await vaultCreateDir(vaultAttachmentsDir);
  let copied = 0;
  for (const src of imgSources) {
    try {
      const baseName = srcFilenameFromAssetUrl(src);
      // Prefix with the doc title to avoid name collisions between docs
      // (e.g. two docs both have an image named "cover.png")
      const fileName = `${sanitizeFilename(doc.title)}-${baseName}`;
      const destPath = joinPath(vaultAttachmentsDir, fileName);
      await copyAssetToLocal(src, destPath);
      copied++;
    } catch (e) {
      console.warn(
        `[vault-export] Failed to copy image ${src}:`,
        (e as Error).message
      );
    }
  }
  return copied;
}

/** The target vault path after checking it does not clash with a file or an existing folder. */
async function ensureVaultTarget(
  parentDir: string,
  safeVaultName: string,
  failIfExists: boolean | undefined
): Promise<string> {
  const vaultPath = joinPath(parentDir, safeVaultName);
  const pathStatus = await vaultCheckPath(vaultPath);
  if (pathStatus === "dir") {
    if (failIfExists !== false) {
      // Suggest an alternative name
      const suggested = await suggestAvailableName(parentDir, safeVaultName);
      throw new Error(
        `Vault folder already exists: ${vaultPath}\nSuggested name: ${suggested}`
      );
    }
  } else if (pathStatus === "file") {
    throw new Error(`A file with the same name exists: ${vaultPath}`);
  }
  return vaultPath;
}

/**
 * Export a project to an Obsidian vault.
 * Returns a summary of what was created.
 * Throws on any error (caller is responsible for cleanup of partial vault).
 */
export async function exportProjectToVault(
  opts: ExportOptions
): Promise<ExportResult> {
  const { projectId, parentDir, vaultName, onProgress } = opts;

  // 1. Load project + sections
  onProgress?.(0.05, "Loading project...");
  const project = await getProject(projectId);
  if (!project) {
    throw new Error(`Project not found: ${projectId}`);
  }
  const sectionsFlat = await getSections(projectId);

  // 2. Sanitize vault name
  const safeVaultName = sanitizeFilename(vaultName);
  if (!safeVaultName) {
    throw new Error("Invalid vault name");
  }

  // 3-4. Determine the final vault path and check it does not clash
  const vaultPath = await ensureVaultTarget(parentDir, safeVaultName, opts.failIfExists);

  // 5. Create vault root
  await vaultCreateDir(vaultPath);
  onProgress?.(0.1, `Created vault at ${vaultPath}`);

  // 6. Build section tree
  const sectionTree = buildSectionTree(sectionsFlat);

  // 7. Load ALL documents up front
  onProgress?.(0.15, "Loading documents...");
  const allDocs = await loadAllDocuments(sectionsFlat);

  // 8. Write all sections + documents
  let filesWritten = 0;
  let imagesCopied = 0;
  const totalSteps = allDocs.length + sectionTree.length + 1; // +1 for _Index.md
  let step = 0;

  // Recursive section walker
  const walkSection = async (node: SectionNode, currentDir: string) => {
    const sectionFolderName = sanitizeFilename(node.section.name);
    const sectionDir = joinPath(currentDir, sectionFolderName);
    await vaultCreateDir(sectionDir);
    filesWritten++; // Counting each section folder as a "file" written (for progress)

    // Documents in this section
    const docsInSection = sectionDocs(allDocs, node.section.id);

    for (const doc of docsInSection) {
      step++;
      onProgress?.(0.1 + 0.7 * (step / totalSteps), `Writing ${doc.title}...`);

      // Markdown content
      const md = documentToMarkdown(doc, allDocs);
      const docFileName = sanitizeFilename(doc.title) + ".md";
      const docPath = joinPath(sectionDir, docFileName);
      await vaultWriteFile(docPath, md);
      filesWritten++;

      imagesCopied += await copyDocumentImages(doc, vaultPath);
    }

    // Recurse into subsections
    for (const child of node.children) {
      await walkSection(child, sectionDir);
    }
  };

  for (const root of sectionTree) {
    await walkSection(root, vaultPath);
  }

  // 9. Write _Index.md (mechanical structure index)
  step++;
  onProgress?.(0.85, "Writing _Index.md...");
  const indexContent = buildMechanicalIndex(project, sectionTree, allDocs);
  await vaultWriteFile(joinPath(vaultPath, "_Index.md"), indexContent);
  filesWritten++;

  onProgress?.(1.0, "Export complete");
  return { filesWritten, imagesCopied, vaultPath };
}

// ---------------------------------------------------------------------------
// Mechanical structure index
// ---------------------------------------------------------------------------

function buildMechanicalIndex(
  project: Project,
  sectionTree: SectionNode[],
  allDocs: Document[]
): string {
  const lines: string[] = [];
  lines.push("---");
  lines.push(`title: "Index"`);
  lines.push(`date: ${formatDate(Date.now())}`);
  lines.push("tags: []");
  lines.push("---");
  lines.push("");
  lines.push(`# ${project.name || "Project"} — Index`);
  lines.push("");
  lines.push("Auto-generated index of the project structure.");
  lines.push("");

  const renderSection = (node: SectionNode, depth: number) => {
    const indent = "  ".repeat(depth);
    const sectionName = node.section.name;
    const folderName = sanitizeFilename(sectionName);
    lines.push(`${indent}- **${sectionName}** (\`${folderName}/\`)`);
    const docs = sectionDocs(allDocs, node.section.id);
    for (const d of docs) {
      const docName = sanitizeFilename(d.title);
      lines.push(`${indent}  - [[${d.title}]] (\`${folderName}/${docName}.md\`)`);
    }
    for (const c of node.children) {
      renderSection(c, depth + 1);
    }
  };

  for (const root of sectionTree) {
    renderSection(root, 0);
  }

  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// Path utilities (cross-platform)
// ---------------------------------------------------------------------------

function joinPath(...parts: string[]): string {
  // Use forward slashes; Tauri/Rust handle the conversion.
  // Strip any trailing/leading slashes from each part, then join, keeping the
  // leading separator of the first part (an absolute parent path stays absolute).
  const cleaned = parts
    .map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ""))
    .filter((p) => p.length > 0);
  const leading = /^[\\/]+/.exec(parts[0] ?? "")?.[0] ?? "";
  return leading + cleaned.join("/");
}

function srcFilenameFromAssetUrl(src: string): string {
  // Examples:
  //   asset://localhost/<encoded path>            → basename of decoded path
  //   http://asset.localhost/<encoded path>        → same
  let path = src;
  if (path.startsWith("asset://localhost/")) {
    path = decodeURIComponent(path.substring("asset://localhost/".length));
  } else if (path.startsWith("http://asset.localhost/")) {
    path = decodeURIComponent(path.substring("http://asset.localhost/".length));
  } else if (path.startsWith("asset://")) {
    path = decodeURIComponent(path.substring("asset://".length));
  }
  // Strip any Windows path prefix like C:\ or C:/
  path = path.replace(/^[A-Z]:[\\/]/, "");
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || "image";
}

/** Base64 of a byte array, encoded in chunks to avoid call stack issues. */
function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + chunk))
    );
  }
  return btoa(binary);
}

/**
 * Copy an image from one of the supported src shapes to a local path.
 * Throws on failure (caller catches and logs a warning).
 *
 * Supports:
 *  - `images/...` relative paths: resolved via read_image_asset_path, then
 *    copied with vault_copy_file
 *  - `asset://localhost/...` / `http://asset.localhost/...`: fetched via the
 *    browser, then written via vault_write_file_bytes
 */
async function copyAssetToLocal(
  assetUrl: string,
  destPath: string
): Promise<void> {
  if (assetUrl.startsWith("images/")) {
    // Resolve the relative path to an absolute filesystem path, then copy.
    const absPath = await resolveImageAssetPath(assetUrl);
    if (!absPath) {
      throw new Error(`Could not resolve relative image path: ${assetUrl}`);
    }
    await vaultCopyFile(absPath, destPath);
    return;
  }

  // asset:// or http://asset.localhost/: fetch via browser, write via base64
  const response = await fetch(assetUrl);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${assetUrl}`);
  }
  const blob = await response.blob();
  const buffer = await blob.arrayBuffer();
  const base64 = encodeBase64(new Uint8Array(buffer));
  await invoke("vault_write_file_bytes", { path: destPath, base64 });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadDocumentsForSection(sectionId: string): Promise<Document[]> {
  const { getDocuments } = await import("../database/db");
  return await getDocuments(sectionId);
}

async function loadAllDocuments(sections: Section[]): Promise<Document[]> {
  const allDocs: Document[] = [];
  for (const s of sections) {
    const docs = await loadDocumentsForSection(s.id);
    allDocs.push(...docs);
  }
  return allDocs;
}

async function suggestAvailableName(
  parentDir: string,
  baseName: string
): Promise<string> {
  for (let i = 2; i < 100; i++) {
    const candidate = `${baseName} (${i})`;
    const path = joinPath(parentDir, candidate);
    const status = await vaultCheckPath(path);
    if (status === "missing") return candidate;
  }
  return `${baseName} (100+)`;
}
