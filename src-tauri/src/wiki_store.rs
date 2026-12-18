// wiki_store.rs - files and bookkeeping of the memory wiki.
//
// One folder (<workspace>/memory/) split into scopes (project, chat, user,
// general), the guide (schema), the generated catalogue index.md and the
// append-only log.md. Commands and vector indexing live in wiki.rs.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::AppHandle;

use crate::workspace::workspace_path;

pub(super) const MEMORY_DIR: &str = "memory";
pub(super) const GUIDE_NAME: &str = "guida-memoria";
pub(super) const INDEX_NAME: &str = "index";
pub(super) const LOG_NAME: &str = "log";
pub(super) const SCOPES: [&str; 4] = ["project", "chat", "user", "general"];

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

#[derive(Debug, Clone)]
pub(super) struct WikiPage {
    pub(super) name: String,
    pub(super) scope: String,
    pub(super) scope_id: String,
    pub(super) binding: Option<String>,
    pub(super) path: PathBuf,
    pub(super) rel_path: String,
}

pub(super) struct WrittenPage {
    pub(super) name: String,
    pub(super) existed: bool,
}

pub(super) fn memory_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let ws = workspace_path(app)?;
    let dir = ws.join(MEMORY_DIR);
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("create memory dir: {}", e))?;
    }
    Ok(dir)
}

pub(super) fn sanitize_name(name: &str) -> String {
    name.chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect::<String>()
}

pub(super) fn is_reserved(name: &str) -> bool {
    matches!(sanitize_name(name).as_str(), "guida-memoria" | "index" | "log")
}

pub(super) fn validate_scope(scope: &str) -> Result<(), String> {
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

pub(super) fn truncate_str(s: &str, max: usize) -> String {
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

pub(super) fn parse_frontmatter(content: &str) -> (Option<serde_json::Value>, &str) {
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

pub(super) fn collect_pages(app: &AppHandle) -> Result<Vec<WikiPage>, String> {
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

pub(super) fn visible_pages(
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

pub(super) fn page_lines(path: &Path) -> usize {
    fs::read_to_string(path)
        .map(|c| parse_frontmatter(&c).1.lines().count())
        .unwrap_or(0)
}

pub(super) fn resolve_page(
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

pub(super) fn rewrite_index_at(root: &Path) -> Result<(), String> {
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

pub(super) fn append_log_at(root: &Path, action: &str, scope: &str, name: &str) -> Result<(), String> {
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
// WRITING A PAGE FILE
// ============================================================================

pub(super) fn write_page_file(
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
