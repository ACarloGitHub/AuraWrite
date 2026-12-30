// lib.rs - Tauri commands for AuraWrite

use std::sync::Mutex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use tauri::{Manager, State, WindowEvent};
use tracing_subscriber::EnvFilter;

// Import modules
mod database;
mod embeddings;
mod updates;
mod fonts;
mod resources;
mod vault_export;
mod ebook;
mod secrets;
mod workspace;
mod permissions;
mod planner;
mod chat_db;
mod compaction;
mod web_tools;
mod ai_http;
mod wiki;
mod wiki_store;
mod fs_tools;
mod exec_tools;
mod data_privacy;
mod channel;
mod ocr;
mod ocr_ai;
mod audiobook_gen;
use database::*;
use updates::*;
use fonts::*;
use resources::*;
use vault_export::*;
use ebook::{
    ebook_work_dir, ebook_work_delete, ebook_work_list, ebook_list_all, ebook_reader_dir,
    ebook_reader_delete, reader_books_load, reader_books_save, reader_state_load, reader_state_save,
};
use audiobook_gen::{
    audiobook_generator_export, audiobook_generator_set_path, audiobook_generator_status,
};
use secrets::*;
use workspace::*;
use permissions::*;
use planner::*;
use chat_db::*;
use compaction::*;
use web_tools::*;
use ai_http::{ai_http_cancel, ai_http_request};
use wiki::*;
use fs_tools::*;
use exec_tools::*;
use data_privacy::*;
use channel::{channel_reply, channel_start, channel_status, channel_stop, ChannelState};
use ocr::*;
use ocr_ai::*;

// State containing the database connection
pub struct AppState {
    db: Mutex<Connection>,
}

/// Kill all llama-server processes spawned by AuraWrite.
/// Called on app shutdown to free VRAM/RAM.
fn kill_llamacpp_processes() {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/IM", "llama-server.exe", "/T"])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .output();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = std::process::Command::new("pkill")
            .args(["-9", "-f", "llama-server"])
            .output();
    }
}

// ============================================================================
// PROJECT COMMANDS
// ============================================================================

#[tauri::command]
fn db_create_project(state: State<AppState>, project: Project) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_project(&*conn, &project).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_projects(state: State<AppState>) -> Result<Vec<Project>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_projects(&*conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_project(state: State<AppState>, id: String) -> Result<Option<Project>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_project_by_id(&*conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_project(state: State<AppState>, project: Project) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    update_project(&*conn, &project).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_project(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_embeddings_for_project(&*conn, &id).map_err(|e| e.to_string())?;
    delete_links_for_project(&*conn, &id).map_err(|e| e.to_string())?;
    delete_project(&*conn, &id).map_err(|e| e.to_string())
}

// ============================================================================
// EBOOK EXPORT CONFIG COMMANDS (per-project; does NOT modify the project)
// ============================================================================

#[tauri::command]
fn export_config_get(state: State<AppState>, project_id: String) -> Result<Option<String>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    database::get_export_config(&*conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_config_set(
    state: State<AppState>,
    project_id: String,
    config: String,
) -> Result<(), String> {
    let now = now_ms();
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    database::set_export_config(&*conn, &project_id, &config, now).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_config_delete(state: State<AppState>, project_id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    database::delete_export_config(&*conn, &project_id).map_err(|e| e.to_string())
}

// ============================================================================
// USER STYLES COMMANDS
// ============================================================================

#[tauri::command]
fn db_list_user_styles(state: State<AppState>) -> Result<Vec<database::UserStyle>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    database::list_user_styles(&*conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_create_user_style(
    state: State<AppState>,
    style: database::UserStyle,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    database::create_user_style(&*conn, &style).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_user_style(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    database::delete_user_style(&*conn, &id).map_err(|e| e.to_string())
}

// ============================================================================
// SECTION COMMANDS
// ============================================================================

// ============================================================================
// TEMPLATE SYSTEM COMMANDS
// ============================================================================

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateDocumentSpec {
    pub title: String,
    pub body: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateSectionSpec {
    pub name: String,
    pub children: Vec<TemplateSectionSpec>,
    pub tutorial: Option<TemplateDocumentSpec>,
    pub documents: Vec<TemplateDocumentSpec>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateEntityTypeFieldSpec {
    pub name: String,
    #[serde(rename = "type")]
    pub field_type: String,
    pub required: Option<bool>,
    pub enum_values: Option<Vec<String>>,
    pub note: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateEntityTypeSpec {
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub fields: Vec<TemplateEntityTypeFieldSpec>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TemplateSpec {
    pub template_type: String,
    pub display_name: String,
    pub icon: Option<String>,
    pub description: Option<String>,
    pub sections: Vec<TemplateSectionSpec>,
    pub entity_types: Vec<TemplateEntityTypeSpec>,
    pub suggestions_prompt: Option<String>,
    pub chat_prompt: Option<String>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn generate_id(prefix: &str) -> String {
    format!("{}-{}", prefix, uuid_v4_like())
}

fn uuid_v4_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{:x}-{:x}", nanos, (nanos >> 16) as u64)
}

fn apply_template_section_recursive(
    conn: &Connection,
    project_id: &str,
    section_spec: &TemplateSectionSpec,
    parent_id: Option<&str>,
    now: i64,
) -> Result<String, String> {
    let section_id = generate_id("sec");
    let section = Section {
        id: section_id.clone(),
        project_id: project_id.to_string(),
        parent_id: parent_id.map(|s| s.to_string()),
        name: section_spec.name.clone(),
        order_index: 0,
        bg_color: None,
        text_color: None,
        section_type: Some("chapter".to_string()),
        selected_style: None,
        box_style: None,
        created_at: now,
        updated_at: now,
    };
    create_section(conn, &section).map_err(|e| format!("create_section: {}", e))?;

    if let Some(tut) = &section_spec.tutorial {
        let doc = Document {
            id: generate_id("doc"),
            section_id: section_id.clone(),
            title: tut.title.clone(),
            content_json: document_to_prosemirror_json(tut.body.as_deref().unwrap_or("")),
            status: Some("draft".to_string()),
            word_count: 0,
            tags: None,
            order_index: 0,
            bg_color: None,
            text_color: None,
            recipe_entity_id: None,
            selected_style: None,
            box_style: None,
            created_at: now,
            updated_at: now,
        };
        create_document(conn, &doc).map_err(|e| format!("create_document: {}", e))?;
    }
    for (i, d) in section_spec.documents.iter().enumerate() {
        let mut doc = Document {
            id: generate_id("doc"),
            section_id: section_id.clone(),
            title: d.title.clone(),
            content_json: document_to_prosemirror_json(d.body.as_deref().unwrap_or("")),
            status: Some("draft".to_string()),
            word_count: 0,
            tags: None,
            order_index: i as i32,
            bg_color: None,
            text_color: None,
            recipe_entity_id: None,
            selected_style: None,
            box_style: None,
            created_at: now,
            updated_at: now,
        };
        // empty body documents keep empty content_json
        if d.body.as_ref().map_or(true, String::is_empty) {
            doc.content_json = String::new();
        }
        create_document(conn, &doc).map_err(|e| format!("create_document: {}", e))?;
    }

    for child in &section_spec.children {
        apply_template_section_recursive(conn, project_id, child, Some(&section_id), now)?;
    }

    Ok(section_id)
}

fn document_to_prosemirror_json(text: &str) -> String {
    // Wrap plain text in a ProseMirror doc. Empty string = empty doc.
    // The "page" node was removed from the schema (see editor.ts syncDocumentPaginationState),
    // so blocks go directly under "doc". ProseMirror accepts block+ as doc content
    // (paragraph, heading, list, blockquote).
    if text.is_empty() {
        return String::new();
    }
    let paragraphs: Vec<String> = text
        .lines()
        .map(|line| {
            // Empty lines must produce an empty paragraph (no text node) —
            // ProseMirror throws "Empty text nodes are not allowed" otherwise.
            if line.is_empty() {
                return r#"{"type":"paragraph"}"#.to_string();
            }
            let escaped = line
                .replace("\\", "\\\\")
                .replace("\"", "\\\"");
            format!(r#"{{"type":"paragraph","content":[{{"type":"text","text":"{}"}}]}}"#, escaped)
        })
        .collect();
    let inner = paragraphs.join(",");
    format!(
        r#"{{"type":"doc","content":[{}]}}"#,
        inner
    )
}

#[tauri::command]
fn apply_template(
    state: State<AppState>,
    project_id: String,
    template: TemplateSpec,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    let now = now_ms();

    // Wrap everything in a transaction. Either the whole template applies or nothing.
    conn.execute_batch("BEGIN").map_err(|e| format!("begin: {}", e))?;

    let result: Result<(), String> = (|| {
        // 1) Create entity types
        for et in &template.entity_types {
            let fields_json = serde_json::to_string(
                &et.fields.iter().map(|f| {
                    serde_json::json!({
                        "name": f.name,
                        "type": f.field_type,
                        "required": f.required.unwrap_or(false),
                        "enum_values": f.enum_values,
                        "note": f.note,
                    })
                }).collect::<Vec<_>>()
            ).map_err(|e| format!("entity_type fields json: {}", e))?;
            let entity_type = database::EntityType {
                id: generate_id("et"),
                project_id: project_id.clone(),
                name: et.name.clone(),
                icon: et.icon.clone(),
                color: et.color.clone(),
                fields_json: Some(fields_json),
                created_at: now,
            };
            create_entity_type(&conn, &entity_type)
                .map_err(|e| format!("create_entity_type: {}", e))?;
        }

        // 2) Create sections (recursively)
        for (i, section_spec) in template.sections.iter().enumerate() {
            apply_template_section_recursive(
                &conn,
                &project_id,
                section_spec,
                None,
                now,
            )?;
            // order_index of roots tracked via parent order: we use index i.
            let _ = i;
        }

        // 3) Store prompts on the project by re-reading + updating
        let project = get_project_by_id(&conn, &project_id)
            .map_err(|e| format!("get_project: {}", e))?
            .ok_or_else(|| "Project not found".to_string())?;
        let updated = database::Project {
            template_type: template.template_type.clone(),
            suggestions_prompt_override: None,
            chat_prompt_override: None,
            selected_style: None,
            ..project
        };
        update_project(&conn, &updated).map_err(|e| format!("update_project: {}", e))?;

        Ok(())
    })();

    match result {
        Ok(()) => {
            conn.execute_batch("COMMIT").map_err(|e| format!("commit: {}", e))?;
            Ok(())
        }
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

#[tauri::command]
fn db_create_section(state: State<AppState>, section: Section) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_section(&*conn, &section).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_sections(state: State<AppState>, project_id: String) -> Result<Vec<Section>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_sections_by_project(&*conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_section(state: State<AppState>, section: Section) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    update_section(&*conn, &section).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_section(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    let docs = get_documents_by_section(&*conn, &id).map_err(|e| e.to_string())?;
    for doc in &docs {
        embeddings::delete_embeddings_for_entity(&*conn, "document", &doc.id).map_err(|e| e.to_string())?;
        delete_links_for_entity(&*conn, "document", &doc.id).map_err(|e| e.to_string())?;
    }
    delete_section(&*conn, &id).map_err(|e| e.to_string())
}

// ============================================================================
// DOCUMENT COMMANDS
// ============================================================================

#[tauri::command]
fn db_create_document(state: State<AppState>, document: Document) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_document(&*conn, &document).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_documents(state: State<AppState>, section_id: String) -> Result<Vec<Document>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_documents_by_section(&*conn, &section_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_all_documents_by_project(state: State<AppState>, project_id: String) -> Result<Vec<Document>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_all_documents_by_project(&*conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_document(state: State<AppState>, id: String) -> Result<Option<Document>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_document_by_id(&*conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_document(state: State<AppState>, document: Document) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    update_document(&*conn, &document).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_document(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_embeddings_for_entity(&*conn, "document", &id).map_err(|e| e.to_string())?;
    delete_links_for_entity(&*conn, "document", &id).map_err(|e| e.to_string())?;
    delete_document(&*conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_projects_order(state: State<AppState>, orders: Vec<(String, i32)>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    update_projects_order(&*conn, &orders).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_sections_order(state: State<AppState>, orders: Vec<(String, i32)>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    update_sections_order(&*conn, &orders, now).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_documents_order(state: State<AppState>, orders: Vec<(String, i32)>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    update_documents_order(&*conn, &orders, now).map_err(|e| e.to_string())
}

// ============================================================================
// ENTITY COMMANDS
// ============================================================================

#[tauri::command]
fn db_create_entity(state: State<AppState>, entity: Entity) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_entity(&*conn, &entity).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_entities(state: State<AppState>, project_id: String) -> Result<Vec<Entity>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_entities_by_project(&*conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_entity_by_id(state: State<AppState>, id: String) -> Result<Option<Entity>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_entity_by_id(&*conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_update_entity(state: State<AppState>, entity: Entity) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    update_entity(&*conn, &entity).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_entity(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_embeddings_for_entity(&*conn, "entity", &id).map_err(|e| e.to_string())?;
    delete_links_for_entity(&*conn, "entity", &id).map_err(|e| e.to_string())?;
    delete_entity(&*conn, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_cleanup_orphan_links(state: State<AppState>) -> Result<usize, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    cleanup_orphan_links(&*conn).map_err(|e| e.to_string())
}

// ============================================================================
// ENTITY TYPE COMMANDS
// ============================================================================

#[tauri::command]
fn db_create_entity_type(state: State<AppState>, entity_type: EntityType) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_entity_type(&*conn, &entity_type).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_entity_types(state: State<AppState>, project_id: String) -> Result<Vec<EntityType>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_entity_types_by_project(&*conn, &project_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_entity_type(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    delete_entity_type(&*conn, &id).map_err(|e| e.to_string())
}

// ============================================================================
// DOCUMENT VERSION COMMANDS
// ============================================================================

#[tauri::command]
fn db_create_document_version(state: State<AppState>, version: DocumentVersion) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_document_version(&*conn, &version).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_latest_version(state: State<AppState>, document_id: String) -> Result<Option<DocumentVersion>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_latest_version(&*conn, &document_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_versions(state: State<AppState>, document_id: String) -> Result<Vec<DocumentVersion>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_versions_by_document(&*conn, &document_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_cleanup_old_versions(state: State<AppState>, document_id: String, keep_count: i32) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    cleanup_old_versions(&*conn, &document_id, keep_count).map_err(|e| e.to_string())
}

// ============================================================================
// LINK COMMANDS
// ============================================================================

#[tauri::command]
fn db_create_link(state: State<AppState>, link: Link) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    create_link(&*conn, &link).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_links_by_source(state: State<AppState>, source_type: String, source_id: String) -> Result<Vec<Link>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_links_by_source(&*conn, &source_type, &source_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_links_by_target(state: State<AppState>, target_type: String, target_id: String) -> Result<Vec<Link>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_links_by_target(&*conn, &target_type, &target_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_delete_links_by_source(state: State<AppState>, source_type: String, source_id: String) -> Result<usize, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    delete_links_by_source(&*conn, &source_type, &source_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn db_get_entity_index_status(state: State<AppState>, target_type: String, target_id: String) -> Result<IndexStatus, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    match target_type.as_str() {
        "document" => get_entity_index_status_for_document(&*conn, &target_id).map_err(|e| e.to_string()),
        "section" => get_entity_index_status_for_section(&*conn, &target_id).map_err(|e| e.to_string()),
        "project" => get_entity_index_status_for_project(&*conn, &target_id).map_err(|e| e.to_string()),
        _ => Err("Invalid target_type. Use 'document', 'section', or 'project'.".to_string()),
    }
}

// ============================================================================
// FILE COMMANDS (existing)
// ============================================================================

#[tauri::command]
fn save_document(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_document(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_binary_file(path: String) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(base64_encode(&bytes))
}

#[tauri::command]
fn save_binary_file(path: String, base64_content: String) -> Result<(), String> {
    let bytes = base64_decode(&base64_content).map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_image_to_assets(
    app: tauri::AppHandle,
    filename: String,
    base64_content: String,
) -> Result<String, String> {
    let bytes = base64_decode(&base64_content).map_err(|e| e.to_string())?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let images_dir = app_data.join("images");
    std::fs::create_dir_all(&images_dir).map_err(|e| e.to_string())?;
    let safe_name = filename
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect::<String>();
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let final_name = format!("{}-{}", unique, safe_name);
    let dest = images_dir.join(&final_name);
    std::fs::write(&dest, bytes).map_err(|e| e.to_string())?;
    Ok(format!("images/{}", final_name))
}

#[tauri::command]
fn read_image_asset(
    app: tauri::AppHandle,
    relative_path: String,
) -> Result<Vec<u8>, String> {
    if relative_path.contains("..") {
        return Err("Invalid path".into());
    }
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let full = app_data.join(&relative_path);
    std::fs::read(&full).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_image_asset_base64(
    app: tauri::AppHandle,
    relative_path: String,
) -> Result<String, String> {
    if relative_path.contains("..") {
        return Err("Invalid path".into());
    }
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let full = app_data.join(&relative_path);
    let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
    Ok(base64_encode(&bytes))
}

#[tauri::command]
fn read_image_asset_path(
    app: tauri::AppHandle,
    relative_path: String,
) -> Result<String, String> {
    if relative_path.contains("..") {
        return Err("Invalid path".into());
    }
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let full = app_data.join(&relative_path);
    Ok(full.to_string_lossy().to_string())
}

#[tauri::command]
fn copy_image_to_assets(app: tauri::AppHandle, path: String) -> Result<String, String> {
    // Copies a user-picked image file into the app's images directory and
    // returns the relative asset path ("images/<name>"), same convention as
    // save_image_to_assets. Used by the Customize window background image.
    let source = std::path::Path::new(&path);
    if !source.is_file() {
        return Err(format!("Not a file: {}", path));
    }
    let filename = source
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "image".to_string());
    let bytes = std::fs::read(source).map_err(|e| e.to_string())?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let images_dir = app_data.join("images");
    std::fs::create_dir_all(&images_dir).map_err(|e| e.to_string())?;
    let safe_name = filename
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect::<String>();
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let final_name = format!("{}-{}", unique, safe_name);
    let dest = images_dir.join(&final_name);
    std::fs::write(&dest, bytes).map_err(|e| e.to_string())?;
    Ok(format!("images/{}", final_name))
}

#[tauri::command]
fn get_image_asset_url(
    app: tauri::AppHandle,
    relative_path: String,
) -> Result<String, String> {
    if relative_path.contains("..") {
        return Err("Invalid path".into());
    }
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let full = app_data.join(&relative_path);
    let path_str = full.to_string_lossy().to_string();
    Ok(path_str)
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// E5: the name the `name` field shows.
///
/// Word's AUTHOR field answers with the program's user name; AuraWrite has no
/// document properties yet (the headers chapter will add them), so the field
/// asks the operating system for the account it is running as. Cross-platform
/// on purpose: USERNAME on Windows, USER (then LOGNAME) on macOS and Linux.
/// An empty answer is a legitimate answer - the field then shows nothing, and
/// the writer types the name by hand.
#[tauri::command]
fn system_user_name() -> String {
    for key in ["USERNAME", "USER", "LOGNAME"] {
        if let Ok(value) = std::env::var(key) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    String::new()
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    const CHARSET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = Vec::new();
    let mut buffer: u32 = 0;
    let mut bits_collected = 0;

    for c in input.chars() {
        if c == '=' || c.is_ascii_whitespace() {
            continue;
        }
        let val = CHARSET
            .iter()
            .position(|&x| x as char == c)
            .ok_or_else(|| format!("Invalid base64 character: {}", c))? as u32;
        buffer = (buffer << 6) | val;
        bits_collected += 6;
        if bits_collected >= 8 {
            bits_collected -= 8;
            result.push((buffer >> bits_collected) as u8);
            buffer &= (1 << bits_collected) - 1;
        }
    }
    Ok(result)
}

fn base64_encode(data: &[u8]) -> String {
    const CHARSET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::new();
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = chunk.get(1).copied().unwrap_or(0) as usize;
        let b2 = chunk.get(2).copied().unwrap_or(0) as usize;
        result.push(CHARSET[b0 >> 2] as char);
        result.push(CHARSET[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        if chunk.len() > 1 {
            result.push(CHARSET[((b1 & 0x0f) << 2) | (b2 >> 6)] as char);
        } else {
            result.push('=');
        }
        if chunk.len() > 2 {
            result.push(CHARSET[b2 & 0x3f] as char);
        } else {
            result.push('=');
        }
    }
    result
}

// ============================================================================
// EMBEDDING COMMANDS
// ============================================================================

#[tauri::command]
async fn embedding_check_service(base_url: Option<String>) -> Result<bool, String> {
    embeddings::check_embeddings_available(base_url.as_deref()).await.map_err(|e| e.to_string())
}

/// Make sure the built-in local embeddings service is reachable. No-op when
/// the caller manages its own service via a custom base_url. Returns
/// Err("service_unavailable") if it could not be brought up.
pub(crate) async fn ensure_local_embeddings_service(
    app: tauri::AppHandle,
    base_url: Option<&str>,
) -> Result<(), String> {
    if base_url.is_some() {
        return Ok(());
    }
    let mut ready = embeddings::check_embeddings_available(None).await.unwrap_or(false);
    if !ready {
        println!(
            "[Embeddings] service not running — starting built-in llama.cpp server on port {}...",
            resources::EMBEDDINGS_PORT_DEFAULT
        );
        match resources::llamacpp_spawn_embeddings_server(app, None, None, None).await {
            Ok(status) if status.running => {
                for _ in 0..60 {
                    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                    if embeddings::check_embeddings_available(None).await.unwrap_or(false) {
                        ready = true;
                        break;
                    }
                }
            }
            Ok(_) => {}
            Err(e) => eprintln!("[Embeddings] auto-start failed: {}", e),
        }
        println!(
            "[Embeddings] auto-start {}",
            if ready { "ready" } else { "failed (service still down)" }
        );
    }
    if ready {
        Ok(())
    } else {
        Err("service_unavailable".to_string())
    }
}

#[tauri::command]
async fn embedding_generate(app: tauri::AppHandle, text: String, is_query: Option<bool>, base_url: Option<String>) -> Result<Vec<f32>, String> {
    // Queries must never silently fail because the service is down: bring
    // the built-in server up on demand, exactly like the save path does.
    ensure_local_embeddings_service(app, base_url.as_deref()).await?;
    embeddings::generate_embedding(&text, is_query.unwrap_or(false), base_url.as_deref()).await.map_err(|e| e.to_string())
}
/// Outcome of indexing one document for semantic search. `skipped_reason`
/// is set when real vectors could not be produced (e.g. local embedding
/// service not running); placeholders remain and the next successful save
/// replaces them.
#[derive(Debug, Serialize, Clone)]
pub struct IndexDocumentResult {
    pub chunks_total: usize,
    pub chunks_indexed: usize,
    pub skipped_reason: Option<String>,
}

#[tauri::command]
async fn embedding_save_document(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_id: String,
    document_id: String,
    content_text: String,
    chunk_size: i32,
    chunk_overlap: i32,
    base_url: Option<String>,
) -> Result<IndexDocumentResult, String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;

    // Phase 1 — under lock: drop previous embeddings, insert placeholders,
    // collect the chunk texts (the lock is released before any await).
    let chunks_meta: Vec<(String, i32, String)> = {
        let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;

        if let Err(e) = embeddings::delete_embeddings_for_entity(&*conn, "document", &document_id) {
            eprintln!("[Embeddings] delete_embeddings_for_entity failed: {}", e);
            return Err(e.to_string());
        }

        let chunks = embeddings::chunk_text(&content_text, chunk_size as usize, chunk_overlap as usize);
        println!("[Embeddings] Saving {} chunks for document {}", chunks.len(), document_id);

        let mut metas = Vec::with_capacity(chunks.len());
        for (i, chunk) in chunks.iter().enumerate() {
            let embedding_id = embeddings::generate_embedding_id("document", &document_id, Some(i as i32));
            let embedding = embeddings::Embedding {
                id: embedding_id.clone(),
                project_id: project_id.clone(),
                entity_type: "document".to_string(),
                entity_id: document_id.clone(),
                chunk_index: Some(i as i32),
                content_text: chunk.clone(),
                created_at: now,
            };

            // Placeholder row; replaced below once the real vector exists.
            let zero_vector = vec![0.0f32; 768];
            if let Err(e) = embeddings::save_embedding(&*conn, &embedding, &zero_vector) {
                eprintln!("[Embeddings] save_embedding failed for chunk {}: {}", i, e);
                return Err(e.to_string());
            }
            metas.push((embedding_id, i as i32, chunk.clone()));
        }
        metas
    };

    let mut result = IndexDocumentResult {
        chunks_total: chunks_meta.len(),
        chunks_indexed: 0,
        skipped_reason: None,
    };

    // Auto-start the built-in service when it is down (see helper above).
    if let Err(reason) = ensure_local_embeddings_service(app, base_url.as_deref()).await {
        result.skipped_reason = Some(reason);
        println!(
            "[Embeddings] document {}: 0/{} chunks embedded (service_unavailable)",
            document_id, result.chunks_total
        );
        return Ok(result);
    }

    // Phase 2 — no lock held: call the local embedding service per chunk.
    // First failure aborts generation; placeholders stay in place.
    let mut vectors: Vec<(String, i32, String, Vec<f32>)> = Vec::new();
    for (id, idx, text) in &chunks_meta {
        match embeddings::generate_embedding(text, false, base_url.as_deref()).await {
            Ok(v) => vectors.push((id.clone(), *idx, text.clone(), v)),
            Err(e) => {
                let unavailable = e.contains("Failed to connect");
                result.skipped_reason = Some(if unavailable {
                    "service_unavailable".to_string()
                } else {
                    format!("error: {}", e)
                });
                eprintln!(
                    "[Embeddings] generation failed for document {} chunk {}: {}",
                    document_id, idx, e
                );
                break;
            }
        }
    }

    // Phase 3 — under lock again: replace placeholders with real vectors.
    if !vectors.is_empty() {
        let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
        for (id, idx, text, vector) in &vectors {
            let embedding = embeddings::Embedding {
                id: id.clone(),
                project_id: project_id.clone(),
                entity_type: "document".to_string(),
                entity_id: document_id.clone(),
                chunk_index: Some(*idx),
                content_text: text.clone(),
                created_at: now,
            };
            match embeddings::save_embedding(&*conn, &embedding, vector) {
                Ok(()) => result.chunks_indexed += 1,
                Err(e) => eprintln!(
                    "[Embeddings] failed to persist vector for chunk {}: {}",
                    idx, e
                ),
            }
        }
    }

    println!(
        "[Embeddings] document {}: {}/{} chunks embedded{}",
        document_id,
        result.chunks_indexed,
        result.chunks_total,
        result.skipped_reason.as_deref().map(|r| format!(" ({})", r)).unwrap_or_default()
    );

    Ok(result)
}

#[tauri::command]
fn embedding_save_chunk(
    state: State<AppState>,
    project_id: String,
    entity_type: String,
    entity_id: String,
    chunk_index: Option<i32>,
    content_text: String,
    embedding_vector: Vec<f32>,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;

    let embedding_id = embeddings::generate_embedding_id(&entity_type, &entity_id, chunk_index);
    let embedding = embeddings::Embedding {
        id: embedding_id,
        project_id,
        entity_type,
        entity_id,
        chunk_index,
        content_text,
        created_at: now,
    };

    embeddings::save_embedding(&*conn, &embedding, &embedding_vector)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_search(
    state: State<AppState>,
    project_id: String,
    query_vector: Vec<f32>,
    limit: i32,
) -> Result<Vec<embeddings::SearchResult>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::search_similar(&*conn, &project_id, &query_vector, limit)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_search_documents(
    state: State<AppState>,
    project_id: String,
    query_vector: Vec<f32>,
    limit: i32,
) -> Result<Vec<embeddings::SearchResult>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::search_similar_documents(&*conn, &project_id, &query_vector, limit)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_search_entities(
    state: State<AppState>,
    project_id: String,
    query_vector: Vec<f32>,
    limit: i32,
) -> Result<Vec<embeddings::SearchResult>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::search_similar_entities(&*conn, &project_id, &query_vector, limit)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_get_for_entity(
    state: State<AppState>,
    entity_type: String,
    entity_id: String,
) -> Result<Vec<embeddings::Embedding>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::get_embeddings_for_entity(&*conn, &entity_type, &entity_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_delete_for_entity(
    state: State<AppState>,
    entity_type: String,
    entity_id: String,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_embeddings_for_entity(&*conn, &entity_type, &entity_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_delete_for_project(
    state: State<AppState>,
    project_id: String,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_embeddings_for_project(&*conn, &project_id)
        .map_err(|e| e.to_string())
}

// ============================================================================
// CHAT PERSISTENCE COMMANDS (Phase 1 of chat compaction)
// ============================================================================

#[tauri::command]
fn chat_save_message(
    state: State<AppState>,
    message: ChatMessage,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    save_chat_message(&*conn, &message).map_err(|e| e.to_string())
}

#[tauri::command]
fn chat_get_messages_by_session(
    state: State<AppState>,
    session_id: String,
) -> Result<Vec<ChatMessage>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    get_chat_messages_by_session(&*conn, &session_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn chat_list_recent_sessions(
    state: State<AppState>,
    limit: Option<i32>,
) -> Result<Vec<ChatSessionSummary>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    list_recent_sessions(&*conn, limit.unwrap_or(20)).map_err(|e| e.to_string())
}

#[tauri::command]
fn chat_count_messages(state: State<AppState>) -> Result<i64, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    count_chat_messages(&*conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn chat_delete_session(
    state: State<AppState>,
    session_id: String,
) -> Result<usize, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    // Cascade-clean the embeddings for this session so the vec0 table
    // doesn't keep orphan vectors around.
    let _ = embeddings::delete_chat_embeddings_for_session(&*conn, &session_id);
    delete_chat_session(&*conn, &session_id).map_err(|e| e.to_string())
}

// ============================================================================
// CHAT MESSAGE EMBEDDING COMMANDS (Phase 2 of chat compaction)
// ============================================================================

#[tauri::command]
fn embedding_save_chat_message(
    state: State<AppState>,
    message_id: String,
    session_id: String,
    role: String,
    message_timestamp: i64,
    content_text: String,
    project_id: Option<String>,
    embedding_vector: Vec<f32>,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;

    let embedding = embeddings::ChatMessageEmbedding {
        message_id,
        session_id,
        role,
        message_timestamp,
        content_text,
        project_id,
        created_at: now,
    };

    embeddings::save_chat_message_embedding(&*conn, &embedding, &embedding_vector)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_search_chat_messages(
    state: State<AppState>,
    session_id: String,
    project_id: Option<String>,
    query_vector: Vec<f32>,
    limit: i32,
) -> Result<Vec<embeddings::ChatSearchResult>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::search_similar_chat_messages(
        &*conn,
        &session_id,
        project_id.as_deref(),
        &query_vector,
        limit,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_search_chat_messages_cross_session(
    state: State<AppState>,
    project_id: Option<String>,
    query_vector: Vec<f32>,
    limit: i32,
) -> Result<Vec<embeddings::ChatSearchResult>, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::search_similar_chat_messages_cross_session(
        &*conn,
        project_id.as_deref(),
        &query_vector,
        limit,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_delete_chat_message(
    state: State<AppState>,
    message_id: String,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_chat_message_embedding(&*conn, &message_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_delete_chat_for_session(
    state: State<AppState>,
    session_id: String,
) -> Result<usize, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::delete_chat_embeddings_for_session(&*conn, &session_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn embedding_count_chat_messages(state: State<AppState>) -> Result<i64, String> {
    let conn = state.db.lock().map_err(|_| "Database lock failed".to_string())?;
    embeddings::count_chat_message_embeddings(&*conn).map_err(|e| e.to_string())
}

// ============================================================================
// APP SETUP
// ============================================================================

fn init_logging() {
    let log_dir = dirs::data_dir()
        .map(|d| d.join("aurawrite").join("logs"))
        .unwrap_or_else(|| std::path::PathBuf::from("."));

    // Create log directory if it doesn't exist
    if let Err(e) = std::fs::create_dir_all(&log_dir) {
        eprintln!("[WARN] Could not create log directory {:?}: {}", log_dir, e);
    }

    let file_appender = tracing_appender::rolling::daily(log_dir, "aurawrite.log");
    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("warn"));

    let subscriber = tracing_subscriber::fmt()
        .with_env_filter(env_filter)
        .with_writer(file_appender)
        .with_ansi(false)
        .finish();

    if let Err(e) = tracing::subscriber::set_global_default(subscriber) {
        eprintln!("[WARN] Could not set tracing subscriber: {}", e);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Initialize file logging: logs are written to <data_dir>/aurawrite/logs/
    // On Windows: %APPDATA%/aurawrite/logs/
    // On Linux: ~/.local/share/aurawrite/logs/
    // On macOS: ~/Library/Application Support/aurawrite/logs/
    init_logging();

    // Register sqlite-vec extension BEFORE opening any database connection
    embeddings::register_vec_extension();

    // Initialize database connection — use eprintln + std::process::exit instead of
    // .expect() so the user gets a clear error message instead of a silent crash.
    let conn = match init_database() {
        Ok(c) => c,
        Err(e) => {
            tracing::error!("Failed to initialize database: {}", e);
            eprintln!("[FATAL] Failed to initialize database: {}", e);
            std::process::exit(1);
        }
    };

    // Initialize embeddings table (vec0 virtual table + metadata)
    if let Err(e) = embeddings::init_embeddings_table(&conn) {
        tracing::error!("Failed to initialize embeddings table: {}", e);
        eprintln!("[FATAL] Failed to initialize embeddings table: {}", e);
        std::process::exit(1);
    }

    // Initialize chat_embeddings table (Phase 2 of chat compaction)
    if let Err(e) = embeddings::init_chat_embeddings_table(&conn) {
        tracing::error!("Failed to initialize chat embeddings table: {}", e);
        eprintln!("[FATAL] Failed to initialize chat embeddings table: {}", e);
        std::process::exit(1);
    }

    // Initialize chat_messages table (Phase 1 of chat compaction)
    if let Err(e) = chat_db::init_chat_table(&conn) {
        tracing::error!("Failed to initialize chat table: {}", e);
        eprintln!("[FATAL] Failed to initialize chat table: {}", e);
        std::process::exit(1);
    }

    // One-shot cleanup: remove orphan links left over from older versions
    // where deleting a document/section/project/entity did not cascade to the
    // `links` table. Idempotent and safe to run on every startup.
    match cleanup_orphan_links(&conn) {
        Ok(n) if n > 0 => println!("[Maintenance] Removed {} orphan link(s) from previous runs.", n),
        Ok(_) => {}
        Err(e) => eprintln!("[Maintenance] Orphan link cleanup failed: {}", e),
    }

    let app_state = AppState {
        db: Mutex::new(conn),
    };

    let permission_state = PermissionState {
        store: Mutex::new(PermissionsStore::empty()),
    };

    let secrets_state = SecretsState {
        store: Mutex::new(secrets::load_secrets()),
    };

    // A session file left by a previous run names a token nobody honours: the
    // channel is opened by the person, and this one is not open.
    let channel_state = ChannelState::new();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .manage(app_state)
        .manage(permission_state)
        .manage(secrets_state)
        .manage(channel_state)
        .setup(|app| {
            channel::forget_stale_file(app.handle());
            if let Err(e) = wiki::ensure_memory_files(app.handle()) {
                eprintln!("[Wiki] cannot prepare memory files: {}", e);
            }
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                wiki::backfill_missing_vectors(handle).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // File commands
            save_document,
            load_document,
            load_binary_file,
            save_binary_file,
            save_image_to_assets,
            copy_image_to_assets,
            read_image_asset,
            read_image_asset_base64,
            read_image_asset_path,
            get_image_asset_url,
            get_app_version,
            system_user_name,
            // Project commands
            db_create_project,
            db_get_projects,
            db_get_project,
            db_update_project,
            db_delete_project,
            // Ebook export config commands
            export_config_get,
            export_config_set,
            export_config_delete,
            // User styles commands
            db_list_user_styles,
            db_create_user_style,
            db_delete_user_style,
            // Template commands
            apply_template,
            // Section commands
            db_create_section,
            db_get_sections,
            db_update_section,
            db_delete_section,
            // Document commands
            db_create_document,
            db_get_documents,
            db_get_all_documents_by_project,
            db_get_document,
            db_update_document,
            db_delete_document,
            db_update_projects_order,
            db_update_sections_order,
            db_update_documents_order,
            // Document version commands
            db_create_document_version,
            db_get_latest_version,
            db_get_versions,
            db_cleanup_old_versions,
            // Entity commands
            db_create_entity,
            db_get_entities,
            db_get_entity_by_id,
            db_update_entity,
            db_delete_entity,
            // Entity type commands
            db_create_entity_type,
            db_get_entity_types,
            db_delete_entity_type,
            // Link commands
            db_create_link,
            db_get_links_by_source,
            db_get_links_by_target,
            db_delete_links_by_source,
            db_get_entity_index_status,
            // Maintenance (v0.4.2+)
            db_cleanup_orphan_links,
            // Embedding commands
            embedding_check_service,
            embedding_generate,
            embedding_save_document,
            embedding_save_chunk,
            embedding_search,
            embedding_search_documents,
            embedding_search_entities,
            embedding_get_for_entity,
            embedding_delete_for_entity,
            embedding_delete_for_project,
            // Update notification (v0.4.0+)
            check_for_updates,
            check_llamacpp_update,
            // Fonts (v0.4.0+)
            get_user_fonts_dir,
            list_user_font_files,
            list_user_fonts,
            // Resources (v0.7.0+ — local embeddings: llama.cpp + nomic GGUF)
            resources_get_status,
            resources_verify_nomic,
            resources_nomic_sha256,
            download_cancel,
            resources_download_llamacpp,
            resources_download_llamacpp_variant,
            resources_llamacpp_variant,
            resources_llamacpp_embeddings_variant,
            resources_download_llamacpp_ocr_variant,
            resources_ocr_llamacpp_variant,
            resources_download_nomic,
            resources_remove_all,
            resources_clear_all_user_data,
            resources_remove_llamacpp_ai,
            resources_remove_llamacpp_embeddings,
            resources_remove_nomic,
            ollama_check,
            ollama_pull_model,
            ollama_pull_nomic,
            embeddings_check_provider,
            // Hardware detection (M8.1)
            resources_detect_hardware,
            // Chat model management (M8.3)
            resources_download_chat_model,
            resources_list_chat_models,
            resources_remove_chat_model,
            resources_register_local_model,
            resources_verify_model,
            resources_detect_mmproj,
            resources_get_models_dir,
            resources_set_models_dir,
            resources_reset_models_dir,
            // Llama server lifecycle (M8.6)
            llamacpp_spawn_server,
            llamacpp_stop_server,
            llamacpp_server_status,
            // Llama embeddings server lifecycle
            llamacpp_spawn_embeddings_server,
            llamacpp_stop_embeddings_server,
            llamacpp_embeddings_server_status,
            // Vault export (D1 — Obsidian export)
            vault_create_dir,
            vault_check_path,
            vault_write_file,
            vault_write_file_bytes,
            vault_copy_file,
            // Ebooks (F2 — working folders)
            ebook_work_dir,
            ebook_work_list,
            ebook_work_delete,
            ebook_list_all,
            // Ebooks Reader — books list + on-the-fly reading folders
            ebook_reader_dir,
            ebook_reader_delete,
            reader_books_load,
            reader_books_save,
            // Ebooks Reader — reading state (position + bookmarks)
            reader_state_load,
            reader_state_save,
            // Audiobook Generator integration (R2)
            audiobook_generator_status,
            audiobook_generator_set_path,
            audiobook_generator_export,
            // Secrets (keychain)
            secrets_set,
            secrets_get,
            secrets_delete,
            // Workspace sandbox
            workspace_get_path,
            workspace_init,
            workspace_info,
            workspace_open,
            workspace_reset,
            // Permissions
            permissions_check,
            permissions_grant,
            permissions_revoke,
            permissions_list,
            permissions_clear_session,
            // Planner
            plan_create,
            plan_read,
            plan_list,
            plan_update,
            plan_delete,
            plan_next,
            plan_status,
            // Chat persistence (Phase 1 of chat compaction)
            chat_save_message,
            chat_get_messages_by_session,
            chat_list_recent_sessions,
            chat_count_messages,
            chat_delete_session,
            // Chat message embeddings (Phase 2 of chat compaction)
            embedding_save_chat_message,
            embedding_search_chat_messages,
            embedding_search_chat_messages_cross_session,
            embedding_delete_chat_message,
            embedding_delete_chat_for_session,
            embedding_count_chat_messages,
            // Compaction summary files (Phase 3 of chat compaction)
            compaction_save_summary,
            compaction_read_latest_summary,
            compaction_list_summaries,
            compaction_delete_summary,
            // Web tools (native MCP)
            web_search,
            web_fetch,
            web_search_images,
            // Local AI servers: the request carries no browser origin
            ai_http_request,
            ai_http_cancel,
            // Wiki tools (native MCP)
            wiki_search,
            wiki_read,
            wiki_write,
            wiki_list,
            wiki_ingest,
            wiki_pages,
            wiki_delete,
            wiki_semantic_search,
            // File system tools (native MCP)
            file_read,
            file_write,
            file_list,
            file_edit,
            // Shell exec tools (native MCP)
            exec,
            exec_poll,
            exec_kill,
            exec_list,
            exec_clean,
            // OCR language management
            ocr_list_languages,
            ocr_is_installed,
            ocr_download_language,
            ocr_remove_language,
            ocr_prepare_model,
            ocr_get_tessdata_dir,
            ocr_save_bundled_medium,
            // OCR AI (LightOnOCR)
            ocr_ai_list_models,
            ocr_ai_download_model,
            ocr_ai_remove_model,
            ocr_ai_check_vram,
            ocr_ai_spawn_server,
            ocr_ai_stop_server,
            ocr_ai_server_status,
            ocr_ai_read_log,
            ocr_ai_download_resources,
            ocr_ai_remove_resources,
            // The channel for an agent outside the app
            channel_start,
            channel_stop,
            channel_status,
            channel_reply,
            // Data & Privacy
            data_stats,
            chat_stats,
            rag_stats,
            wiki_stats,
            plan_stats,
            memory_stats,
            chat_reset_all,
            rag_reset_all,
            rag_reset_project,
            wiki_reset_all,
            plan_reset_all,
            data_reset_all,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                // Only the main window closing means the app is going away: the
                // print-preview sibling window is closed while AuraWrite stays
                // open, and it must not stop the local AI runtimes.
                if window.label() == "main" {
                    kill_llamacpp_processes();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
