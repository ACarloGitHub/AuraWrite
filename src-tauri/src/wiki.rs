// wiki.rs - Memory wiki tools (native MCP)
//
// The memory wiki is one folder of Markdown files (<workspace>/memory/) split
// into scopes: project, chat, user and general. Pages are written by the
// assistant (or by the person from the MCP panel), indexed for semantic
// search in the same vector store as documents, and catalogued in index.md /
// log.md, which the program keeps up to date.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::workspace::workspace_path;
use crate::{embeddings, AppState};

const MEMORY_DIR: &str = "memory";
const MAX_WIKI_SNIPPET: usize = 300;
const GUIDE_NAME: &str = "guida-memoria";
const INDEX_NAME: &str = "index";
const LOG_NAME: &str = "log";
const SCOPES: [&str; 4] = ["project", "chat", "user", "general"];
const WIKI_CHUNK_SIZE: usize = 100;
const WIKI_CHUNK_OVERLAP: usize = 20;

const GUIDE_CONTENT: &str = r#"# Memory guide

This page is the schema of AuraWrite's memory: what is remembered, where, and how to use it.
The program keeps this page, index.md and log.md up to date; do not write them.

## What AuraWrite remembers

1. Documents — automatic index. Every document is split into passages and indexed when it is saved.
   Search it with document_query, action "semantic" (open project only).
2. Conversations — automatic history. Every user and assistant message is saved and indexed.
   Search all stored conversations with chat_history, action "search"; list sessions with
   "list_sessions" and read one with "get_messages".
3. Wiki — the written memory. Markdown pages you write with wiki_write and read with wiki_query.

## Wiki scopes

Every page belongs to one scope:
- project: knowledge about the open project (world rules, characters, choices, plot decisions).
- chat: decisions and notes from a conversation. When a project is open, the page is bound to it.
- user: stable facts about the person (preferences, working style, goals, recurring requests).
- general: anything that does not belong to a project or to the person.

## How to use the wiki

- Read before writing: use wiki_query action "search" (exact words), "semantic" (by meaning, only
  pages that already exist) or "list". Pass the scope when you know it.
- Update instead of duplicating. wiki_write refuses to replace an existing page unless you pass
  overwrite: true; read the page first and keep what is still true.
- When something worth remembering comes up (a decision, a project rule, a preference of the
  person), propose saving it to the person first, then write or update the page in the right scope.
  Do not save trivia.
- Never overwrite or mix pages of another scope. Link related pages by name in the text.
- Delete a page with wiki_write action "delete" when the person asks to forget it.
- index.md is the catalogue of all pages; log.md is the chronological record of writes and
  deletes. Read them to orient yourself.
"#;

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

#[derive(Debug, Clone)]
struct WikiPage {
    name: String,
    scope: String,
    scope_id: String,
    binding: Option<String>,
    path: PathBuf,
    rel_path: String,
}

fn memory_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let ws = workspace_path(app)?;
    let dir = ws.join(MEMORY_DIR);
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("create memory dir: {}", e))?;
    }
    Ok(dir)
}

fn sanitize_name(name: &str) -> String {
    name.chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect::<String>()
}

fn is_reserved(name: &str) -> bool {
    matches!(sanitize_name(name).as_str(), "guida-memoria" | "index" | "log")
}

fn validate_scope(scope: &str) -> Result<(), String> {
    if SCOPES.contains(&scope) {
        Ok(())
    } else {
        Err(format!(
            "Unknown wiki scope '{}'. Use project, chat, user or general.",
            scope
        ))
    }
}

fn scope_dir_at(root: &Path, scope: &str, scope_id: &str) -> Result<PathBuf, String> {
    validate_scope(scope)?;
    match scope {
        "project" => {
            if scope_id.is_empty() {
                return Err("Scope 'project' needs an open project.".to_string());
            }
            Ok(root.join("projects").join(sanitize_name(scope_id)))
        }
        "chat" => {
            if scope_id.is_empty() {
                return Err("Scope 'chat' needs an active chat session.".to_string());
            }
            Ok(root.join("chats").join(sanitize_name(scope_id)))
        }
        "user" => Ok(root.join("user")),
        _ => Ok(root.join("general")),
    }
}

fn truncate_str(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max.saturating_sub(3)).collect();
        out.push_str("...");
        out
    }
}

fn today_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    civil_date_from_days(secs / 86_400)
}

/// Days since 1970-01-01 to YYYY-MM-DD (Howard Hinnant's algorithm).
fn civil_date_from_days(days: i64) -> String {
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}", y, m, d)
}

fn parse_frontmatter(content: &str) -> (Option<serde_json::Value>, &str) {
    if !content.starts_with("---") {
        return (None, content);
    }
    let rest = &content[3..];
    if let Some(end_idx) = rest.find("---") {
        let yaml_str = &rest[..end_idx];
        let body = rest[end_idx + 3..].trim_start_matches('\n');
        match serde_yaml::from_str::<serde_json::Value>(yaml_str) {
            Ok(val) => (Some(val), body),
            Err(_) => (None, content),
        }
    } else {
        (None, content)
    }
}

// ============================================================================
// PAGE DISCOVERY
// ============================================================================

fn collect_pages(app: &AppHandle) -> Result<Vec<WikiPage>, String> {
    let dir = memory_dir(app)?;
    collect_pages_at(&dir)
}

fn collect_pages_at(root: &Path) -> Result<Vec<WikiPage>, String> {
    let mut pages = Vec::new();
    collect_pages_in(root, root, &mut pages)?;
    pages.sort_by(|a, b| {
        (&a.scope, &a.name, &a.scope_id).cmp(&(&b.scope, &b.name, &b.scope_id))
    });
    Ok(pages)
}

fn collect_pages_in(dir: &Path, base: &Path, pages: &mut Vec<WikiPage>) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| format!("read dir: {}", e))? {
        let entry = entry.map_err(|e| format!("read entry: {}", e))?;
        let path = entry.path();
        if path.is_dir() {
            collect_pages_in(&path, base, pages)?;
            continue;
        }
        if path.extension().map_or(true, |ext| ext != "md") {
            continue;
        }
        let rel = path
            .strip_prefix(base)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| path.to_string_lossy().to_string());
        let rel_no_ext = rel.trim_end_matches(".md").to_string();
        let parts: Vec<&str> = rel_no_ext.split('/').collect();

        let (scope, scope_id, name) = match parts.as_slice() {
            ["projects", pid, rest @ ..] if !rest.is_empty() => {
                ("project", (*pid).to_string(), rest.join("/"))
            }
            ["chats", sid, rest @ ..] if !rest.is_empty() => {
                ("chat", (*sid).to_string(), rest.join("/"))
            }
            ["user", rest @ ..] if !rest.is_empty() => ("user", String::new(), rest.join("/")),
            ["general", rest @ ..] if !rest.is_empty() => {
                ("general", String::new(), rest.join("/"))
            }
            _ => {
                if is_reserved(&rel_no_ext) {
                    continue;
                }
                ("general", String::new(), rel_no_ext.clone())
            }
        };
        if is_reserved(&name) {
            continue;
        }
        let content = fs::read_to_string(&path).map_err(|e| format!("read file: {}", e))?;
        let (fm, _) = parse_frontmatter(&content);
        let binding = if scope == "project" {
            Some(scope_id.clone())
        } else if scope == "chat" {
            fm.as_ref()
                .and_then(|v| v.get("project_id"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
        } else {
            None
        };
        pages.push(WikiPage {
            name,
            scope: scope.to_string(),
            scope_id,
            binding,
            path,
            rel_path: rel,
        });
    }
    Ok(())
}

fn is_visible(page: &WikiPage, project_id: Option<&str>) -> bool {
    match &page.binding {
        None => true,
        Some(b) => Some(b.as_str()) == project_id,
    }
}

fn visible_pages(
    app: &AppHandle,
    scope: Option<&str>,
    project_id: Option<&str>,
) -> Result<Vec<WikiPage>, String> {
    let pages = collect_pages(app)?;
    Ok(pages
        .into_iter()
        .filter(|p| is_visible(p, project_id))
        .filter(|p| scope.map_or(true, |s| p.scope == s))
        .collect())
}

fn page_lines(path: &Path) -> usize {
    fs::read_to_string(path)
        .map(|c| parse_frontmatter(&c).1.lines().count())
        .unwrap_or(0)
}

fn resolve_page(
    app: &AppHandle,
    name: &str,
    scope: Option<&str>,
    scope_id: Option<&str>,
    project_id: Option<&str>,
) -> Result<WikiPage, String> {
    let explicit_location = scope_id.is_some();
    let pages = collect_pages(app)?;

    let (scope_filter, raw_name) = match scope {
        Some(s) => (Some(s.to_string()), name.to_string()),
        None => match name.split_once('/') {
            Some((s, rest)) if SCOPES.contains(&s) => (Some(s.to_string()), rest.to_string()),
            _ => (None, name.to_string()),
        },
    };
    if let Some(s) = &scope_filter {
        validate_scope(s)?;
    }
    let target = sanitize_name(&raw_name);
    if target.is_empty() {
        return Err("Wiki page name is empty.".to_string());
    }

    let matches: Vec<WikiPage> = pages
        .into_iter()
        .filter(|p| scope_filter.as_deref().map_or(true, |s| p.scope == s))
        .filter(|p| {
            scope_id.map_or(true, |sid| p.scope_id == sanitize_name(sid) || p.scope_id == sid)
        })
        .filter(|p| explicit_location || is_visible(p, project_id))
        .filter(|p| p.name == raw_name || p.name == target)
        .collect();

    match matches.len() {
        0 => Err(format!(
            "Wiki page not found: '{}'{}.",
            raw_name,
            scope_filter
                .as_deref()
                .map(|s| format!(" in scope '{}'", s))
                .unwrap_or_default()
        )),
        1 => Ok(matches.into_iter().next().unwrap()),
        _ => {
            let names: Vec<String> = matches
                .iter()
                .map(|p| format!("{}/{}", p.scope, p.name))
                .collect();
            Err(format!(
                "More than one wiki page matches '{}' ({}). Pass the scope: project, chat, user or general.",
                raw_name,
                names.join(", ")
            ))
        }
    }
}

// ============================================================================
// INDEX, LOG AND GUIDE (kept by the program)
// ============================================================================

fn page_summary_line(path: &Path) -> String {
    let content = fs::read_to_string(path).unwrap_or_default();
    let (_, body) = parse_frontmatter(&content);
    for line in body.lines() {
        let clean = line.trim().trim_start_matches('#').trim();
        if !clean.is_empty() {
            return truncate_str(clean, 100);
        }
    }
    "(empty)".to_string()
}

fn rewrite_index_at(root: &Path) -> Result<(), String> {
    let pages = collect_pages_at(root)?;
    let mut out = String::from(
        "# Memory index\n\nGenerated by AuraWrite: one line per page, grouped by scope.\n",
    );
    for scope in SCOPES {
        let mut in_scope: Vec<&WikiPage> = pages.iter().filter(|p| p.scope == scope).collect();
        if in_scope.is_empty() {
            continue;
        }
        in_scope.sort_by(|a, b| a.name.cmp(&b.name));
        out.push_str(&format!("\n## {}\n", scope));
        for page in in_scope {
            out.push_str(&format!("- {} — {}\n", page.name, page_summary_line(&page.path)));
        }
    }
    fs::write(root.join(format!("{}.md", INDEX_NAME)), out)
        .map_err(|e| format!("write memory index: {}", e))
}

fn append_log_at(root: &Path, action: &str, scope: &str, name: &str) -> Result<(), String> {
    let path = root.join(format!("{}.md", LOG_NAME));
    let line = format!("## [{}] {} | {} | {}\n", today_iso(), action, scope, name);
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("open memory log: {}", e))?;
    file.write_all(line.as_bytes())
        .map_err(|e| format!("write memory log: {}", e))
}

fn ensure_memory_files_at(root: &Path) -> Result<(), String> {
    if !root.exists() {
        fs::create_dir_all(root).map_err(|e| format!("create memory dir: {}", e))?;
    }
    let guide = root.join(format!("{}.md", GUIDE_NAME));
    if !guide.exists() {
        fs::write(&guide, GUIDE_CONTENT).map_err(|e| format!("write memory guide: {}", e))?;
    }
    let log = root.join(format!("{}.md", LOG_NAME));
    if !log.exists() {
        fs::write(&log, "# Memory log\n\n").map_err(|e| format!("write memory log: {}", e))?;
    }
    rewrite_index_at(root)
}

/// Create (or restore) the memory folder, the guide, the catalogue and the log.
pub fn ensure_memory_files(app: &AppHandle) -> Result<(), String> {
    let dir = memory_dir(app)?;
    ensure_memory_files_at(&dir)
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

/// Page counts by scope: (project, chat, user, general).
pub fn page_scope_counts(app: &AppHandle) -> Result<(usize, usize, usize, usize), String> {
    let pages = collect_pages(app)?;
    let mut counts = [0usize; 4];
    for page in &pages {
        match page.scope.as_str() {
            "project" => counts[0] += 1,
            "chat" => counts[1] += 1,
            "user" => counts[2] += 1,
            _ => counts[3] += 1,
        }
    }
    Ok((counts[0], counts[1], counts[2], counts[3]))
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
        let path = memory_dir(&app)?.join(format!("{}.md", clean_name));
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

struct WrittenPage {
    name: String,
    existed: bool,
}

fn write_page_file(
    root: &Path,
    name: &str,
    content: &str,
    frontmatter: Option<serde_json::Value>,
    scope: &str,
    scope_id: &str,
    binding: Option<&str>,
    overwrite: bool,
) -> Result<WrittenPage, String> {
    validate_scope(scope)?;
    let clean = sanitize_name(name);
    if clean.is_empty() {
        return Err("Wiki page name is empty.".to_string());
    }
    if is_reserved(&clean) {
        return Err(format!(
            "'{}' is reserved: the program keeps the memory guide, index and log itself.",
            clean
        ));
    }
    let dir = scope_dir_at(root, scope, scope_id)?;
    fs::create_dir_all(&dir).map_err(|e| format!("create wiki scope dir: {}", e))?;
    let path = dir.join(format!("{}.md", clean));
    let exists = path.exists();
    if exists && !overwrite {
        return Err(format!(
            "Wiki page '{}' already exists in scope '{}'. Read it first and keep what is still true; pass overwrite: true to replace it.",
            clean, scope
        ));
    }

    let today = today_iso();
    let existing = if exists {
        fs::read_to_string(&path).ok()
    } else {
        None
    };
    let existing_fm = existing.as_deref().and_then(|c| parse_frontmatter(c).0);
    let mut map = serde_json::Map::new();
    if let Some(serde_json::Value::Object(m)) = existing_fm {
        for (k, v) in m {
            map.insert(k, v);
        }
    }
    if let Some(serde_json::Value::Object(m)) = frontmatter {
        for (k, v) in m {
            map.insert(k, v);
        }
    }
    map.insert("title".to_string(), serde_json::json!(clean));
    map.insert("scope".to_string(), serde_json::json!(scope));
    map.insert(
        "project_id".to_string(),
        match binding {
            Some(p) => serde_json::json!(p),
            None => serde_json::Value::Null,
        },
    );
    let created = map
        .get("created")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| today.clone());
    map.insert("created".to_string(), serde_json::json!(created));
    map.insert("updated".to_string(), serde_json::json!(today));
    let yaml = serde_yaml::to_string(&serde_json::Value::Object(map))
        .map_err(|e| format!("serialize frontmatter: {}", e))?;
    let full_content = format!("---\n{}\n---\n{}", yaml.trim_end(), content);
    fs::write(&path, &full_content).map_err(|e| format!("write wiki page: {}", e))?;
    Ok(WrittenPage {
        name: clean,
        existed: exists,
    })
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

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_memory_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aurawrite-wiki-test-{}-{}-{}",
            tag,
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_ensure_memory_files_creates_guide_index_log() {
        let root = temp_memory_root("ensure");
        ensure_memory_files_at(&root).unwrap();
        assert!(root.join("guida-memoria.md").exists());
        assert!(root.join("index.md").exists());
        assert!(root.join("log.md").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_write_page_file_scopes_paths_and_overwrite_guard() {
        let root = temp_memory_root("write");
        ensure_memory_files_at(&root).unwrap();

        let first = write_page_file(
            &root,
            "World Rules",
            "# World rules\n\nMagic costs memory.",
            None,
            "project",
            "p1",
            Some("p1"),
            false,
        )
        .unwrap();
        assert_eq!(first.name, "World_Rules");
        assert!(!first.existed);
        let path = root.join("projects").join("p1").join("World_Rules.md");
        assert!(path.exists());
        let saved = fs::read_to_string(&path).unwrap();
        assert!(saved.starts_with("---\n"));
        assert!(saved.contains("scope: project"));
        assert!(saved.contains("project_id: p1"));

        // A second write without overwrite is refused.
        let refused = write_page_file(
            &root,
            "World Rules",
            "changed",
            None,
            "project",
            "p1",
            Some("p1"),
            false,
        );
        assert!(refused.is_err());

        // With overwrite it replaces the content and keeps `created`.
        let updated = write_page_file(
            &root,
            "World Rules",
            "# World rules\n\nMagic costs memory and sleep.",
            None,
            "project",
            "p1",
            Some("p1"),
            true,
        )
        .unwrap();
        assert!(updated.existed);
        let saved = fs::read_to_string(&path).unwrap();
        assert!(saved.contains("and sleep"));

        // Reserved names cannot be written.
        let reserved = write_page_file(&root, "index", "x", None, "general", "", None, false);
        assert!(reserved.is_err());

        // Chat page records the open project as binding; user goes to user/.
        write_page_file(&root, "decisions", "we chose", None, "chat", "s1", Some("p1"), false)
            .unwrap();
        assert!(root.join("chats").join("s1").join("decisions.md").exists());
        write_page_file(&root, "me", "likes short sentences", None, "user", "", None, false)
            .unwrap();
        assert!(root.join("user").join("me.md").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_index_log_and_legacy_flat_pages() {
        let root = temp_memory_root("index");
        ensure_memory_files_at(&root).unwrap();
        fs::write(root.join("old-page.md"), "# Old page\n\nLegacy content.").unwrap();
        write_page_file(&root, "world", "# World rules\n\nMagic.", None, "general", "", None, false)
            .unwrap();
        rewrite_index_at(&root).unwrap();
        append_log_at(&root, "write", "general", "world").unwrap();

        let index = fs::read_to_string(root.join("index.md")).unwrap();
        assert!(index.contains("- old-page — Old page"));
        assert!(index.contains("- world — World rules"));

        let log = fs::read_to_string(root.join("log.md")).unwrap();
        assert!(log.contains("write | general | world"));

        let pages = collect_pages_at(&root).unwrap();
        let legacy = pages.iter().find(|p| p.name == "old-page").unwrap();
        assert_eq!(legacy.scope, "general");
        assert_eq!(pages.len(), 2);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_civil_date_from_days() {
        assert_eq!(civil_date_from_days(0), "1970-01-01");
        assert_eq!(civil_date_from_days(20_454), "2026-01-01");
    }
}
