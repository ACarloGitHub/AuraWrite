// ============================================================================
// Database Client for AuraWrite
// Tauri command invoker for SQLite operations
// ============================================================================

import { invoke } from "@tauri-apps/api/core";
import type {
  Project,
  Section,
  Document,
  Entity,
  EntityType,
  DocumentVersion,
  Link,
  IndexStatus,
  ProjectType,
} from "../types/database";

/**
 * One call to the Rust database commands: the only door out of this module.
 * A command without arguments is called with the command alone.
 */
function dbInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return args ? invoke<T>(command, args) : invoke<T>(command);
}

// ============================================================================
// PROJECTS
// ============================================================================

export async function createProject(project: Project): Promise<void> {
  await dbInvoke("db_create_project", { project });
}

export async function getProjects(): Promise<Project[]> {
  return await dbInvoke("db_get_projects");
}

export async function getProject(id: string): Promise<Project | null> {
  return await dbInvoke("db_get_project", { id });
}

export async function updateProject(project: Project): Promise<void> {
  await dbInvoke("db_update_project", { project });
}

export async function deleteProject(id: string): Promise<void> {
  await dbInvoke("db_delete_project", { id });
}

// ============================================================================
// SECTIONS
// ============================================================================

export async function createSection(section: Section): Promise<void> {
  await dbInvoke("db_create_section", { section });
}

export async function getSections(projectId: string): Promise<Section[]> {
  return await dbInvoke("db_get_sections", { projectId });
}

export async function updateSection(section: Section): Promise<void> {
  await dbInvoke("db_update_section", { section });
}

export async function deleteSection(id: string): Promise<void> {
  await dbInvoke("db_delete_section", { id });
}

// ============================================================================
// DOCUMENTS
// ============================================================================

export async function createDocument(document: Document): Promise<void> {
  await dbInvoke("db_create_document", { document });
}

export async function getDocuments(sectionId: string): Promise<Document[]> {
  return await dbInvoke("db_get_documents", { sectionId });
}

export async function getDocument(id: string): Promise<Document | null> {
  return await dbInvoke("db_get_document", { id });
}

export async function updateDocument(document: Document): Promise<void> {
  await dbInvoke("db_update_document", { document });
}

export async function deleteDocument(id: string): Promise<void> {
  await dbInvoke("db_delete_document", { id });
}

// ============================================================================
// REORDERING
// ============================================================================

export async function updateProjectsOrder(orders: [string, number][]): Promise<void> {
  await dbInvoke("db_update_projects_order", { orders });
}

export async function updateSectionsOrder(orders: [string, number][]): Promise<void> {
  await dbInvoke("db_update_sections_order", { orders });
}

export async function updateDocumentsOrder(orders: [string, number][]): Promise<void> {
  await dbInvoke("db_update_documents_order", { orders });
}

// ============================================================================
// ENTITIES
// ============================================================================

export async function createEntity(entity: Entity): Promise<void> {
  await dbInvoke("db_create_entity", { entity });
}

export async function getEntities(projectId: string): Promise<Entity[]> {
  return await dbInvoke("db_get_entities", { projectId });
}

export async function updateEntity(entity: Entity): Promise<void> {
  await dbInvoke("db_update_entity", { entity });
}

export async function deleteEntity(id: string): Promise<void> {
  await dbInvoke("db_delete_entity", { id });
}

// ============================================================================
// ENTITY TYPES
// ============================================================================

export async function createEntityType(entityType: EntityType): Promise<void> {
  await dbInvoke("db_create_entity_type", { entityType });
}

export async function getEntityTypes(projectId: string): Promise<EntityType[]> {
  return await dbInvoke("db_get_entity_types", { projectId });
}

export async function deleteEntityType(id: string): Promise<void> {
  await dbInvoke("db_delete_entity_type", { id });
}

// ============================================================================
// LINKS
// ============================================================================

export async function createLink(link: Link): Promise<void> {
  await dbInvoke("db_create_link", { link });
}

export async function getLinksBySource(sourceType: string, sourceId: string): Promise<Link[]> {
  return await dbInvoke("db_get_links_by_source", { sourceType, sourceId });
}

export async function getLinksByTarget(targetType: string, targetId: string): Promise<Link[]> {
  return await dbInvoke("db_get_links_by_target", { targetType, targetId });
}

export async function deleteLinksBySource(sourceType: string, sourceId: string): Promise<number> {
  return await dbInvoke("db_delete_links_by_source", { sourceType, sourceId });
}

export async function getEntityIndexStatus(targetType: string, targetId: string): Promise<IndexStatus> {
  return await dbInvoke("db_get_entity_index_status", { targetType, targetId });
}

// ============================================================================
// CONVENIENCE HELPERS
// ============================================================================

import {
  createProject as makeProject,
  createSection as makeSection,
  createDocument as makeDocument,
  DEFAULT_ENTITY_TYPES,
} from "../types/database";

/** One default entity type copied for a new project, with a fresh id. */
function newDefaultEntityType(projectId: string, template: EntityType): EntityType {
  return { ...template, project_id: projectId, id: crypto.randomUUID() };
}

/** Create one copy of every default entity type for a new novel project. */
async function createDefaultEntityTypes(projectId: string): Promise<EntityType[]> {
  const entityTypes: EntityType[] = [];
  for (const et of DEFAULT_ENTITY_TYPES) {
    const entityType = newDefaultEntityType(projectId, et);
    await createEntityType(entityType);
    entityTypes.push(entityType);
  }
  return entityTypes;
}

export async function createProjectWithDefaults(
  name: string,
  type: string = "novel",
  description?: string
): Promise<{ project: Project; sections: Section[]; entityTypes: EntityType[] }> {
  // Create project
  const project = makeProject(name, type as ProjectType, description);
  await createProject(project);

  // Create default sections (Book → Parts → Chapters structure placeholder)
  const sections: Section[] = [];
  // (Sections will be created by user later)

  // Create default entity types for novels
  const entityTypes: EntityType[] = type === "novel" ? await createDefaultEntityTypes(project.id) : [];

  return { project, sections, entityTypes };
}

// ============================================================================
// TEMPLATE SYSTEM
// ============================================================================

export async function listUserStyles(): Promise<{ id: string; name: string; prompt_fragment: string; created_at: number }[]> {
  return await dbInvoke("db_list_user_styles");
}

export async function createUserStyle(style: { id: string; name: string; prompt_fragment: string; created_at: number }): Promise<void> {
  await dbInvoke("db_create_user_style", { style });
}

export async function deleteUserStyle(id: string): Promise<void> {
  await dbInvoke("db_delete_user_style", { id });
}

/**
 * Apply a template to a freshly created project. Pass the project_id and the
 * full template spec. The Rust command runs the whole thing in a single
 * transaction (entity types + sections + documents + template_type update).
 */
export async function applyTemplate(
  projectId: string,
  template: unknown
): Promise<void> {
  await dbInvoke("apply_template", { projectId, template });
}

export async function createSectionWithDocuments(
  projectId: string,
  sectionName: string,
  documentTitle?: string,
  parentId?: string
): Promise<{ section: Section; documents: Document[] }> {
  // Get next order index
  const existingSections = await getSections(projectId);
  const orderIndex = existingSections.length;

  // Create section
  const section = makeSection(projectId, sectionName, orderIndex, parentId);
  await createSection(section);

  // Create document
  const document = makeDocument(section.id, documentTitle || "Untitled");
  await createDocument(document);

  return { section, documents: [document] };
}

// ============================================================================
// DOCUMENT VERSIONS
// ============================================================================

export async function createDocumentVersion(version: DocumentVersion): Promise<void> {
  await dbInvoke("db_create_document_version", { version });
}

export async function getLatestVersion(documentId: string): Promise<DocumentVersion | null> {
  return await dbInvoke("db_get_latest_version", { documentId });
}

export async function getVersions(documentId: string): Promise<DocumentVersion[]> {
  return await dbInvoke("db_get_versions", { documentId });
}

export async function cleanupOldVersions(documentId: string, keepCount: number): Promise<void> {
  await dbInvoke("db_cleanup_old_versions", { documentId, keepCount });
}

/** How many versions of a document are kept: the older ones are cleaned up. */
const VERSION_RETENTION = 10;

/** The next version number of a document: one past the highest, or 1 with no versions. */
function nextVersionNumber(versions: DocumentVersion[]): number {
  return versions.length > 0 ? Math.max(...versions.map((v) => v.version_number)) + 1 : 1;
}

/** The snapshot of one document at a given version number. */
function versionSnapshotFor(document: Document, versionNumber: number): DocumentVersion {
  return {
    id: crypto.randomUUID(),
    document_id: document.id,
    version_number: versionNumber,
    backup_path: "",
    content_json: document.content_json,
    word_count: document.word_count,
    note: undefined,
    size_bytes: document.content_json.length,
    created_at: Date.now(),
  };
}

/**
 * Crea una versione del documento (chiamato solo al salvataggio MANUALE)
 */
export async function saveDocumentVersion(document: Document): Promise<void> {
  // Ottieni il numero versione successivo
  const existingVersions = await getVersions(document.id);
  const nextNumber = nextVersionNumber(existingVersions);

  const version = versionSnapshotFor(document, nextNumber);
  await createDocumentVersion(version);
  
  // Mantieni solo le ultime 10 versioni
  await cleanupOldVersions(document.id, VERSION_RETENTION);
}