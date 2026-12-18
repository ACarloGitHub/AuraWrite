// data_privacy.rs - Data & Privacy commands for AuraWrite AI agent
//
// Provides visibility and control over AI-stored data:
// - Count items (chat sessions, RAG entities, wiki pages, plans)
// - Delete by category or all at once
// - Single entity RAG deletion (tool for AI)
//
// These commands power the Data & Privacy section in the MCP panel
// and the Agent tab in Preferences.

use std::fs;
use tauri::AppHandle;
use serde::Serialize;
use rusqlite;
use crate::AppState;
use crate::embeddings;
use crate::workspace::workspace_path;

fn collect_rowids(conn: &rusqlite::Connection, sql: &str, params: &[&dyn rusqlite::types::ToSql]) -> Result<Vec<i64>, String> {
    let mut stmt = conn.prepare(sql).map_err(|e| format!("Prepare failed: {}", e))?;
    let rows = stmt.query_map(params, |row| row.get(0)).map_err(|e| format!("Query failed: {}", e))?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

fn collect_rowids_owned(conn: &rusqlite::Connection, sql: &str) -> Result<Vec<i64>, String> {
    let mut stmt = conn.prepare(sql).map_err(|e| format!("Prepare failed: {}", e))?;
    let rows = stmt.query_map([], |row| row.get(0)).map_err(|e| format!("Query failed: {}", e))?;
    Ok(rows.filter_map(|r| r.ok()).collect())
}

// ============================================================================
// Stats structs
// ============================================================================

#[derive(Debug, Serialize)]
pub struct DataStats {
    pub chat_sessions: usize,
    pub chat_messages: usize,
    pub rag_entities: usize,
    pub rag_chunks: usize,
    pub wiki_pages: usize,
    pub plans: usize,
}

#[derive(Debug, Serialize)]
pub struct ChatStats {
    pub total_sessions: usize,
    pub total_messages: usize,
}

#[derive(Debug, Serialize)]
pub struct RagStats {
    pub total_entities: usize,
    pub total_chunks: usize,
}

#[derive(Debug, Serialize)]
pub struct MemoryStats {
    pub doc_documents: usize,
    pub doc_chunks: usize,
    pub wiki_sources: usize,
    pub wiki_chunks: usize,
    pub wiki_pages: usize,
    pub wiki_pages_project: usize,
    pub wiki_pages_chat: usize,
    pub wiki_pages_user: usize,
    pub wiki_pages_general: usize,
    pub chat_sessions: usize,
    pub chat_messages: usize,
    pub chat_vectors: usize,
    pub plans: usize,
    pub last_updated: i64,
}

// ============================================================================
// Stats commands
// ============================================================================

#[tauri::command]
pub fn data_stats(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<DataStats, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let chat_messages: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);

    let chat_sessions: usize = conn
        .query_row("SELECT COUNT(DISTINCT session_id) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);

    let rag_entities: usize = conn
        .query_row("SELECT COUNT(DISTINCT entity_type || '_' || entity_id) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);

    let rag_chunks: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);

    drop(conn);

    let ws = workspace_path(&app)?;
    let plans_dir = ws.join("plans");
    let (wp, wc, wu, wg) = crate::wiki::page_scope_counts(&app).unwrap_or((0, 0, 0, 0));
    let wiki_pages = wp + wc + wu + wg;

    let plans = if plans_dir.exists() {
        fs::read_dir(&plans_dir)
            .map(|rd| rd.filter_map(|e| e.ok()).filter(|e| e.path().extension().map_or(false, |ext| ext == "md")).count())
            .unwrap_or(0)
    } else {
        0
    };

    Ok(DataStats {
        chat_sessions,
        chat_messages,
        rag_entities,
        rag_chunks,
        wiki_pages,
        plans,
    })
}

#[tauri::command]
pub fn chat_stats(state: tauri::State<'_, AppState>) -> Result<ChatStats, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let total_messages: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);

    let total_sessions: usize = conn
        .query_row("SELECT COUNT(DISTINCT session_id) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);

    Ok(ChatStats {
        total_sessions,
        total_messages,
    })
}

#[tauri::command]
pub fn rag_stats(state: tauri::State<'_, AppState>) -> Result<RagStats, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let total_entities: usize = conn
        .query_row("SELECT COUNT(DISTINCT entity_type || '_' || entity_id) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);

    let total_chunks: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);

    Ok(RagStats {
        total_entities,
        total_chunks,
    })
}

#[tauri::command]
pub fn wiki_stats(app: AppHandle) -> Result<usize, String> {
    let (wp, wc, wu, wg) = crate::wiki::page_scope_counts(&app)?;
    Ok(wp + wc + wu + wg)
}

#[tauri::command]
pub fn memory_stats(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<MemoryStats, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let doc_chunks: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata WHERE entity_type = 'document'", [], |row| row.get(0))
        .unwrap_or(0);
    let doc_documents: usize = conn
        .query_row("SELECT COUNT(DISTINCT entity_id) FROM embedding_metadata WHERE entity_type = 'document'", [], |row| row.get(0))
        .unwrap_or(0);
    let wiki_chunks: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata WHERE entity_type = 'wiki'", [], |row| row.get(0))
        .unwrap_or(0);
    let wiki_sources: usize = conn
        .query_row("SELECT COUNT(DISTINCT entity_id) FROM embedding_metadata WHERE entity_type = 'wiki'", [], |row| row.get(0))
        .unwrap_or(0);
    let chat_vectors: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_message_metadata", [], |row| row.get(0))
        .unwrap_or(0);
    let chat_messages: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);
    let chat_sessions: usize = conn
        .query_row("SELECT COUNT(DISTINCT session_id) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);
    let last_updated: i64 = conn
        .query_row("SELECT COALESCE(MAX(created_at), 0) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);

    drop(conn);

    let (wp, wc, wu, wg) = crate::wiki::page_scope_counts(&app).unwrap_or((0, 0, 0, 0));
    let plans_dir = workspace_path(&app)?.join("plans");
    let plans = if plans_dir.exists() {
        fs::read_dir(&plans_dir)
            .map(|rd| rd.filter_map(|e| e.ok()).filter(|e| e.path().extension().map_or(false, |ext| ext == "md")).count())
            .unwrap_or(0)
    } else {
        0
    };

    Ok(MemoryStats {
        doc_documents,
        doc_chunks,
        wiki_sources,
        wiki_chunks,
        wiki_pages: wp + wc + wu + wg,
        wiki_pages_project: wp,
        wiki_pages_chat: wc,
        wiki_pages_user: wu,
        wiki_pages_general: wg,
        chat_sessions,
        chat_messages,
        chat_vectors,
        plans,
        last_updated,
    })
}

#[tauri::command]
pub fn plan_stats(app: AppHandle) -> Result<usize, String> {
    let ws = workspace_path(&app)?;
    let plans_dir = ws.join("plans");
    if !plans_dir.exists() {
        return Ok(0);
    }
    fs::read_dir(&plans_dir)
        .map(|rd| rd.filter_map(|e| e.ok()).filter(|e| e.path().extension().map_or(false, |ext| ext == "md")).count())
        .map_err(|e| format!("Failed to read plans dir: {}", e))
}

// ============================================================================
// Reset commands (delete all)
// ============================================================================

#[tauri::command]
pub fn chat_reset_all(state: tauri::State<'_, AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let msg_count: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);

    conn.execute("DELETE FROM chat_messages", [])
        .map_err(|e| format!("Failed to delete chat messages: {}", e))?;
    let vector_count = embeddings::delete_all_chat_embeddings(&conn)
        .map_err(|e| format!("Failed to delete chat vectors: {}", e))?;

    Ok(format!("Deleted {} chat messages and {} chat vectors.", msg_count, vector_count))
}

#[tauri::command]
pub fn rag_reset_all(state: tauri::State<'_, AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let chunk_count: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);

    // Get all rowids from metadata table first (needed for vec0 deletion)
    let rowids = collect_rowids_owned(&conn, "SELECT rowid FROM embedding_metadata")?;

    // Delete from vec_embeddings by rowid
    for rowid in &rowids {
        let _ = conn.execute("DELETE FROM vec_embeddings WHERE rowid = ?", [rowid]);
    }

    conn.execute("DELETE FROM embedding_metadata", [])
        .map_err(|e| format!("Failed to delete embedding metadata: {}", e))?;

    Ok(format!(
        "Deleted {} memory chunks ({} sources). Documents and wiki pages are kept; they are indexed again when saved or at the next start.",
        chunk_count,
        rowids.len()
    ))
}

#[tauri::command]
pub fn rag_reset_project(project_id: String, state: tauri::State<'_, AppState>) -> Result<String, String> {
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;

    let chunk_count: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata WHERE project_id = ?", [&project_id], |row| row.get(0))
        .unwrap_or(0);

    // Get rowids for this project
    let rowids = collect_rowids(&conn, "SELECT rowid FROM embedding_metadata WHERE project_id = ?", &[&project_id as &dyn rusqlite::types::ToSql])?;

    // Delete from vec_embeddings by rowid
    for rowid in &rowids {
        let _ = conn.execute("DELETE FROM vec_embeddings WHERE rowid = ?", [rowid]);
    }

    conn.execute("DELETE FROM embedding_metadata WHERE project_id = ?", [&project_id])
        .map_err(|e| format!("Failed to delete project embeddings: {}", e))?;

    Ok(format!("Deleted {} memory chunks for project {}.", chunk_count, project_id))
}

#[tauri::command]
pub fn wiki_reset_all(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<String, String> {
    let ws = workspace_path(&app)?;
    let memory_dir = ws.join("memory");

    let count = crate::wiki::page_scope_counts(&app)
        .map(|(a, b, c, d)| a + b + c + d)
        .unwrap_or(0);

    if memory_dir.exists() {
        let entries = fs::read_dir(&memory_dir)
            .map_err(|e| format!("Failed to read memory dir: {}", e))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
            let path = entry.path();
            if path.is_dir() {
                let _ = fs::remove_dir_all(&path);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }

    {
        let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;
        embeddings::delete_embeddings_for_entity_type(&conn, "wiki")
            .map_err(|e| format!("Failed to delete wiki vectors: {}", e))?;
    }
    crate::wiki::ensure_memory_files(&app)?;

    Ok(format!("Deleted {} wiki pages and their memory index.", count))
}

#[tauri::command]
pub fn plan_reset_all(app: AppHandle) -> Result<String, String> {
    let ws = workspace_path(&app)?;
    let plans_dir = ws.join("plans");

    if !plans_dir.exists() {
        return Ok("No plans to delete.".to_string());
    }

    let count = fs::read_dir(&plans_dir)
        .map(|rd| rd.filter_map(|e| e.ok()).filter(|e| e.path().extension().map_or(false, |ext| ext == "md")).count())
        .unwrap_or(0);

    // Delete all .md files in plans dir
    let entries = fs::read_dir(&plans_dir)
        .map_err(|e| format!("Failed to read plans dir: {}", e))?;

    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
        let path = entry.path();
        if path.extension().map_or(false, |ext| ext == "md") {
            fs::remove_file(&path)
                .map_err(|e| format!("Failed to delete {}: {}", path.display(), e))?;
        }
    }

    Ok(format!("Deleted {} plans.", count))
}

#[tauri::command]
pub fn data_reset_all(app: AppHandle, state: tauri::State<'_, AppState>) -> Result<String, String> {
    // Delete all chat messages
    let conn = state.db.lock().map_err(|e| format!("Database lock failed: {}", e))?;
    let msg_count: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_messages", [], |row| row.get(0))
        .unwrap_or(0);
    conn.execute("DELETE FROM chat_messages", [])
        .map_err(|e| format!("Failed to delete chat messages: {}", e))?;

    // Delete all chat embeddings
    let chat_emb_count: usize = conn
        .query_row("SELECT COUNT(*) FROM chat_message_metadata", [], |row| row.get(0))
        .unwrap_or(0);
    let chat_rowids = collect_rowids_owned(&conn, "SELECT rowid FROM chat_message_metadata")?;
    for rowid in &chat_rowids {
        let _ = conn.execute("DELETE FROM vec_chat_embeddings WHERE rowid = ?", [rowid]);
    }
    conn.execute("DELETE FROM chat_message_metadata", [])
        .map_err(|e| format!("Failed to delete chat message metadata: {}", e))?;

    // Delete all RAG embeddings
    let rag_count: usize = conn
        .query_row("SELECT COUNT(*) FROM embedding_metadata", [], |row| row.get(0))
        .unwrap_or(0);
    let rag_rowids = collect_rowids_owned(&conn, "SELECT rowid FROM embedding_metadata")?;
    for rowid in &rag_rowids {
        let _ = conn.execute("DELETE FROM vec_embeddings WHERE rowid = ?", [rowid]);
    }
    conn.execute("DELETE FROM embedding_metadata", [])
        .map_err(|e| format!("Failed to delete embedding metadata: {}", e))?;

    drop(conn);

    // Delete all wiki pages
    let ws = workspace_path(&app)?;
    let memory_dir = ws.join("memory");
    let wiki_count = crate::wiki::page_scope_counts(&app)
        .map(|(a, b, c, d)| a + b + c + d)
        .unwrap_or(0);
    if memory_dir.exists() {
        let entries = fs::read_dir(&memory_dir)
            .map_err(|e| format!("Failed to read memory dir: {}", e))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
            let path = entry.path();
            if path.is_dir() {
                let _ = fs::remove_dir_all(&path);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
    }

    crate::wiki::ensure_memory_files(&app)?;

    // Delete all plans
    let plans_dir = ws.join("plans");
    let mut plan_count = 0;
    if plans_dir.exists() {
        let entries = fs::read_dir(&plans_dir)
            .map_err(|e| format!("Failed to read plans dir: {}", e))?;
        for entry in entries {
            let entry = entry.map_err(|e| format!("Failed to read entry: {}", e))?;
            let path = entry.path();
            if path.extension().map_or(false, |ext| ext == "md") {
                plan_count += 1;
                let _ = fs::remove_file(&path);
            }
        }
    }

    Ok(format!(
        "All AI data deleted: {} chat messages, {} chat vectors, {} memory chunks, {} wiki pages, {} plans.",
        msg_count, chat_emb_count, rag_count, wiki_count, plan_count
    ))
}