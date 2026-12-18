// wiki.rs - Memory wiki tools (native MCP)
//
// Commands over the memory wiki (files live in <workspace>/memory/, see
// wiki_store.rs): read/search/list/delete pages, write pages and keep the
// shared vector index in sync. Results follow the Tool Result Injection
// pattern: an [INSTRUCTION: ...] prefix tells the AI how to handle the result.

use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::wiki_store::{
    append_log_at, collect_pages, memory_dir, page_lines, parse_frontmatter, resolve_page,
    rewrite_index_at, sanitize_name, truncate_str, validate_scope, visible_pages, write_page_file,
    GUIDE_NAME, INDEX_NAME, LOG_NAME,
};
use crate::{embeddings, AppState};

pub use crate::wiki_store::{ensure_memory_files, page_scope_counts};

const MAX_WIKI_SNIPPET: usize = 300;
const WIKI_CHUNK_SIZE: usize = 100;
const WIKI_CHUNK_OVERLAP: usize = 20;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WikiIngestPage {
    pub name: String,
    pub content: String,
    pub frontmatter: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WikiPageSummary {
    pub name: String,
    pub scope: String,
    pub scope_id: String,
    pub binding: Option<String>,
    pub lines: usize,
    pub rel_path: String,
}

// ============================================================================
// VECTOR INDEXING
// ============================================================================

async fn index_page_vectors(
    app: &AppHandle,
    state: &State<'_, AppState>,
    entity_id: &str,
    partition: &str,
    body: &str,
) -> Result<usize, String> {
    let chunks = embeddings::chunk_text(body, WIKI_CHUNK_SIZE, WIKI_CHUNK_OVERLAP);
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock failed".to_string())?;
        embeddings::delete_embeddings_for_entity(&conn, "wiki", entity_id)
            .map_err(|e| format!("delete old wiki vectors: {}", e))?;
    }
    if chunks.is_empty() {
        return Ok(0);
    }
    crate::ensure_local_embeddings_service(app.clone(), None)
        .await
        .map_err(|_| "embedding service unavailable".to_string())?;

    let mut vectors = Vec::with_capacity(chunks.len());
    for (i, chunk) in chunks.iter().enumerate() {
        let vector = embeddings::generate_embedding(chunk, false, None)
            .await
            .map_err(|e| format!("chunk {}: {}", i, e))?;
        vectors.push(vector);
    }

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let conn = state
        .db
        .lock()
        .map_err(|_| "Database lock failed".to_string())?;
    for (i, (chunk, vector)) in chunks.iter().zip(vectors.iter()).enumerate() {
        let embedding = embeddings::Embedding {
            id: embeddings::generate_embedding_id("wiki", entity_id, Some(i as i32)),
            project_id: partition.to_string(),
            entity_type: "wiki".to_string(),
            entity_id: entity_id.to_string(),
            chunk_index: Some(i as i32),
            content_text: chunk.clone(),
            created_at: now,
        };
        embeddings::save_embedding(&conn, &embedding, vector)
            .map_err(|e| format!("save wiki vector: {}", e))?;
    }
    Ok(chunks.len())
}

/// Background pass at startup: index pages that have no vectors yet (legacy
/// flat pages included). It never starts the embedding service: if the service
/// is not already running, the next page write or the next start will retry.
pub async fn backfill_missing_vectors(app: AppHandle) {
    if !embeddings::check_embeddings_available(None)
        .await
        .unwrap_or(false)
    {
        return;
    }
    let pages = match collect_pages(&app) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("[Wiki] backfill: cannot list pages: {}", e);
            return;
        }
    };
    for page in pages {
        let entity_id = embeddings::wiki_entity_id(&page.scope, &page.scope_id, &page.name);
        let has_vectors = {
            let state = app.state::<AppState>();
            let conn = match state.db.lock() {
                Ok(c) => c,
                Err(_) => return,
            };
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM embedding_metadata WHERE entity_type = 'wiki' AND entity_id = ?1",
                    rusqlite::params![entity_id],
                    |row| row.get(0),
                )
                .unwrap_or(0);
            count > 0
        };
        if has_vectors {
            continue;
        }
        let content = match fs::read_to_string(&page.path) {
            Ok(c) => c,
            Err(_) => continue,
        };
        let (_, body) = parse_frontmatter(&content);
        if body.trim().is_empty() {
            continue;
        }
        let state = app.state::<AppState>();
        let partition = page
            .binding
            .clone()
            .unwrap_or_else(|| embeddings::WIKI_GLOBAL_PARTITION.to_string());
        if let Err(e) = index_page_vectors(&app, &state, &entity_id, &partition, body).await {
            eprintln!("[Wiki] backfill skipped for {}: {}", page.rel_path, e);
        }
    }
}

// ============================================================================
// COMMANDS
// ============================================================================

#[tauri::command]
pub fn wiki_pages(app: AppHandle) -> Result<Vec<WikiPageSummary>, String> {
    let pages = collect_pages(&app)?;
    Ok(pages
        .into_iter()
        .map(|p| WikiPageSummary {
            lines: page_lines(&p.path),
            name: p.name,
            scope: p.scope,
            scope_id: p.scope_id,
            binding: p.binding,
            rel_path: p.rel_path,
        })
        .collect())
}

#[tauri::command]
pub fn wiki_list(
    app: AppHandle,
    scope: Option<String>,
    project_id: Option<String>,
) -> Result<String, String> {
    if let Some(s) = &scope {
        validate_scope(s)?;
    }
    let pages = visible_pages(&app, scope.as_deref(), project_id.as_deref())?;
    if pages.is_empty() {
        return Ok("[INSTRUCTION: Tell the user that the memory wiki is empty for this context. Suggest creating pages with wiki_write.] No wiki pages found.".to_string());
    }
    let mut lines = vec![
        "[INSTRUCTION: List the wiki pages briefly. Do NOT repeat the content of each page.]".to_string(),
        format!("Found {} wiki page(s):", pages.len()),
    ];
    for p in &pages {
        lines.push(format!("- {}/{} ({} lines)", p.scope, p.name, page_lines(&p.path)));
    }
    Ok(lines.join("\n"))
}

#[tauri::command]
pub fn wiki_read(
    app: AppHandle,
    name: String,
    scope: Option<String>,
    scope_id: Option<String>,
    project_id: Option<String>,
) -> Result<String, String> {
    let clean_name = sanitize_name(&name);
    if matches!(clean_name.as_str(), "guida-memoria" | "index" | "log") {
        let file_name = match clean_name.as_str() {
            "guida-memoria" => GUIDE_NAME,
            "index" => INDEX_NAME,
            _ => LOG_NAME,
        };
        let path = memory_dir(&app)?.join(format!("{}.md", file_name));
        if !path.exists() {
            return Err(format!("Wiki page not found: {}", clean_name));
        }
        let content = fs::read_to_string(&path).map_err(|e| format!("read wiki page: {}", e))?;
        return Ok(format!(
            "[INSTRUCTION: You have the full content of this wiki page. Use it as needed.] Wiki page '{}' ({} lines):\n\n{}",
            clean_name,
            content.lines().count(),
            content
        ));
    }

    let page = resolve_page(
        &app,
        &name,
        scope.as_deref(),
        scope_id.as_deref(),
        project_id.as_deref(),
    )?;
    let content = fs::read_to_string(&page.path).map_err(|e| format!("read wiki page: {}", e))?;
    let (frontmatter, body) = parse_frontmatter(&content);
    let total_chars = body.len();
    let total_lines = body.lines().count();
    let fm_note = if frontmatter.is_some() { " (has frontmatter)" } else { "" };
    Ok(format!(
        "[INSTRUCTION: You have the full content of this wiki page. Use it as needed.] Wiki page '{}' [{}] ({} chars, {} lines{}):\n\n{}",
        page.name, page.scope, total_chars, total_lines, fm_note, body
    ))
}

#[tauri::command]
pub fn wiki_search(
    app: AppHandle,
    query: String,
    limit: Option<i32>,
    scope: Option<String>,
    project_id: Option<String>,
) -> Result<String, String> {
    if let Some(s) = &scope {
        validate_scope(s)?;
    }
    let max = limit.unwrap_or(20).min(50) as usize;
    let query_lower = query.to_lowercase();
    let pages = visible_pages(&app, scope.as_deref(), project_id.as_deref())?;
    if pages.is_empty() {
        return Ok("[INSTRUCTION: Tell the user that the memory wiki is empty for this context. Suggest creating pages with wiki_write.] No wiki pages found.".to_string());
    }

    let mut results: Vec<(String, String, usize, String)> = Vec::new();
    for page in &pages {
        if results.len() >= max {
            break;
        }
        let content = match fs::read_to_string(&page.path) {
            Ok(c) => c,
            Err(_) => continue,
        };
        let (_, body) = parse_frontmatter(&content);
        let mut matched = false;
        for (i, line) in body.lines().enumerate() {
            if results.len() >= max {
                break;
            }
            if line.to_lowercase().contains(&query_lower) {
                results.push((
                    page.scope.clone(),
                    page.name.clone(),
                    i + 1,
                    truncate_str(line.trim(), MAX_WIKI_SNIPPET),
                ));
                matched = true;
            }
        }
        if !matched && page.name.to_lowercase().contains(&query_lower) {
            results.push((
                page.scope.clone(),
                page.name.clone(),
                1,
                truncate_str(body.lines().next().unwrap_or(""), MAX_WIKI_SNIPPET),
            ));
        }
    }

    if results.is_empty() {
        return Ok(format!(
            "[INSTRUCTION: Tell the user that no wiki pages match the query. Suggest alternative terms, wiki_query action \"list\" (page names on a topic may differ), or action \"semantic\".] No wiki pages found matching \"{}\".",
            query
        ));
    }
    let mut lines = vec![
        "[INSTRUCTION: Present the most relevant matches briefly. Do NOT repeat the full snippet for every result — summarize the key findings in your own words.]".to_string(),
        format!("Found {} match(es) for \"{}\":", results.len(), query),
    ];
    for (scope, name, line_no, snippet) in &results {
        lines.push(format!("- {}/{} (line {}): {}", scope, name, line_no, snippet));
    }
    Ok(lines.join("\n"))
}

async fn write_page(
    app: &AppHandle,
    state: &State<'_, AppState>,
    name: &str,
    content: &str,
    frontmatter: Option<serde_json::Value>,
    scope: &str,
    overwrite: bool,
    project_id: Option<&str>,
    session_id: Option<&str>,
) -> Result<String, String> {
    validate_scope(scope)?;
    let scope_id = match scope {
        "project" => project_id
            .filter(|p| !p.is_empty())
            .ok_or("Writing a project wiki page needs an open project.")?
            .to_string(),
        "chat" => session_id
            .filter(|s| !s.is_empty())
            .ok_or("Writing a chat wiki page needs an active chat session.")?
            .to_string(),
        _ => String::new(),
    };
    let binding: Option<String> = match scope {
        "project" => Some(scope_id.clone()),
        "chat" => project_id.filter(|p| !p.is_empty()).map(|p| p.to_string()),
        _ => None,
    };
    let root = memory_dir(app)?;
    let written = write_page_file(
        &root,
        name,
        content,
        frontmatter,
        scope,
        &scope_id,
        binding.as_deref(),
        overwrite,
    )?;

    if let Err(e) = rewrite_index_at(&root) {
        eprintln!("[Wiki] index update failed: {}", e);
    }
    if let Err(e) = append_log_at(
        &root,
        if written.existed { "update" } else { "write" },
        scope,
        &written.name,
    ) {
        eprintln!("[Wiki] log append failed: {}", e);
    }

    let entity_id = embeddings::wiki_entity_id(scope, &sanitize_name(&scope_id), &written.name);
    let partition = binding
        .clone()
        .unwrap_or_else(|| embeddings::WIKI_GLOBAL_PARTITION.to_string());
    let index_note = match index_page_vectors(app, state, &entity_id, &partition, content).await {
        Ok(0) => "Nothing to index (empty page).".to_string(),
        Ok(n) => format!("Indexed {} chunk(s) for semantic search.", n),
        Err(reason) => format!(
            "Not indexed for semantic search yet: {} (the page is saved; it will be retried on the next write or at app start).",
            reason
        ),
    };

    Ok(format!(
        "[INSTRUCTION: Confirm briefly that the wiki page was saved. Do NOT repeat the page content.] Wiki page '{}' saved in scope '{}' ({} lines). {}",
        written.name,
        scope,
        content.lines().count(),
        index_note
    ))
}

#[tauri::command]
pub async fn wiki_write(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    content: String,
    frontmatter: Option<serde_json::Value>,
    scope: Option<String>,
    overwrite: Option<bool>,
    project_id: Option<String>,
    session_id: Option<String>,
) -> Result<String, String> {
    let scope = scope.ok_or("wiki_write needs a scope: project, chat, user or general.")?;
    write_page(
        &app,
        &state,
        &name,
        &content,
        frontmatter,
        &scope,
        overwrite.unwrap_or(false),
        project_id.as_deref(),
        session_id.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn wiki_ingest(
    app: AppHandle,
    state: State<'_, AppState>,
    pages: Vec<WikiIngestPage>,
    scope: Option<String>,
    overwrite: Option<bool>,
    project_id: Option<String>,
    session_id: Option<String>,
) -> Result<String, String> {
    let scope = scope.ok_or("wiki_ingest needs a scope: project, chat, user or general.")?;
    let mut created = Vec::new();
    for page in pages {
        let result = write_page(
            &app,
            &state,
            &page.name,
            &page.content,
            page.frontmatter,
            &scope,
            overwrite.unwrap_or(false),
            project_id.as_deref(),
            session_id.as_deref(),
        )
        .await?;
        let clean_name = result
            .split_once('\'')
            .and_then(|(_, rest)| rest.split_once('\''))
            .map(|(n, _)| n.to_string())
            .unwrap_or_else(|| page.name.clone());
        created.push(clean_name);
    }
    Ok(format!(
        "[INSTRUCTION: Confirm briefly which pages were created. Do NOT repeat the content of each page.] Created {} wiki page(s) in scope '{}': {}",
        created.len(),
        scope,
        created.join(", ")
    ))
}

#[tauri::command]
pub async fn wiki_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    scope: Option<String>,
    scope_id: Option<String>,
    project_id: Option<String>,
) -> Result<String, String> {
    let page = resolve_page(
        &app,
        &name,
        scope.as_deref(),
        scope_id.as_deref(),
        project_id.as_deref(),
    )?;
    let entity_id = embeddings::wiki_entity_id(&page.scope, &page.scope_id, &page.name);
    if page.path.exists() {
        fs::remove_file(&page.path).map_err(|e| format!("delete wiki page: {}", e))?;
    }
    {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock failed".to_string())?;
        embeddings::delete_embeddings_for_entity(&conn, "wiki", &entity_id)
            .map_err(|e| format!("delete wiki vectors: {}", e))?;
    }
    let root = memory_dir(&app)?;
    if let Err(e) = rewrite_index_at(&root) {
        eprintln!("[Wiki] index update failed: {}", e);
    }
    if let Err(e) = append_log_at(&root, "delete", &page.scope, &page.name) {
        eprintln!("[Wiki] log append failed: {}", e);
    }
    Ok(format!(
        "[INSTRUCTION: Confirm briefly that the wiki page was deleted.] Wiki page '{}' [{}] deleted and removed from the memory index.",
        page.name, page.scope
    ))
}

#[tauri::command]
pub async fn wiki_semantic_search(
    app: AppHandle,
    state: State<'_, AppState>,
    query: String,
    scope: Option<String>,
    limit: Option<i32>,
    project_id: Option<String>,
) -> Result<String, String> {
    let q = query.trim();
    if q.is_empty() {
        return Err("Semantic search needs a query.".to_string());
    }
    if let Some(s) = &scope {
        validate_scope(s)?;
    }
    crate::ensure_local_embeddings_service(app.clone(), None)
        .await
        .map_err(|_| "The local embedding service is unavailable. Start it in Preferences > Embeddings; wiki_query action \"search\" (exact words) still works.".to_string())?;
    let query_vector = embeddings::generate_embedding(q, true, None)
        .await
        .map_err(|e| format!("embedding query: {}", e))?;
    let max = limit.unwrap_or(5).clamp(1, 20);
    let mut partitions: Vec<String> = Vec::new();
    if let Some(pid) = project_id.as_deref().filter(|p| !p.is_empty()) {
        partitions.push(pid.to_string());
    }
    partitions.push(embeddings::WIKI_GLOBAL_PARTITION.to_string());
    let results = {
        let conn = state
            .db
            .lock()
            .map_err(|_| "Database lock failed".to_string())?;
        embeddings::search_similar_wiki(
            &conn,
            &partitions,
            &query_vector,
            scope.as_deref(),
            max,
        )
        .map_err(|e| format!("search wiki vectors: {}", e))?
    };
    if results.is_empty() {
        return Ok("[INSTRUCTION: Tell the user that no wiki page matched. Suggest wiki_query action \"list\" or \"search\" (exact words); only pages that were already written and indexed can be found by meaning.] No wiki pages found for this query.".to_string());
    }
    let mut lines = vec![
        "[INSTRUCTION: Summarize the most relevant wiki pages. Use the page names to read them with wiki_query action \"read\" if needed.]".to_string(),
        format!("Found {} wiki page(s) for \"{}\":", results.len(), q),
    ];
    for (i, r) in results.iter().enumerate() {
        let (scope_label, page_name) = embeddings::parse_wiki_entity_id(&r.entity_id)
            .map(|(sc, _, nm)| (sc, nm))
            .unwrap_or_else(|| ("wiki".to_string(), r.entity_id.clone()));
        lines.push(format!(
            "{}. [{}/{}] (distance: {:.3}): {}",
            i + 1,
            scope_label,
            page_name,
            r.distance,
            truncate_str(&r.content_text, 500)
        ));
    }
    Ok(lines.join("\n"))
}
