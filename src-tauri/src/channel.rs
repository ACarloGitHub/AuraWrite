// channel.rs - the door an agent outside AuraWrite knocks on.
//
// The assistant's tools have always been reachable only from inside the window.
// This module opens the same two tools to an agent that lives outside (wiki:
// concepts/comandi-mancanti.md §"Il canale esterno", T1.21), and it does it with
// the five conditions Carlo decided, all of them necessary:
//
//   1. a session token that expires;
//   2. a CLOSED list of tools - the channel is not "the whole program";
//   3. `exec` and `file` not on it (they are not on our closed list, by name);
//   4. a visible notice while an agent is connected and working;
//   5. the person's approval when the channel opens, never implicit.
//
// Shape: a loopback HTTP listener on an ephemeral port, a token in a header, and
// nothing else. Rust executes nothing: it wakes the window (`aw:channel-request`),
// the window runs `executeTool` on the closed list (src/ai-panel/channel.ts) and
// answers with `channel_reply`. So there is one executor, and it is the same one
// the chat uses.
//
// The port and the token go into a session file in app-data, because that is how
// an agent outside the app learns where to knock. The file is written when the
// person opens the channel and removed when it closes, when the app quits, and at
// startup (a leftover file would name a token that nobody honours).
//
// std::net and no new dependency on purpose: one thread per connection, at most a
// few requests, and nothing here needs an async runtime.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rand::RngCore;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// The closed list. `ui_command` and `editor_edit` are the two tools that command
/// the program; everything else (exec, file, web, wiki, the database) stays inside
/// the app. `Refactoring/tests/channel.test.ts` checks this list against the one in
/// `src/ai-panel/channel.ts`, so the two cannot drift.
pub const ALLOWED_TOOLS: &[&str] = &["ui_command", "editor_edit"];

/// How long a session token lives. The app closing ends it sooner.
const TOKEN_TTL_MS: u64 = 8 * 60 * 60 * 1000;
/// The biggest request body we accept: a command and its arguments, nothing else.
const MAX_BODY_BYTES: usize = 64 * 1024;
/// The same ceiling the request line gets: a header that big is not a header.
const MAX_HEAD_BYTES: usize = 8 * 1024;
/// How long the window has to answer before the caller is told there is no answer.
const REPLY_TIMEOUT: Duration = Duration::from_secs(30);
const READ_TIMEOUT: Duration = Duration::from_secs(10);
/// The poll of the accept loop: it is how `channel_stop` gets noticed.
const ACCEPT_POLL_MS: u64 = 100;

const SESSION_FILE: &str = "agent-channel.json";

#[derive(Debug, Clone, Serialize)]
pub struct ChannelInfo {
    pub port: u16,
    pub token: String,
    /// Milliseconds since the epoch.
    pub expires_at: u64,
    /// Where an outside agent reads the port and the token.
    pub file: String,
}

struct Session {
    info: ChannelInfo,
    stop: Arc<AtomicBool>,
}

struct ChannelInner {
    session: Mutex<Option<Session>>,
    /// One sender per request in flight: `channel_reply` finds it by id.
    pending: Mutex<HashMap<u64, Sender<String>>>,
    next_id: AtomicU64,
}

pub struct ChannelState(Arc<ChannelInner>);

impl ChannelState {
    pub fn new() -> Self {
        ChannelState(Arc::new(ChannelInner {
            session: Mutex::new(None),
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
        }))
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn new_token() -> String {
    let mut bytes = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

fn session_file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    Ok(app_data.join("aurawrite").join(SESSION_FILE))
}

fn write_session_file(info: &ChannelInfo) -> Result<(), String> {
    let file = std::path::Path::new(&info.file);
    if let Some(dir) = file.parent() {
        if !dir.exists() {
            std::fs::create_dir_all(dir).map_err(|e| format!("create dir: {}", e))?;
        }
    }
    let body = serde_json::json!({
        "app": "aurawrite",
        "port": info.port,
        "token": info.token,
        "expiresAt": info.expires_at,
        "pid": std::process::id(),
    });
    // The file is readable by another program on purpose: that is how an outside
    // agent learns the port and the token. A second AuraWrite overwrites its own.
    std::fs::write(file, serde_json::to_string_pretty(&body).unwrap_or_default())
        .map_err(|e| format!("write session file: {}", e))?;
    Ok(())
}

/// Remove a session file left behind by a previous run: its token is dead.
pub fn forget_stale_file(app: &AppHandle) {
    if let Ok(file) = session_file(app) {
        if file.exists() {
            let _ = std::fs::remove_file(file);
        }
    }
}

fn close_session(inner: &ChannelInner) {
    let mut guard = match inner.session.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if let Some(session) = guard.take() {
        session.stop.store(true, Ordering::SeqCst);
        let _ = std::fs::remove_file(std::path::Path::new(&session.info.file));
    }
}

/// Open the channel, or report the one already open while its token is valid.
#[tauri::command]
pub fn channel_start(app: AppHandle, state: State<ChannelState>) -> Result<ChannelInfo, String> {
    let inner = state.0.clone();
    {
        let guard = inner.session.lock().map_err(|_| "channel state poisoned")?;
        if let Some(session) = guard.as_ref() {
            if now_ms() < session.info.expires_at {
                return Ok(session.info.clone());
            }
        }
    }
    close_session(&inner);

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("bind: {}", e))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("nonblocking: {}", e))?;
    let port = listener.local_addr().map_err(|e| format!("local_addr: {}", e))?.port();
    let file = session_file(&app)?;
    let info = ChannelInfo {
        port,
        token: new_token(),
        expires_at: now_ms() + TOKEN_TTL_MS,
        file: file.to_string_lossy().to_string(),
    };
    write_session_file(&info)?;

    let stop = Arc::new(AtomicBool::new(false));
    {
        let mut guard = inner.session.lock().map_err(|_| "channel state poisoned")?;
        *guard = Some(Session {
            info: info.clone(),
            stop: stop.clone(),
        });
    }

    let accepting = inner.clone();
    let token = info.token.clone();
    let expires_at = info.expires_at;
    let app_for_thread = app.clone();
    std::thread::spawn(move || {
        loop {
            if stop.load(Ordering::SeqCst) || now_ms() > expires_at {
                break;
            }
            match listener.accept() {
                Ok((stream, _)) => {
                    let pending = accepting.clone();
                    let token = token.clone();
                    let app = app_for_thread.clone();
                    std::thread::spawn(move || {
                        let _ = serve(stream, &app, &pending, &token, expires_at);
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(ACCEPT_POLL_MS));
                }
                Err(_) => break,
            }
        }
        // The listener goes out of scope here: the port stops answering.
    });

    Ok(info)
}

#[tauri::command]
pub fn channel_stop(state: State<ChannelState>) -> Result<(), String> {
    close_session(&state.0);
    Ok(())
}

/// The channel as it stands, or `null`. An expired session answers `null` and is
/// closed, so the interface never shows a token that no longer works.
#[tauri::command]
pub fn channel_status(state: State<ChannelState>) -> Option<ChannelInfo> {
    let inner = &state.0;
    let expired = {
        let guard = inner.session.lock().ok()?;
        match guard.as_ref() {
            Some(session) => now_ms() >= session.info.expires_at,
            None => return None,
        }
    };
    if expired {
        close_session(inner);
        return None;
    }
    let guard = inner.session.lock().ok()?;
    guard.as_ref().map(|session| session.info.clone())
}

/// The window's answer to one request. Unknown ids (a timeout already answered)
/// are dropped without a word: the caller has been told there is no answer.
#[tauri::command]
pub fn channel_reply(state: State<ChannelState>, id: u64, body: String) {
    let sender = state
        .0
        .pending
        .lock()
        .ok()
        .and_then(|mut map| map.remove(&id));
    if let Some(sender) = sender {
        let _ = sender.send(body);
    }
}

// ============================================================================
// The HTTP side
// ============================================================================

struct Request {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn read_request(stream: &mut TcpStream) -> Result<Request, (u16, String)> {
    let mut buffer: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 4096];
    let mut head_end: Option<usize> = None;
    while head_end.is_none() {
        let read = stream
            .read(&mut chunk)
            .map_err(|_| (400u16, "the request could not be read".to_string()))?;
        if read == 0 {
            return Err((400, "the request ended before its headers".to_string()));
        }
        buffer.extend_from_slice(&chunk[..read]);
        if buffer.len() > MAX_HEAD_BYTES {
            return Err((413, "the request headers are too large".to_string()));
        }
        head_end = find_head_end(&buffer);
    }
    let head_end = head_end.unwrap_or(0);
    let head = String::from_utf8_lossy(&buffer[..head_end]).to_string();
    let mut lines = head.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("").to_string();
    if method.is_empty() || path.is_empty() {
        return Err((400, "the request line is not a request line".to_string()));
    }
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }

    let length: usize = match headers.get("content-length") {
        Some(value) => value
            .parse()
            .map_err(|_| (400u16, "Content-Length is not a number".to_string()))?,
        None => 0,
    };
    if length > MAX_BODY_BYTES {
        return Err((413, "the request body is too large".to_string()));
    }

    let body_start = head_end + 4;
    let mut body = buffer[body_start..].to_vec();
    while body.len() < length {
        let read = stream
            .read(&mut chunk)
            .map_err(|_| (400u16, "the body could not be read".to_string()))?;
        if read == 0 {
            return Err((400, "the body ended before its length".to_string()));
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(length);

    Ok(Request {
        method,
        path,
        headers,
        body,
    })
}

fn find_head_end(buffer: &[u8]) -> Option<usize> {
    buffer.windows(4).position(|w| w == b"\r\n\r\n")
}

fn answer(stream: &mut TcpStream, status: u16, reason: &str, body: &str) {
    // No CORS headers and no cookies: a page in a browser cannot use this door.
    let response = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status,
        reason,
        body.as_bytes().len(),
        body
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn fail(stream: &mut TcpStream, status: u16, reason: &str, message: &str) {
    let body = serde_json::json!({ "ok": false, "error": message }).to_string();
    answer(stream, status, reason, &body);
}

fn serve(
    mut stream: TcpStream,
    app: &AppHandle,
    inner: &Arc<ChannelInner>,
    token: &str,
    expires_at: u64,
) -> Result<(), String> {
    let _ = stream.set_read_timeout(Some(READ_TIMEOUT));

    let request = match read_request(&mut stream) {
        Ok(request) => request,
        Err((status, message)) => {
            fail(&mut stream, status, "Bad Request", &message);
            return Ok(());
        }
    };

    if request.method != "POST" || request.path != "/command" {
        if request.path != "/command" {
            fail(&mut stream, 404, "Not Found", "the channel answers POST /command only");
        } else {
            fail(&mut stream, 405, "Method Not Allowed", "the channel takes POST only");
        }
        return Ok(());
    }

    match request.headers.get("x-aurawrite-token") {
        None => {
            fail(&mut stream, 401, "Unauthorized", "the request carries no X-AuraWrite-Token header");
            return Ok(());
        }
        Some(sent) if sent != token => {
            fail(&mut stream, 401, "Unauthorized", "the token is not this session's token");
            return Ok(());
        }
        Some(_) => {}
    }
    if now_ms() > expires_at {
        fail(&mut stream, 401, "Unauthorized", "the session token has expired: open the channel again");
        return Ok(());
    }

    let parsed: serde_json::Value = match serde_json::from_slice(&request.body) {
        Ok(value) => value,
        Err(_) => {
            fail(&mut stream, 400, "Bad Request", "the body is not JSON: {\"tool\":\"…\",\"arguments\":{…}}");
            return Ok(());
        }
    };
    let tool = parsed
        .get("tool")
        .and_then(|t| t.as_str())
        .unwrap_or("")
        .to_string();
    if !ALLOWED_TOOLS.contains(&tool.as_str()) {
        fail(
            &mut stream,
            if tool.is_empty() { 400 } else { 403 },
            if tool.is_empty() { "Bad Request" } else { "Forbidden" },
            &format!(
                "\"{}\" is not on the channel: it carries {} only.",
                if tool.is_empty() { "no tool" } else { &tool },
                ALLOWED_TOOLS.join(" and ")
            ),
        );
        return Ok(());
    }
    let arguments = parsed
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| serde_json::json!({}));

    let id = inner.next_id.fetch_add(1, Ordering::SeqCst);
    let (sender, receiver) = channel::<String>();
    if let Ok(mut pending) = inner.pending.lock() {
        pending.insert(id, sender);
    }
    let payload = serde_json::json!({ "id": id, "tool": tool, "arguments": arguments });
    if let Err(e) = app.emit("aw:channel-request", payload) {
        if let Ok(mut pending) = inner.pending.lock() {
            pending.remove(&id);
        }
        fail(&mut stream, 503, "Service Unavailable", &format!("the window did not take the request: {}", e));
        return Ok(());
    }

    match receiver.recv_timeout(REPLY_TIMEOUT) {
        Ok(body) => {
            answer(&mut stream, 200, "OK", &body);
        }
        Err(_) => {
            if let Ok(mut pending) = inner.pending.lock() {
                pending.remove(&id);
            }
            fail(&mut stream, 504, "Gateway Timeout", "the window did not answer within 30 seconds");
        }
    }
    Ok(())
}