// resources.rs - Local AI resource management (llama.cpp + nomic-embed GGUF)
//
// Handles download, status, removal, spawn, and Ollama fallback for the
// self-contained embeddings stack. The downloads are performed at runtime
// to a per-OS data directory; nothing is bundled into the installer.
//
// Two separate llama.cpp installations:
// - llama.cpp/        → AI chat server (CPU/CUDA/Vulkan variant chosen by hardware)
// - llama.cpp-embeddings/ → Embeddings server for nomic (always CPU)
// This prevents the AI variant download from overwriting the embeddings runtime.
//
// All assets are pinned to a llama.cpp release (`LLAMACPP_PINNED_VERSION`)
// and nomic-embed-text-v2-moe Q8_0. macOS Intel uses a separate pin because
// upstream no longer publishes x64 macOS builds from December 2026.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};
use tauri::{AppHandle, Emitter, Manager};

/// Create a Command that never shows a console window on Windows.
/// In release builds (MSI installer), the app has no attached console,
/// so any Command::new() for console programs (tasklist, taskkill, where, etc.)
/// would flash a terminal window. This helper adds CREATE_NO_WINDOW on Windows
/// to suppress that.
pub fn silent_command(program: &str) -> Command {
    let cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    let cmd = {
        use std::os::windows::process::CommandExt;
        let mut cmd = cmd;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd
    };
    cmd
}

const LLAMACPP_PINNED_VERSION: &str = "b13521";
const LLAMACPP_PINNED_VERSION_MACOS_X64: &str = "b13171";
const NOMIC_MODEL_FILENAME: &str = "nomic-embed-text-v2-moe.Q8_0.gguf";
const NOMIC_DEFAULT_URL: &str = "https://huggingface.co/nomic-ai/nomic-embed-text-v2-moe-GGUF/resolve/main/nomic-embed-text-v2-moe.Q8_0.gguf";
const NOMIC_LICENSE: &str = "Apache-2.0";
const LLAMACPP_LICENSE: &str = "MIT";
const NOMIC_SHA256_EXPECTED: &str = "6E7A7E594A26985523C18383ABA4AAD39FE6E14F08FFC6AB5B554E1CCDC3CFF";

/// Dedicated port for the built-in embeddings server. Deliberately NOT
/// Ollama's 11434 (chat llama.cpp uses 11435): a port of our own removes any
/// coexistence conflict with an external Ollama install. The embeddings
/// client (embeddings.rs) targets this port by default.
pub const EMBEDDINGS_PORT_DEFAULT: u16 = 11500;

pub fn resources_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir error: {}", e))?;
    let dir = base.join("resources");
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("create resources dir: {}", e))?;
    }
    Ok(dir)
}

fn platform_string() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

fn arch_string() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86_64") {
        "x64"
    } else {
        "unknown"
    }
}

fn default_llamacpp_url() -> String {
    llamacpp_url_for_variant("cpu")
}

fn llamacpp_embeddings_dir(resources: &Path) -> PathBuf {
    resources.join("llama.cpp-embeddings")
}

pub fn llamacpp_ai_dir(resources: &Path) -> PathBuf {
    resources.join("llama.cpp")
}

pub fn llamacpp_ocr_dir(resources: &Path) -> PathBuf {
    resources.join("llama.cpp-ocr")
}

pub fn llamacpp_pinned_version() -> &'static str {
    if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        LLAMACPP_PINNED_VERSION_MACOS_X64
    } else {
        LLAMACPP_PINNED_VERSION
    }
}

fn llamacpp_url_for_variant(variant: &str) -> String {
    let platform = platform_string();
    let arch = arch_string();
    let ver = llamacpp_pinned_version();
    let asset = match (platform, arch, variant) {
        // Windows: CPU, CUDA 12.4, Vulkan
        ("windows", "x64", "cpu") => format!("llama-{}-bin-win-cpu-x64.zip", ver),
        ("windows", "x64", "cuda") => format!("llama-{}-bin-win-cuda-12.4-x64.zip", ver),
        ("windows", "x64", "vulkan") => format!("llama-{}-bin-win-vulkan-x64.zip", ver),
        ("windows", "arm64", "cpu") => format!("llama-{}-bin-win-cpu-arm64.zip", ver),
        // macOS: Metal is included in the standard build
        ("macos", "arm64", _) => format!("llama-{}-bin-macos-arm64.tar.gz", ver),
        ("macos", "x64", _) => format!("llama-{}-bin-macos-x64.tar.gz", ver),
        // Linux: CPU, Vulkan (CUDA is not published as prebuilt for Linux by upstream)
        ("linux", "x64", "cpu") => format!("llama-{}-bin-ubuntu-x64.tar.gz", ver),
        ("linux", "x64", "vulkan") => format!("llama-{}-bin-ubuntu-vulkan-x64.tar.gz", ver),
        ("linux", "arm64", _) => format!("llama-{}-bin-ubuntu-arm64.tar.gz", ver),
        // Fallback
        _ => format!("llama-{}-bin-ubuntu-x64.tar.gz", ver),
    };
    format!(
        "https://github.com/ggml-org/llama.cpp/releases/download/{}/{}",
        ver, asset
    )
}

/// URL for the CUDA runtime DLLs (cudart) that match the CUDA binary.
/// These contain cublas64_12.dll, cudart64_12.dll, etc.
/// Without these, the CUDA binary starts but cannot load models.
fn llamacpp_cudart_url() -> Option<String> {
    if cfg!(target_os = "windows") && cfg!(target_arch = "x86_64") {
        let ver = llamacpp_pinned_version();
        let asset = format!("cudart-llama-bin-win-cuda-12.4-x64.zip");
        Some(format!(
            "https://github.com/ggml-org/llama.cpp/releases/download/{}/{}",
            ver, asset
        ))
    } else {
        None
    }
}

fn is_zip_url(url: &str) -> bool {
    url.to_lowercase().ends_with(".zip")
}

pub fn llamacpp_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "llama-server.exe"
    } else {
        "llama-server"
    }
}

fn file_size(p: &Path) -> u64 {
    fs::metadata(p).map(|m| m.len()).unwrap_or(0)
}

fn verify_sha256(path: &Path, expected: &str) -> bool {
    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(_) => return false,
    };
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let result = format!("{:X}", hasher.finalize());
    result.eq_ignore_ascii_case(expected)
}

fn sha256_string(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Some(format!("{:X}", hasher.finalize()))
}

fn read_runtime_version(dir: &Path) -> Option<String> {
    fs::read_to_string(dir.join("version.txt"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn write_runtime_version(dir: &Path, version: &str) -> Result<(), String> {
    fs::write(dir.join("version.txt"), version)
        .map_err(|e| format!("write runtime version: {}", e))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourceInfo {
    pub present: bool,
    pub path: String,
    pub size_bytes: u64,
    pub version: String,
    pub pinned_version: String,
    pub update_available: bool,
    pub license: String,
    pub download_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourcesStatus {
    pub llamacpp: ResourceInfo,
    pub llamacpp_embeddings: ResourceInfo,
    pub llamacpp_ocr: ResourceInfo,
    pub nomic: ResourceInfo,
    pub ollama_installed: bool,
    pub ollama_path: String,
    pub data_dir: String,
    pub platform: String,
    pub arch: String,
}

/// Presence, binary path, size and installed version of a llama.cpp runtime dir.
fn runtime_presence(dir: &Path) -> (bool, String, u64, String) {
    let bin = find_binary_in_dir(dir, llamacpp_binary_name())
        .ok()
        .filter(|p| p.exists());
    let present = bin.is_some();
    let (path, size) = match &bin {
        Some(p) => (p.to_string_lossy().to_string(), file_size(p)),
        None => (dir.join(llamacpp_binary_name()).to_string_lossy().to_string(), 0),
    };
    let version = if present {
        read_runtime_version(dir).unwrap_or_else(|| "unknown".to_string())
    } else {
        String::new()
    };
    (present, path, size, version)
}

#[tauri::command]
pub fn resources_get_status(app: AppHandle) -> Result<ResourcesStatus, String> {
    let dir = resources_dir(&app)?;

    let ai_pinned = llamacpp_pinned_version().to_string();

    // AI llama.cpp (in llama.cpp/)
    let ai_dir = llamacpp_ai_dir(&dir);
    let (ai_present, ai_path, ai_size, ai_version) = runtime_presence(&ai_dir);
    let ai_update_available = ai_present && ai_version != ai_pinned;

    // Embeddings llama.cpp (in llama.cpp-embeddings/)
    let emb_dir = llamacpp_embeddings_dir(&dir);
    let (emb_present, emb_path, emb_size, emb_version) = runtime_presence(&emb_dir);
    let emb_update_available = emb_present && emb_version != ai_pinned;

    // OCR llama.cpp (in llama.cpp-ocr/)
    let ocr_dir = llamacpp_ocr_dir(&dir);
    let (ocr_present, ocr_path, ocr_size, ocr_version) = runtime_presence(&ocr_dir);
    let ocr_update_available = ocr_present && ocr_version != ai_pinned;

    let model_path = dir.join("nomic").join(NOMIC_MODEL_FILENAME);
    let nomic_present = model_path.exists();

    let ollama_path = find_ollama_binary().unwrap_or_default();
    let ollama_installed = !ollama_path.is_empty();

    Ok(ResourcesStatus {
        llamacpp: ResourceInfo {
            present: ai_present,
            path: ai_path,
            size_bytes: ai_size,
            version: ai_version,
            pinned_version: ai_pinned.clone(),
            update_available: ai_update_available,
            license: LLAMACPP_LICENSE.to_string(),
            download_url: llamacpp_url_for_variant("cpu"),
        },
        llamacpp_embeddings: ResourceInfo {
            present: emb_present,
            path: emb_path,
            size_bytes: emb_size,
            version: emb_version,
            pinned_version: ai_pinned.clone(),
            update_available: emb_update_available,
            license: LLAMACPP_LICENSE.to_string(),
            download_url: default_llamacpp_url(),
        },
        llamacpp_ocr: ResourceInfo {
            present: ocr_present,
            path: ocr_path,
            size_bytes: ocr_size,
            version: ocr_version,
            pinned_version: ai_pinned,
            update_available: ocr_update_available,
            license: LLAMACPP_LICENSE.to_string(),
            download_url: llamacpp_url_for_variant("cpu"),
        },
        nomic: ResourceInfo {
            present: nomic_present,
            path: model_path.to_string_lossy().to_string(),
            size_bytes: if nomic_present { file_size(&model_path) } else { 0 },
            version: "v2-moe".to_string(),
            pinned_version: "v2-moe".to_string(),
            update_available: false,
            license: NOMIC_LICENSE.to_string(),
            download_url: NOMIC_DEFAULT_URL.to_string(),
        },
        ollama_installed,
        ollama_path,
        data_dir: dir.to_string_lossy().to_string(),
        platform: platform_string().to_string(),
        arch: arch_string().to_string(),
    })
}

#[tauri::command]
pub fn resources_verify_nomic(app: AppHandle) -> Result<bool, String> {
    let dir = resources_dir(&app)?;
    let model_path = dir.join("nomic").join(NOMIC_MODEL_FILENAME);
    if !model_path.exists() {
        return Ok(false);
    }
    Ok(verify_sha256(&model_path, NOMIC_SHA256_EXPECTED))
}

#[tauri::command]
pub fn resources_nomic_sha256(app: AppHandle) -> Result<String, String> {
    let dir = resources_dir(&app)?;
    let model_path = dir.join("nomic").join(NOMIC_MODEL_FILENAME);
    if !model_path.exists() {
        return Err("nomic model not downloaded".to_string());
    }
    sha256_string(&model_path).ok_or_else(|| "failed to hash model".to_string())
}

pub(crate) const DOWNLOAD_CANCELLED: &str = "download cancelled";

/// Cancel flags for downloads that are currently streaming, keyed by the
/// download id that also labels the `download-progress` events (e.g. `nomic`,
/// `llamacpp-cuda`, a chat model id). `download_cancel` sets the flag; the
/// stream loop notices it, closes the file and removes the partial file.
static ACTIVE_DOWNLOADS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

fn active_downloads() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    ACTIVE_DOWNLOADS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Handle for one download attempt. Registers the id when created and removes
/// it on drop (only if the map still points at this attempt's flag, so a
/// retry with the same id is not cancelled by a late cleanup).
pub(crate) struct DownloadCancelHandle {
    id: String,
    flag: Arc<AtomicBool>,
}

impl DownloadCancelHandle {
    pub(crate) fn register(id: &str) -> Self {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = active_downloads().lock() {
            map.insert(id.to_string(), flag.clone());
        }
        Self { id: id.to_string(), flag }
    }

    pub(crate) fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::Relaxed)
    }
}

impl Drop for DownloadCancelHandle {
    fn drop(&mut self) {
        if let Ok(mut map) = active_downloads().lock() {
            let same = map
                .get(&self.id)
                .map(|flag| Arc::ptr_eq(flag, &self.flag))
                .unwrap_or(false);
            if same {
                map.remove(&self.id);
            }
        }
    }
}

/// Ask a running download to stop. Returns true if a download with that id is
/// active; the stream loop stops on the next tick and cleans up its partial file.
pub fn request_download_cancel(id: &str) -> bool {
    let flag = active_downloads()
        .lock()
        .ok()
        .and_then(|map| map.get(id).cloned());
    if let Some(flag) = flag {
        flag.store(true, Ordering::Relaxed);
        true
    } else {
        false
    }
}

#[tauri::command]
pub fn download_cancel(id: String) -> bool {
    request_download_cancel(&id)
}

pub async fn download_to_file_async(
    app: &tauri::AppHandle,
    id: &str,
    name: &str,
    url: &str,
    dest: &Path,
) -> Result<u64, String> {
    let cancel = DownloadCancelHandle::register(id);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create dir: {}", e))?;
    }
    let part_file = dest.with_extension(format!(
        "{}.part",
        dest.extension().map_or("".to_string(), |e| e.to_string_lossy().to_string())
    ));
    if part_file.to_string_lossy().ends_with(".part") && !dest.extension().map_or(false, |e| !e.is_empty()) {
        // If dest has no extension, part_file would be just ".part" — fix that
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("http client: {}", e))?;

    // Check for partial download to resume
    let partial_size: u64 = if part_file.exists() {
        fs::metadata(&part_file).map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };

    if partial_size > 0 {
        // Try to resume
        let _ = app.emit(
            "download-progress",
            serde_json::json!({
                "id": id,
                "name": name,
                "phase": "resuming",
                "bytes": partial_size,
                "total": 0,
                "speed_bps": 0,
                "eta_seconds": null,
            }),
        );
        let resp = client
            .get(url)
            .header("Accept-Encoding", "identity")
            .header("Range", format!("bytes={}-", partial_size))
            .send()
            .await
            .map_err(|e| {
                let _ = fs::remove_file(&part_file);
                format!("resume request failed: {}", e)
            })?;
        if cancel.is_cancelled() {
            let _ = fs::remove_file(&part_file);
            return Err(DOWNLOAD_CANCELLED.to_string());
        }

        if resp.status() == reqwest::StatusCode::PARTIAL_CONTENT {
            // Server supports resume — append to existing file
            let f = std::fs::OpenOptions::new()
                .append(true)
                .open(&part_file)
                .map_err(|e| format!("open partial file for append: {}", e))?;
            return download_stream_to_file(
                app, id, name, resp, &part_file, dest,
                partial_size, Some(f), &cancel,
            ).await;
        } else if resp.status().is_success() {
            // Server doesn't support Range — restart from scratch
            let _ = fs::remove_file(&part_file);
            let f = std::fs::File::create(&part_file)
                .map_err(|e| format!("create partial file: {}", e))?;
            return download_stream_to_file(
                app, id, name, resp, &part_file, dest,
                0, Some(f), &cancel,
            ).await;
        } else {
            let _ = fs::remove_file(&part_file);
            let err_payload = serde_json::json!({
                "id": id,
                "name": name,
                "phase": "error",
                "error": format!("HTTP {} for {}", resp.status(), url),
                "bytes": 0,
                "total": 0,
                "speed_bps": 0,
                "eta_seconds": null,
            });
            let _ = app.emit("download-progress", err_payload);
            return Err(format!("HTTP {} for {}", resp.status(), url));
        }
    }

    // No partial file — fresh download
    let _ = app.emit(
        "download-progress",
        serde_json::json!({
            "id": id,
            "name": name,
            "phase": "downloading",
            "bytes": 0,
            "total": 0,
            "speed_bps": 0,
            "eta_seconds": null,
        }),
    );
    let resp = client
        .get(url)
        .header("Accept-Encoding", "identity")
        .send()
        .await
        .map_err(|e| format!("download failed: {}", e))?;
    if cancel.is_cancelled() {
        return Err(DOWNLOAD_CANCELLED.to_string());
    }
    if !resp.status().is_success() {
        let err_payload = serde_json::json!({
            "id": id,
            "name": name,
            "phase": "error",
            "error": format!("HTTP {} for {}", resp.status(), url),
            "bytes": 0,
            "total": 0,
            "speed_bps": 0,
            "eta_seconds": null,
        });
        let _ = app.emit("download-progress", err_payload);
        return Err(format!("HTTP {} for {}", resp.status(), url));
    }

    let f = std::fs::File::create(&part_file)
        .map_err(|e| format!("create partial file: {}", e))?;
    download_stream_to_file(
        app, id, name, resp, &part_file, dest,
        0, Some(f), &cancel,
    ).await
}

async fn download_stream_to_file(
    app: &tauri::AppHandle,
    id: &str,
    name: &str,
    resp: reqwest::Response,
    part_file: &Path,
    dest: &Path,
    resume_from: u64,
    file_handle: Option<std::fs::File>,
    cancel: &DownloadCancelHandle,
) -> Result<u64, String> {
    let total = resume_from + resp.content_length().unwrap_or(0);
    let start = std::time::Instant::now();
    let mut last_emit = std::time::Instant::now();

    let _ = app.emit(
        "download-progress",
        serde_json::json!({
            "id": id,
            "name": name,
            "phase": if resume_from > 0 { "resuming" } else { "downloading" },
            "bytes": resume_from,
            "total": total,
            "speed_bps": 0,
            "eta_seconds": null,
        }),
    );

    let part_size = stream_response_to_file(
        resp,
        part_file,
        dest,
        resume_from,
        file_handle,
        cancel,
        &mut |downloaded, total| {
            if last_emit.elapsed() >= Duration::from_millis(200) {
                let elapsed = start.elapsed().as_secs_f64();
                let effective_downloaded = downloaded - resume_from;
                let speed_bps = if elapsed > 0.0 {
                    (effective_downloaded as f64 / elapsed) as u64
                } else {
                    0
                };
                let eta = if total > downloaded && speed_bps > 0 {
                    ((total - downloaded) as f64 / speed_bps as f64).max(0.0)
                } else {
                    -1.0
                };
                let eta_value = if eta < 0.0 { serde_json::Value::Null } else { serde_json::json!(eta) };
                let _ = app.emit(
                    "download-progress",
                    serde_json::json!({
                        "id": id,
                        "name": name,
                        "phase": if resume_from > 0 { "resuming" } else { "downloading" },
                        "bytes": downloaded,
                        "total": total,
                        "speed_bps": speed_bps,
                        "eta_seconds": eta_value,
                    }),
                );
                last_emit = std::time::Instant::now();
            }
        },
    )
    .await?;

    let _ = app.emit(
        "download-progress",
        serde_json::json!({
            "id": id,
            "name": name,
            "phase": "done",
            "bytes": part_size,
            "total": total,
            "speed_bps": 0,
            "eta_seconds": null,
        }),
    );
    Ok(part_size)
}

async fn stream_response_to_file<F>(
    resp: reqwest::Response,
    part_file: &Path,
    dest: &Path,
    resume_from: u64,
    file_handle: Option<std::fs::File>,
    cancel: &DownloadCancelHandle,
    on_chunk: &mut F,
) -> Result<u64, String>
where
    F: FnMut(u64, u64),
{
    use std::io::Write;
    use futures_util::StreamExt;

    let total = resume_from + resp.content_length().unwrap_or(0);
    let mut f = file_handle.ok_or_else(|| "no file handle".to_string())?;
    let mut downloaded: u64 = resume_from;
    let mut download_error: Option<String> = None;
    let mut stream = resp.bytes_stream();

    loop {
        if cancel.is_cancelled() {
            let _ = f.flush();
            drop(f);
            let _ = fs::remove_file(part_file);
            return Err(DOWNLOAD_CANCELLED.to_string());
        }
        // Wait for the next chunk, polling the cancel flag even while the
        // stream is idle; the 120 s idle timeout resets on each chunk.
        let deadline = tokio::time::Instant::now() + Duration::from_secs(120);
        let mut timed_out = false;
        let chunk = loop {
            if cancel.is_cancelled() {
                let _ = f.flush();
                drop(f);
                let _ = fs::remove_file(part_file);
                return Err(DOWNLOAD_CANCELLED.to_string());
            }
            let now = tokio::time::Instant::now();
            if now >= deadline {
                timed_out = true;
                break None;
            }
            let wait = deadline
                .saturating_duration_since(now)
                .min(Duration::from_millis(200));
            match tokio::time::timeout(wait, stream.next()).await {
                Ok(Some(Ok(c))) => break Some(c),
                Ok(Some(Err(e))) => {
                    download_error = Some(format!("stream error: {}", e));
                    break None;
                }
                Ok(None) => break None,
                Err(_) => continue,
            }
        };
        if timed_out {
            download_error = Some(
                "download timed out (no data received for 120 seconds). \
                 The partial file is kept for resume."
                    .to_string(),
            );
        }
        let chunk = match chunk {
            Some(c) => c,
            None => break,
        };
        if let Err(e) = f.write_all(&chunk) {
            download_error = Some(format!("write error: {}", e));
            break;
        }
        downloaded += chunk.len() as u64;

        // Flush every 1MB to balance disk I/O vs crash safety
        if downloaded % (1024 * 1024) < chunk.len() as u64 {
            let _ = f.flush();
        }

        on_chunk(downloaded, total);
    }

    if cancel.is_cancelled() {
        let _ = f.flush();
        drop(f);
        let _ = fs::remove_file(part_file);
        return Err(DOWNLOAD_CANCELLED.to_string());
    }

    if let Some(err) = download_error {
        // Flush what we have — .part file stays for resume
        let _ = f.flush();
        drop(f);
        return Err(format!("download interrupted: {}", err));
    }

    if let Err(e) = f.flush() {
        drop(f);
        let _ = fs::remove_file(part_file);
        return Err(format!("flush error: {}", e));
    }
    drop(f);

    let part_size = fs::metadata(part_file)
        .map(|m| m.len())
        .unwrap_or(0);
    if part_size == 0 {
        let _ = fs::remove_file(part_file);
        return Err("Download produced an empty file (server returned 0 bytes).".to_string());
    }
    if total > resume_from && part_size < total {
        // Incomplete — .part file kept for resume
        return Err(format!(
            "Incomplete download: got {} bytes, expected {} bytes. The partial file is kept for resume.",
            part_size, total
        ));
    }

    if cancel.is_cancelled() {
        let _ = fs::remove_file(part_file);
        return Err(DOWNLOAD_CANCELLED.to_string());
    }

    // Atomic rename: .part → final destination
    if dest.exists() {
        let _ = fs::remove_file(dest);
    }
    fs::rename(part_file, dest)
        .map_err(|e| format!("rename .part to final: {}", e))?;
    if cancel.is_cancelled() {
        let _ = fs::remove_file(dest);
        return Err(DOWNLOAD_CANCELLED.to_string());
    }

    Ok(part_size)
}


fn extract_zip(zip_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let f = File::open(zip_path).map_err(|e| format!("open zip: {}", e))?;
    let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("read zip: {}", e))?;
    // Extract to a temporary subdirectory first, then atomically move into place.
    // This avoids partial extractions leaving locked files behind (Windows OS error 32)
    // and protects the existing installation from corruption on failure.
    let temp_dir = dest_dir.with_file_name(format!(
        "{}.extract-{}",
        dest_dir.file_name().and_then(|n| n.to_str()).unwrap_or("dest"),
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&temp_dir);
    fs::create_dir_all(&temp_dir).map_err(|e| format!("create temp dir: {}", e))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("zip entry: {}", e))?;
        let name = entry.name().to_string();
        if name.contains("..") {
            continue;
        }
        let outpath = temp_dir.join(&name);
        if entry.is_dir() {
            fs::create_dir_all(&outpath).ok();
        } else {
            if let Some(parent) = outpath.parent() {
                fs::create_dir_all(parent).ok();
            }
            // Retry on Windows sharing violations (OS error 32) — antivirus or
            // another handle may briefly lock a file we just wrote.
            let mut out = None;
            let mut last_err: Option<String> = None;
            for attempt in 0..5 {
                match File::create(&outpath) {
                    Ok(f) => { out = Some(f); break; }
                    Err(e) => {
                        last_err = Some(format!("create {}: {}", outpath.display(), e));
                        std::thread::sleep(Duration::from_millis(150 * (attempt + 1)));
                    }
                }
            }
            let mut out = out.ok_or_else(|| last_err.unwrap_or_else(|| "create failed".to_string()))?;
            io::copy(&mut entry, &mut out).map_err(|e| format!("write: {}", e))?;
        }
    }
    if dest_dir.exists() {
        fs::remove_dir_all(dest_dir).map_err(|e| format!("remove old dest: {}", e))?;
    }
    fs::rename(&temp_dir, dest_dir).map_err(|e| format!("rename temp to dest: {}", e))?;
    Ok(())
}

/// Extract a zip archive into dest_dir WITHOUT clearing it first.
/// Existing files (e.g. the binary extracted by extract_zip) are preserved.
/// Used to merge CUDA runtime DLLs into the same directory as the CUDA binary.
fn extract_zip_into(zip_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let f = File::open(zip_path).map_err(|e| format!("open zip: {}", e))?;
    let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("read zip: {}", e))?;
    fs::create_dir_all(dest_dir).map_err(|e| format!("create dir: {}", e))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("zip entry: {}", e))?;
        let name = entry.name().to_string();
        if name.contains("..") {
            continue;
        }
        let outpath = dest_dir.join(&name);
        if entry.is_dir() {
            fs::create_dir_all(&outpath).ok();
        } else {
            if let Some(parent) = outpath.parent() {
                fs::create_dir_all(parent).ok();
            }
            let mut out = None;
            let mut last_err: Option<String> = None;
            for attempt in 0..5 {
                match File::create(&outpath) {
                    Ok(f) => { out = Some(f); break; }
                    Err(e) => {
                        last_err = Some(format!("create {}: {}", outpath.display(), e));
                        std::thread::sleep(Duration::from_millis(150 * (attempt + 1)));
                    }
                }
            }
            let mut out = out.ok_or_else(|| last_err.unwrap_or_else(|| "create failed".to_string()))?;
            io::copy(&mut entry, &mut out).map_err(|e| format!("write: {}", e))?;
        }
    }
    Ok(())
}

fn extract_tar_gz(tar_gz_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let f = File::open(tar_gz_path).map_err(|e| format!("open tar.gz: {}", e))?;
    let gz = flate2::read::GzDecoder::new(f);
    let mut archive = tar::Archive::new(gz);
    let temp_dir = dest_dir.with_file_name(format!(
        "{}.extract-{}",
        dest_dir.file_name().and_then(|n| n.to_str()).unwrap_or("dest"),
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&temp_dir);
    fs::create_dir_all(&temp_dir).map_err(|e| format!("create temp dir: {}", e))?;
    archive.unpack(&temp_dir).map_err(|e| format!("unpack tar.gz: {}", e))?;
    if dest_dir.exists() {
        fs::remove_dir_all(dest_dir).map_err(|e| format!("remove old dest: {}", e))?;
    }
    fs::rename(&temp_dir, dest_dir).map_err(|e| format!("rename temp to dest: {}", e))?;
    Ok(())
}

pub fn find_binary_in_dir(root: &Path, name: &str) -> Result<std::path::PathBuf, String> {
    if !root.exists() {
        return Err(format!("Root directory does not exist: {}", root.display()));
    }
    let mut stack: Vec<std::path::PathBuf> = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
            } else if path.is_file() {
                if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                    if file_name == name {
                        return Ok(path);
                    }
                }
            }
        }
    }
    Err(format!(
        "Extracted archive but {} not found under {}",
        name,
        root.display()
    ))
}

#[tauri::command]
pub async fn resources_download_llamacpp(app: AppHandle) -> Result<ResourceInfo, String> {
    let dir = resources_dir(&app)?;
    let target_dir = llamacpp_embeddings_dir(&dir);
    let url = default_llamacpp_url();
    let is_zip = is_zip_url(&url);
    let archive_path = if is_zip {
        dir.join("llama.cpp-embeddings.zip")
    } else {
        dir.join("llama.cpp-embeddings.tar.gz")
    };
    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    let _ = fs::create_dir_all(&target_dir);
    download_to_file_async(&app, "llamacpp-embeddings", "llama.cpp (embeddings)", &url, &archive_path)
        .await
        .map_err(|e| format!("download llama.cpp-embeddings: {}", e))?;
    if is_zip {
        extract_zip(&archive_path, &target_dir).map_err(|e| format!("extract llama.cpp-embeddings zip: {}", e))?;
    } else {
        extract_tar_gz(&archive_path, &target_dir).map_err(|e| format!("extract llama.cpp-embeddings tar.gz: {}", e))?;
    }
    let _ = fs::remove_file(&archive_path);
    let bin = find_binary_in_dir(&target_dir, llamacpp_binary_name())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&bin).map_err(|e| e.to_string())?.permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&bin, perms).ok();
    }
    // Write variant metadata
    let meta_path = target_dir.join("variant.txt");
    fs::write(&meta_path, "cpu").map_err(|e| format!("write variant: {}", e))?;
    write_runtime_version(&target_dir, llamacpp_pinned_version())?;
    Ok(ResourceInfo {
        present: true,
        path: bin.to_string_lossy().to_string(),
        size_bytes: file_size(&bin),
        version: llamacpp_pinned_version().to_string(),
        pinned_version: llamacpp_pinned_version().to_string(),
        update_available: false,
        license: LLAMACPP_LICENSE.to_string(),
        download_url: url.to_string(),
    })
}

#[tauri::command]
pub async fn resources_download_llamacpp_variant(
    app: AppHandle,
    variant: String,
) -> Result<ResourceInfo, String> {
    let valid_variants = ["cpu", "cuda", "vulkan"];
    if !valid_variants.contains(&variant.as_str()) {
        return Err(format!(
            "invalid variant '{}', must be one of: cpu, cuda, vulkan",
            variant
        ));
    }
    // On macOS, Metal is always included so variant doesn't matter
    let effective_variant = if cfg!(target_os = "macos") {
        "metal"
    } else {
        &variant
    };

    let dir = resources_dir(&app)?;
    let target_dir = llamacpp_ai_dir(&dir);

    // Skip download if the same variant is already installed and the binary exists
    let meta_path = target_dir.join("variant.txt");
    if target_dir.exists() && meta_path.exists() {
        let installed_variant = fs::read_to_string(&meta_path)
            .unwrap_or_default()
            .trim()
            .to_string();
        if installed_variant == effective_variant {
            if let Ok(bin) = find_binary_in_dir(&target_dir, llamacpp_binary_name()) {
                if bin.exists() && read_runtime_version(&target_dir).as_deref() == Some(llamacpp_pinned_version()) {
                    // Same variant, same version and binary already present — nothing to do
                    return Ok(ResourceInfo {
                        present: true,
                        path: bin.to_string_lossy().to_string(),
                        size_bytes: file_size(&bin),
                        version: llamacpp_pinned_version().to_string(),
                        pinned_version: llamacpp_pinned_version().to_string(),
                        update_available: false,
                        license: LLAMACPP_LICENSE.to_string(),
                        download_url: llamacpp_url_for_variant(&variant),
                    });
                }
            }
        }
    }

    let url = llamacpp_url_for_variant(&variant);
    let is_zip = is_zip_url(&url);
    let archive_path = if is_zip {
        dir.join(format!("llama.cpp-{}.zip", variant))
    } else {
        dir.join(format!("llama.cpp-{}.tar.gz", variant))
    };

    // Remove old variant directory contents first
    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    let _ = fs::create_dir_all(&target_dir);

    let display_name = if variant == "cuda" {
        "llama.cpp (CUDA)".to_string()
    } else if variant == "vulkan" {
        "llama.cpp (Vulkan)".to_string()
    } else if variant == "cpu" {
        "llama.cpp (CPU)".to_string()
    } else {
        format!("llama.cpp ({})", variant)
    };
    let download_id = format!("llamacpp-{}", variant);
    download_to_file_async(&app, &download_id, &display_name, &url, &archive_path)
        .await
        .map_err(|e| format!("download llama.cpp {}: {}", variant, e))?;

    // Extract the binary FIRST (extract_zip clears dest_dir and replaces it)
    if is_zip {
        extract_zip(&archive_path, &target_dir)
            .map_err(|e| format!("extract llama.cpp {} zip: {}", variant, e))?;
    } else {
        extract_tar_gz(&archive_path, &target_dir)
            .map_err(|e| format!("extract llama.cpp {} tar.gz: {}", variant, e))?;
    }
    let _ = fs::remove_file(&archive_path);

    // On Windows with CUDA variant: download CUDA runtime DLLs (cudart) AFTER the binary.
    // extract_zip_into merges the DLLs into target_dir without clearing it.
    // Without these (cublas64_12.dll, cudart64_12.dll, etc.), the CUDA binary
    // starts but cannot initialize CUDA, so models never load into VRAM.
    if variant == "cuda" && cfg!(target_os = "windows") {
        if let Some(cudart_url) = llamacpp_cudart_url() {
            let cudart_archive = dir.join("llama.cpp-cuda-runtime.zip");
            let cudart_id = "llamacpp-cudart".to_string();
            download_to_file_async(&app, &cudart_id, "CUDA Runtime DLLs", &cudart_url, &cudart_archive)
                .await
                .map_err(|e| format!("download CUDA runtime DLLs: {}", e))?;
            extract_zip_into(&cudart_archive, &target_dir)
                .map_err(|e| format!("extract CUDA runtime DLLs: {}", e))?;
            let _ = fs::remove_file(&cudart_archive);
        }
    }

    let bin = find_binary_in_dir(&target_dir, llamacpp_binary_name())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&bin).map_err(|e| e.to_string())?.permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&bin, perms).ok();
    }

    // Write a metadata file with the variant
    let meta_path = target_dir.join("variant.txt");
    fs::write(&meta_path, effective_variant).map_err(|e| format!("write variant: {}", e))?;
    write_runtime_version(&target_dir, llamacpp_pinned_version())?;

    Ok(ResourceInfo {
        present: true,
        path: bin.to_string_lossy().to_string(),
        size_bytes: file_size(&bin),
        version: llamacpp_pinned_version().to_string(),
        pinned_version: llamacpp_pinned_version().to_string(),
        update_available: false,
        license: LLAMACPP_LICENSE.to_string(),
        download_url: url.to_string(),
    })
}

#[tauri::command]
pub fn resources_llamacpp_variant(app: AppHandle) -> Result<String, String> {
    let dir = resources_dir(&app)?;
    let llama_dir = llamacpp_ai_dir(&dir);
    let meta_path = llama_dir.join("variant.txt");
    if meta_path.exists() {
        let variant = fs::read_to_string(&meta_path).unwrap_or_else(|_| "cpu".to_string());
        Ok(variant.trim().to_string())
    } else {
        // Legacy install: assume CPU
        Ok("cpu".to_string())
    }
}

#[tauri::command]
pub fn resources_llamacpp_embeddings_variant(app: AppHandle) -> Result<String, String> {
    let dir = resources_dir(&app)?;
    let emb_dir = llamacpp_embeddings_dir(&dir);
    let meta_path = emb_dir.join("variant.txt");
    if meta_path.exists() {
        let variant = fs::read_to_string(&meta_path).unwrap_or_else(|_| "cpu".to_string());
        Ok(variant.trim().to_string())
    } else {
        Ok("cpu".to_string())
    }
}

#[tauri::command]
pub async fn resources_download_llamacpp_ocr_variant(
    app: AppHandle,
) -> Result<ResourceInfo, String> {
    let gpus = if cfg!(target_os = "windows") {
        detect_gpu_windows()
    } else if cfg!(target_os = "macos") {
        detect_gpu_macos()
    } else {
        detect_gpu_linux()
    };
    let variant = recommended_variant(&gpus);
    if variant == "cpu" {
        return Err("OCR AI requires a GPU. No compatible GPU detected.".to_string());
    }
    let effective_variant = if cfg!(target_os = "macos") {
        "metal".to_string()
    } else {
        variant.clone()
    };

    let dir = resources_dir(&app)?;
    let target_dir = llamacpp_ocr_dir(&dir);

    let meta_path = target_dir.join("variant.txt");
    if target_dir.exists() && meta_path.exists() {
        let installed_variant = fs::read_to_string(&meta_path)
            .unwrap_or_default()
            .trim()
            .to_string();
        if installed_variant == effective_variant {
            if let Ok(bin) = find_binary_in_dir(&target_dir, llamacpp_binary_name()) {
                if bin.exists() && read_runtime_version(&target_dir).as_deref() == Some(llamacpp_pinned_version()) {
                    return Ok(ResourceInfo {
                        present: true,
                        path: bin.to_string_lossy().to_string(),
                        size_bytes: file_size(&bin),
                        version: llamacpp_pinned_version().to_string(),
                        pinned_version: llamacpp_pinned_version().to_string(),
                        update_available: false,
                        license: LLAMACPP_LICENSE.to_string(),
                        download_url: llamacpp_url_for_variant(&variant),
                    });
                }
            }
        }
    }

    let url = llamacpp_url_for_variant(&variant);
    let is_zip = is_zip_url(&url);
    let archive_path = if is_zip {
        dir.join("llama.cpp-ocr.zip")
    } else {
        dir.join("llama.cpp-ocr.tar.gz")
    };

    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    let _ = fs::create_dir_all(&target_dir);

    let display_name = if variant == "cuda" {
        "llama.cpp OCR (CUDA)".to_string()
    } else if variant == "vulkan" {
        "llama.cpp OCR (Vulkan)".to_string()
    } else {
        format!("llama.cpp OCR ({})", variant)
    };
    let download_id = format!("llamacpp-ocr-{}", variant);
    download_to_file_async(&app, &download_id, &display_name, &url, &archive_path)
        .await
        .map_err(|e| format!("download llama.cpp OCR {}: {}", variant, e))?;

    if is_zip {
        extract_zip(&archive_path, &target_dir)
            .map_err(|e| format!("extract llama.cpp OCR {} zip: {}", variant, e))?;
    } else {
        extract_tar_gz(&archive_path, &target_dir)
            .map_err(|e| format!("extract llama.cpp OCR {} tar.gz: {}", variant, e))?;
    }
    let _ = fs::remove_file(&archive_path);

    if variant == "cuda" && cfg!(target_os = "windows") {
        if let Some(cudart_url) = llamacpp_cudart_url() {
            let cudart_archive = dir.join("llama.cpp-ocr-cuda-runtime.zip");
            let cudart_id = "llamacpp-ocr-cudart".to_string();
            download_to_file_async(&app, &cudart_id, "CUDA Runtime DLLs (OCR)", &cudart_url, &cudart_archive)
                .await
                .map_err(|e| format!("download CUDA runtime DLLs for OCR: {}", e))?;
            extract_zip_into(&cudart_archive, &target_dir)
                .map_err(|e| format!("extract CUDA runtime DLLs for OCR: {}", e))?;
            let _ = fs::remove_file(&cudart_archive);
        }
    }

    let bin = find_binary_in_dir(&target_dir, llamacpp_binary_name())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&bin).map_err(|e| e.to_string())?.permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&bin, perms).ok();
    }

    let meta_path = target_dir.join("variant.txt");
    fs::write(&meta_path, effective_variant).map_err(|e| format!("write OCR variant: {}", e))?;
    write_runtime_version(&target_dir, llamacpp_pinned_version())?;

    Ok(ResourceInfo {
        present: true,
        path: bin.to_string_lossy().to_string(),
        size_bytes: file_size(&bin),
        version: llamacpp_pinned_version().to_string(),
        pinned_version: llamacpp_pinned_version().to_string(),
        update_available: false,
        license: LLAMACPP_LICENSE.to_string(),
        download_url: url,
    })
}

#[tauri::command]
pub fn resources_ocr_llamacpp_variant(app: AppHandle) -> Result<String, String> {
    let dir = resources_dir(&app)?;
    let ocr_dir = llamacpp_ocr_dir(&dir);
    let meta_path = ocr_dir.join("variant.txt");
    if meta_path.exists() {
        let variant = fs::read_to_string(&meta_path).unwrap_or_else(|_| "cpu".to_string());
        Ok(variant.trim().to_string())
    } else {
        Ok(String::new())
    }
}

#[tauri::command]
pub async fn resources_download_nomic(app: AppHandle) -> Result<ResourceInfo, String> {
    let dir = resources_dir(&app)?;
    let target_dir = dir.join("nomic");
    let target = target_dir.join(NOMIC_MODEL_FILENAME);
    let url = NOMIC_DEFAULT_URL;
    download_to_file_async(&app, "nomic", "nomic-embed-text-v2-moe", &url, &target)
        .await
        .map_err(|e| format!("download nomic: {}", e))?;
    let _ = app.emit(
        "download-progress",
        serde_json::json!({
            "id": "nomic",
            "name": "nomic-embed-text-v2-moe",
            "phase": "verifying",
            "bytes": 0,
            "total": 0,
            "speed_bps": 0,
            "eta_seconds": null,
        }),
    );
    let _ = app.emit(
        "download-progress",
        serde_json::json!({
            "id": "nomic",
            "name": "nomic-embed-text-v2-moe",
            "phase": "done",
            "bytes": 0,
            "total": 0,
            "speed_bps": 0,
            "eta_seconds": null,
        }),
    );
    Ok(ResourceInfo {
        present: true,
        path: target.to_string_lossy().to_string(),
        size_bytes: file_size(&target),
        version: "v2-moe".to_string(),
        pinned_version: "v2-moe".to_string(),
        update_available: false,
        license: NOMIC_LICENSE.to_string(),
        download_url: url.to_string(),
    })
}

#[tauri::command]
pub fn resources_remove_all(app: AppHandle) -> Result<(), String> {
    let dir = resources_dir(&app)?;
    let ai_dir = llamacpp_ai_dir(&dir);
    let emb_dir = llamacpp_embeddings_dir(&dir);
    let nomic = dir.join("nomic");
    if ai_dir.exists() {
        fs::remove_dir_all(&ai_dir).map_err(|e| format!("remove llama.cpp: {}", e))?;
    }
    if emb_dir.exists() {
        fs::remove_dir_all(&emb_dir).map_err(|e| format!("remove llama.cpp-embeddings: {}", e))?;
    }
    if nomic.exists() {
        fs::remove_dir_all(&nomic).map_err(|e| format!("remove nomic: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn resources_clear_all_user_data(app: AppHandle) -> Result<String, String> {
    let mut cleared: Vec<&str> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    // 1. Remove app_data_dir (models, llama.cpp, logs, resources, embeddings)
    if let Ok(data_dir) = app.path().app_data_dir() {
        if data_dir.exists() {
            match fs::remove_dir_all(&data_dir) {
                Ok(_) => cleared.push("app data (models, llama.cpp, logs)"),
                Err(e) => warnings.push(format!("app data dir: {}", e)),
            }
        }
    }

    // 2. Remove the SQLite database (~/.config/aurawrite/aurawrite.db)
    let db_path = crate::database::get_database_path();
    if db_path.exists() {
        match fs::remove_file(&db_path) {
            Ok(_) => cleared.push("database"),
            Err(e) => warnings.push(format!("database: {}", e)),
        }
    }
    if let Some(parent) = db_path.parent() {
        if parent.exists() && parent.read_dir().map(|mut d| d.next().is_none()).unwrap_or(false) {
            let _ = fs::remove_dir(parent);
        }
    }

    // 3. Remove webview cache (localStorage, wizard dismissed flag)
    //    Best effort: on Windows the webview may lock some files.
    if let Ok(cache_dir) = app.path().app_cache_dir() {
        if cache_dir.exists() {
            match fs::remove_dir_all(&cache_dir) {
                Ok(_) => cleared.push("webview cache (localStorage)"),
                Err(e) => warnings.push(format!("webview cache: {} (restart app to complete)", e)),
            }
        }
    }

    let mut msg = if cleared.is_empty() {
        "Nothing to clear.".to_string()
    } else {
        format!("Cleared: {}.", cleared.join(", "))
    };
    if !warnings.is_empty() {
        msg.push_str(&format!(" Warnings: {}", warnings.join("; ")));
    }
    msg.push_str(" Please restart AuraWrite for changes to take effect.");
    Ok(msg)
}

#[tauri::command]
pub fn resources_remove_llamacpp_ai(app: AppHandle) -> Result<(), String> {
    let dir = resources_dir(&app)?;
    let ai_dir = llamacpp_ai_dir(&dir);
    if ai_dir.exists() {
        fs::remove_dir_all(&ai_dir).map_err(|e| format!("remove llama.cpp: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn resources_remove_llamacpp_embeddings(app: AppHandle) -> Result<(), String> {
    let dir = resources_dir(&app)?;
    let emb_dir = llamacpp_embeddings_dir(&dir);
    if emb_dir.exists() {
        fs::remove_dir_all(&emb_dir).map_err(|e| format!("remove llama.cpp-embeddings: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn resources_remove_nomic(app: AppHandle) -> Result<(), String> {
    let dir = resources_dir(&app)?;
    let nomic = dir.join("nomic");
    if nomic.exists() {
        fs::remove_dir_all(&nomic).map_err(|e| format!("remove nomic: {}", e))?;
    }
    Ok(())
}

fn find_ollama_binary() -> Option<String> {
    let cmd = if cfg!(target_os = "windows") { "ollama.exe" } else { "ollama" };
    let paths = if cfg!(target_os = "windows") {
        vec![
            format!("C:\\Program Files\\Ollama\\{}", cmd),
            format!("C:\\Program Files (x86)\\Ollama\\{}", cmd),
            format!("{}\\AppData\\Local\\Programs\\Ollama\\{}", std::env::var("LOCALAPPDATA").unwrap_or_default(), cmd),
        ]
    } else if cfg!(target_os = "macos") {
        vec![
            format!("/usr/local/bin/{}", cmd),
            format!("/opt/homebrew/bin/{}", cmd),
            format!("{}/.local/bin/{}", std::env::var("HOME").unwrap_or_default(), cmd),
        ]
    } else {
        vec![
            format!("/usr/local/bin/{}", cmd),
            format!("/usr/bin/{}", cmd),
            format!("{}/.local/bin/{}", std::env::var("HOME").unwrap_or_default(), cmd),
        ]
    };
    for p in &paths {
        if Path::new(p).exists() {
            return Some(p.clone());
        }
    }
    if let Ok(out) = silent_command(if cfg!(target_os = "windows") { "where" } else { "which" })
        .arg(cmd)
        .output()
    {
        if out.status.success() {
            if let Ok(s) = String::from_utf8(out.stdout) {
                let trimmed = s.lines().next().unwrap_or("").trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
        }
    }
    None
}

#[tauri::command]
pub fn ollama_check() -> bool {
    find_ollama_binary().is_some()
}

#[tauri::command]
pub fn ollama_pull_model(model: String) -> Result<String, String> {
    let bin = find_ollama_binary().ok_or_else(|| "Ollama binary not found on PATH or in standard install locations".to_string())?;
    let output = silent_command(&bin)
        .arg("pull")
        .arg(&model)
        .output()
        .map_err(|e| format!("spawn ollama failed: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(format!("ollama pull exited with {}: {}", output.status, stderr));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
pub fn ollama_pull_nomic() -> Result<String, String> {
    ollama_pull_model("nomic-embed-text-v2-moe".to_string())
}

#[tauri::command]
pub fn embeddings_check_provider(app: AppHandle) -> Result<String, String> {
    // Returns one of: "llamacpp" | "ollama" | "none"
    if let Ok(dir) = resources_dir(&app) {
        let emb_dir = llamacpp_embeddings_dir(&dir);
        if find_binary_in_dir(&emb_dir, llamacpp_binary_name()).is_ok() {
            return Ok("llamacpp".to_string());
        }
        // Also check AI dir as fallback (legacy installs)
        let ai_dir = llamacpp_ai_dir(&dir);
        if find_binary_in_dir(&ai_dir, llamacpp_binary_name()).is_ok() {
            return Ok("llamacpp".to_string());
        }
    }
    if ollama_check() {
        return Ok("ollama".to_string());
    }
    Ok("none".to_string())
}

// ============================================================================
// Chat Model Download/Management (M8.3)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelInfo {
    pub id: String,
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub mmproj_present: bool,
    pub mmproj_path: Option<String>,
    pub mmproj_size_bytes: Option<u64>,
}

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = resources_dir(app)?;
    let override_file = base.join("models-dir.txt");
    if override_file.exists() {
        if let Ok(custom_path) = fs::read_to_string(&override_file) {
            let trimmed = custom_path.trim().to_string();
            if !trimmed.is_empty() {
                let dir = PathBuf::from(&trimmed);
                if !dir.exists() {
                    fs::create_dir_all(&dir)
                        .map_err(|e| format!("create custom models dir '{}': {}", trimmed, e))?;
                }
                return Ok(dir);
            }
        }
    }
    let dir = base.join("models");
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("create models dir: {}", e))?;
    }
    Ok(dir)
}

#[tauri::command]
pub fn resources_get_models_dir(app: AppHandle) -> Result<String, String> {
    let dir = models_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn resources_set_models_dir(app: AppHandle, path: String) -> Result<String, String> {
    let custom_path = PathBuf::from(&path);
    if !custom_path.exists() {
        fs::create_dir_all(&custom_path)
            .map_err(|e| format!("create directory '{}': {}", path, e))?;
    }
    if !custom_path.is_dir() {
        return Err(format!("'{}' is not a directory", path));
    }
    let base = resources_dir(&app)?;
    let override_file = base.join("models-dir.txt");
    fs::write(&override_file, &path)
        .map_err(|e| format!("write models-dir.txt: {}", e))?;
    let dir = models_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn resources_reset_models_dir(app: AppHandle) -> Result<String, String> {
    let base = resources_dir(&app)?;
    let override_file = base.join("models-dir.txt");
    if override_file.exists() {
        fs::remove_file(&override_file)
            .map_err(|e| format!("remove models-dir.txt: {}", e))?;
    }
    let dir = models_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn resources_download_chat_model(
    app: AppHandle,
    model_id: String,
    url: String,
    filename: String,
    mmproj_url: Option<String>,
    mmproj_filename: Option<String>,
    sha256: Option<String>,
    mmproj_sha256: Option<String>,
) -> Result<ModelInfo, String> {
    let dir = models_dir(&app)?;
    let model_subdir = dir.join(&model_id);
    if !model_subdir.exists() {
        fs::create_dir_all(&model_subdir).map_err(|e| format!("create model dir: {}", e))?;
    }

    let dest = model_subdir.join(&filename);
    download_to_file_async(&app, &model_id, &filename, &url, &dest).await?;
    if let Some(expected) = sha256.as_deref().filter(|s| !s.is_empty()) {
        if !verify_sha256(&dest, expected) {
            let _ = fs::remove_file(&dest);
            return Err(format!(
                "checksum mismatch for {} (expected {})",
                filename, expected
            ));
        }
    }

    let model_path = dest.to_string_lossy().to_string();
    let model_size = file_size(&dest);

    let mut mmproj_present = false;
    let mut mmproj_path_val: Option<String> = None;
    let mut mmproj_size_val: Option<u64> = None;

    if let (Some(mp_url), Some(mp_filename)) = (&mmproj_url, &mmproj_filename) {
        let mp_dest = model_subdir.join(mp_filename);
        match download_to_file_async(&app, &format!("{}-mmproj", model_id), mp_filename, mp_url, &mp_dest).await {
            Ok(_) => {
                let mmproj_ok = match mmproj_sha256.as_deref().filter(|s| !s.is_empty()) {
                    Some(expected) => verify_sha256(&mp_dest, expected),
                    None => true,
                };
                if !mmproj_ok {
                    let _ = fs::remove_file(&mp_dest);
                    eprintln!("[model download] mmproj checksum mismatch for {}: removed", mp_filename);
                } else {
                    mmproj_present = true;
                    mmproj_path_val = Some(mp_dest.to_string_lossy().to_string());
                    mmproj_size_val = Some(file_size(&mp_dest));
                }
            }
            Err(e) => {
                eprintln!("[model download] mmproj download failed for {}: {}", model_id, e);
            }
        }
    }

    Ok(ModelInfo {
        id: model_id,
        filename,
        path: model_path,
        size_bytes: model_size,
        mmproj_present,
        mmproj_path: mmproj_path_val,
        mmproj_size_bytes: mmproj_size_val,
    })
}

#[tauri::command]
pub fn resources_list_chat_models(app: AppHandle) -> Result<Vec<ModelInfo>, String> {
    let dir = models_dir(&app)?;
    let mut models = Vec::new();

    if !dir.exists() {
        return Ok(models);
    }

    let entries = fs::read_dir(&dir).map_err(|e| format!("read models dir: {}", e))?;
    for entry in entries.flatten() {
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let model_id = entry.file_name().to_string_lossy().to_string();
        let model_subdir = entry.path();

        let gguf_files: Vec<PathBuf> = fs::read_dir(&model_subdir)
            .ok()
            .map(|entries| {
                entries
                    .flatten()
                    .filter(|e| {
                        e.path()
                            .extension()
                            .map(|ext| ext == "gguf")
                            .unwrap_or(false)
                    })
                    .map(|e| e.path())
                    .collect()
            })
            .unwrap_or_default();

        if gguf_files.is_empty() {
            continue;
        }

        for gguf in gguf_files {
            let filename = gguf
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let path = gguf.to_string_lossy().to_string();
            let size = file_size(&gguf);

            let mmproj_files: Vec<PathBuf> = fs::read_dir(&model_subdir)
                .ok()
                .map(|entries| {
                    entries
                        .flatten()
                        .filter(|e| {
                            let name = e.file_name().to_string_lossy().to_string();
                            name.starts_with("mmproj") && name.ends_with(".gguf")
                        })
                        .map(|e| e.path())
                        .collect()
                })
                .unwrap_or_default();

            let mmproj_present = !mmproj_files.is_empty();
            let mmproj_path_val = mmproj_files.first().map(|p| p.to_string_lossy().to_string());
            let mmproj_size_val = mmproj_files.first().map(|p| file_size(p));

            models.push(ModelInfo {
                id: model_id.clone(),
                filename,
                path,
                size_bytes: size,
                mmproj_present,
                mmproj_path: mmproj_path_val,
                mmproj_size_bytes: mmproj_size_val,
            });
        }
    }

    Ok(models)
}

#[tauri::command]
pub fn resources_remove_chat_model(app: AppHandle, model_id: String) -> Result<(), String> {
    let dir = models_dir(&app)?;
    let model_subdir = dir.join(&model_id);
    if model_subdir.exists() {
        fs::remove_dir_all(&model_subdir)
            .map_err(|e| format!("remove model {}: {}", model_id, e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn resources_register_local_model(
    app: AppHandle,
    model_id: String,
    file_path: String,
) -> Result<ModelInfo, String> {
    let path = Path::new(&file_path);
    if !path.exists() {
        return Err(format!("file not found: {}", file_path));
    }
    if path.extension().map(|e| e != "gguf").unwrap_or(true) {
        return Err("file must be a .gguf file".to_string());
    }

    let dir = models_dir(&app)?;
    let model_subdir = dir.join(&model_id);
    if !model_subdir.exists() {
        fs::create_dir_all(&model_subdir).map_err(|e| format!("create model dir: {}", e))?;
    }

    let filename = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let size = file_size(path);

    let mmproj_from_dir = path.parent().and_then(|parent| {
        fs::read_dir(parent).ok()?.flatten().find(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            name.starts_with("mmproj") && name.ends_with(".gguf")
        }).map(|e| e.path())
    });

    let mmproj_files: Vec<PathBuf> = fs::read_dir(&model_subdir)
        .ok()
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| {
                    let name = e.file_name().to_string_lossy().to_string();
                    name.starts_with("mmproj") && name.ends_with(".gguf")
                })
                .map(|e| e.path())
                .collect()
        })
        .unwrap_or_default();

    let mmproj_path_val = mmproj_from_dir
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
        .or_else(|| mmproj_files.first().map(|p| p.to_string_lossy().to_string()));
    let mmproj_present = mmproj_path_val.is_some();
    let mmproj_size_val = mmproj_from_dir
        .as_ref()
        .map(|p| file_size(p))
        .or_else(|| mmproj_files.first().map(|p| file_size(p)));

    Ok(ModelInfo {
        id: model_id,
        filename,
        path: file_path,
        size_bytes: size,
        mmproj_present,
        mmproj_path: mmproj_path_val,
        mmproj_size_bytes: mmproj_size_val,
    })
}

#[tauri::command]
pub fn resources_detect_mmproj(file_path: String) -> Result<Option<String>, String> {
    let path = Path::new(&file_path);
    let parent = path.parent().ok_or("no parent directory")?;
    if !parent.exists() {
        return Ok(None);
    }
    for entry in fs::read_dir(parent).map_err(|e| format!("read dir: {}", e))? {
        let entry = entry.map_err(|e| format!("entry: {}", e))?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("mmproj") && name.ends_with(".gguf") {
            return Ok(Some(entry.path().to_string_lossy().to_string()));
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn resources_verify_model(file_path: String) -> Result<bool, String> {
    let path = Path::new(&file_path);
    if !path.exists() {
        return Err(format!("file not found: {}", file_path));
    }
    // Check basic GGUF magic number: "GGUF" at offset 0
    let data = fs::read(path).map_err(|e| format!("read file: {}", e))?;
    if data.len() < 4 {
        return Ok(false);
    }
    let magic = &data[0..4];
    // GGUF magic is 0x46475547 = "GGUF" in little-endian
    Ok(magic == &[0x47, 0x47, 0x55, 0x46])
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuInfo {
    pub vendor: String,
    pub model: String,
    pub vram_bytes: u64,
    pub vram_free_bytes: u64,
    pub backend: String, // "cuda", "vulkan", "metal", "none"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareInfo {
    pub os: String,
    pub arch: String,
    pub ram_total_bytes: u64,
    pub ram_available_bytes: u64,
    pub gpus: Vec<GpuInfo>,
    pub recommended_llamacpp_variant: String, // "cpu", "cuda", "vulkan", "metal"
    pub disk_free_bytes: u64,
    pub disk_total_bytes: u64,
}

fn detect_nvidia_gpu() -> Vec<GpuInfo> {
    let mut gpus = Vec::new();
    let output = match silent_command("nvidia-smi")
        .args([
            "--query-gpu=name,memory.total,memory.free",
            "--format=csv,noheader,nounits",
        ])
        .output()
    {
        Ok(o) => o,
        Err(_) => return gpus,
    };

    if !output.status.success() {
        return gpus;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        let parts: Vec<&str> = line.split(',').collect();
        if parts.len() >= 3 {
            let model = parts[0].trim().to_string();
            let vram_mb: u64 = parts[1].trim().parse().unwrap_or(0);
            let vram_free_mb: u64 = parts[2].trim().parse().unwrap_or(0);
            gpus.push(GpuInfo {
                vendor: "NVIDIA".to_string(),
                model,
                vram_bytes: vram_mb * 1024 * 1024,
                vram_free_bytes: vram_free_mb * 1024 * 1024,
                backend: "cuda".to_string(),
            });
        }
    }
    gpus
}

pub fn detect_gpu_windows() -> Vec<GpuInfo> {
    let mut gpus = detect_nvidia_gpu();
    if !gpus.is_empty() {
        return gpus;
    }

    // Fallback: check for AMD/Intel GPU via WMIC
    if let Ok(output) = silent_command("wmic")
        .args(["path", "win32_VideoController", "get", "name,AdapterRAM"])
        .output()
    {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            for line in stdout.lines().skip(1) {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                let parts: Vec<&str> = line.splitn(2, char::is_whitespace).collect();
                if parts.len() >= 1 {
                    let name = parts[0].trim().to_string();
                    let vram: u64 = parts
                        .get(1)
                        .and_then(|s| s.trim().parse().ok())
                        .unwrap_or(0);
                    let vendor = if name.to_uppercase().contains("NVIDIA") {
                        "NVIDIA".to_string()
                    } else if name.to_uppercase().contains("AMD")
                        || name.to_uppercase().contains("RADEON")
                    {
                        "AMD".to_string()
                    } else if name.to_uppercase().contains("INTEL") {
                        "Intel".to_string()
                    } else {
                        "Unknown".to_string()
                    };
                    let backend = match vendor.as_str() {
                        "NVIDIA" => "cuda",
                        "AMD" | "Intel" => "vulkan",
                        _ => "vulkan",
                    };
                    gpus.push(GpuInfo {
                        vendor,
                        model: name,
                        vram_bytes: vram,
                        vram_free_bytes: 0,
                        backend: backend.to_string(),
                    });
                }
            }
        }
    }

    gpus
}

pub fn detect_gpu_macos() -> Vec<GpuInfo> {
    let mut gpus = Vec::new();
    if let Ok(output) = silent_command("system_profiler")
        .args(["SPDisplaysDataType", "-json"])
        .output()
    {
        if output.status.success() {
            if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&output.stdout) {
                if let Some(arr) = json.as_array() {
                    for item in arr {
                        if let Some(displays) = item
                            .get("SPDisplaysDataType")
                            .and_then(|v| v.as_array())
                        {
                            for gpu in displays {
                                let model = gpu
                                    .get("_name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("Apple GPU")
                                    .to_string();
                                let vram_str = gpu
                                    .get("spdisplays_vram")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("0");
                                let vram_bytes = parse_vram_string(vram_str);
                                gpus.push(GpuInfo {
                                    vendor: "Apple".to_string(),
                                    model,
                                    vram_bytes,
                                    vram_free_bytes: 0,
                                    backend: "metal".to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    if gpus.is_empty() {
        gpus.push(GpuInfo {
            vendor: "Apple".to_string(),
            model: "Apple Silicon".to_string(),
            vram_bytes: 0,
            vram_free_bytes: 0,
            backend: "metal".to_string(),
        });
    }

    gpus
}

pub fn detect_gpu_linux() -> Vec<GpuInfo> {
    let mut gpus = detect_nvidia_gpu();
    if !gpus.is_empty() {
        return gpus;
    }

    // Check for AMD/Intel via lspci
    if let Ok(output) = silent_command("lspci").output() {
        if output.status.success() {
            let stdout = String::from_utf8_lossy(&output.stdout);
            for line in stdout.lines() {
                let line_lower = line.to_lowercase();
                if line_lower.contains("vga") || line_lower.contains("3d") || line_lower.contains("display") {
                    let name = line
                        .split(':')
                        .last()
                        .unwrap_or("")
                        .trim()
                        .to_string();
                    if name.is_empty() {
                        continue;
                    }
                    let vendor = if line_lower.contains("nvidia") {
                        "NVIDIA".to_string()
                    } else if line_lower.contains("amd") || line_lower.contains("radeon") || line_lower.contains("advanced micro devices") {
                        "AMD".to_string()
                    } else if line_lower.contains("intel") {
                        "Intel".to_string()
                    } else {
                        "Unknown".to_string()
                    };
                    let backend = match vendor.as_str() {
                        "NVIDIA" => "cuda",
                        _ => "vulkan",
                    };
                    gpus.push(GpuInfo {
                        vendor,
                        model: name,
                        vram_bytes: 0,
                        vram_free_bytes: 0,
                        backend: backend.to_string(),
                    });
                }
            }
        }
    }

    gpus
}

fn parse_vram_string(s: &str) -> u64 {
    let s = s.to_lowercase().replace(',', "");
    let num: u64 = s
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect::<String>()
        .parse()
        .unwrap_or(0);
    if s.contains("gb") {
        num * 1024 * 1024 * 1024
    } else if s.contains("mb") {
        num * 1024 * 1024
    } else {
        num
    }
}

pub fn recommended_variant(gpus: &[GpuInfo]) -> String {
    if cfg!(target_os = "macos") {
        return "metal".to_string();
    }
    // On Linux, upstream llama.cpp does not publish CUDA prebuilt binaries;
    // use Vulkan (works on NVIDIA via the proprietary driver).
    // detect_nvidia_gpu() and detect_gpu_linux() both set backend "cuda" for
    // NVIDIA GPUs, so we must treat "cuda" as "vulkan" here.
    if cfg!(target_os = "linux") {
        for gpu in gpus {
            if gpu.backend == "vulkan" || gpu.backend == "cuda" {
                return "vulkan".to_string();
            }
        }
        return "cpu".to_string();
    }
    // Windows: check that we actually have CUDA-capable hardware with a driver.
    // detect_nvidia_gpu() sets backend "cuda" when nvidia-smi works, which means
    // the driver is installed. If nvidia-smi fails, it falls through to WMIC
    // which may also set "cuda" without a working driver — so we additionally
    // verify the driver is present below.
    for gpu in gpus {
        match gpu.backend.as_str() {
            "cuda" => {
                if nvidia_driver_usable() {
                    return "cuda".to_string();
                }
                // Driver missing or too old — try Vulkan, then CPU
                return "vulkan".to_string();
            }
            "vulkan" => return "vulkan".to_string(),
            "metal" => return "metal".to_string(),
            _ => {}
        }
    }
    "cpu".to_string()
}

/// Check that the NVIDIA driver is installed and recent enough for CUDA 12.4.
/// CUDA 12.4 requires Windows driver >= 552.22.
fn nvidia_driver_usable() -> bool {
    if cfg!(target_os = "windows") {
        if let Ok(output) = silent_command("nvidia-smi")
            .args(["--query-gpu=driver_version", "--format=csv,noheader,nounits"])
            .output()
        {
            if !output.status.success() {
                return false;
            }
            let stdout = String::from_utf8_lossy(&output.stdout);
            let version_str = stdout.lines().next().unwrap_or("").trim();
            let parts: Vec<&str> = version_str.split('.').collect();
            if parts.len() >= 2 {
                let major: u32 = parts[0].parse().unwrap_or(0);
                let minor: u32 = parts[1].parse().unwrap_or(0);
                let combined = major * 100 + minor;
                // CUDA 12.4 needs driver >= 552.22
                return combined >= 55222;
            }
            return false;
        }
        return false;
    }
    true
}

#[tauri::command]
pub async fn resources_detect_hardware(app: AppHandle) -> Result<HardwareInfo, String> {
    tokio::task::spawn_blocking(move || {
        let mut sys = System::new_all();
        sys.refresh_all();

        let os = platform_string().to_string();
        let arch = arch_string().to_string();

        let ram_total_bytes = sys.total_memory();
        let ram_available_bytes = sys.available_memory();

        let gpus = if cfg!(target_os = "windows") {
            detect_gpu_windows()
        } else if cfg!(target_os = "macos") {
            detect_gpu_macos()
        } else {
            detect_gpu_linux()
        };

        let recommended_llamacpp_variant = recommended_variant(&gpus);

        let resources_dir = resources_dir(&app)?;
        let (disk_free, disk_total) = get_disk_space(&resources_dir);

        Ok(HardwareInfo {
            os,
            arch,
            ram_total_bytes,
            ram_available_bytes,
            gpus,
            recommended_llamacpp_variant,
            disk_free_bytes: disk_free,
            disk_total_bytes: disk_total,
        })
    }).await.map_err(|e| format!("join error: {}", e))?
}

fn get_disk_space(path: &Path) -> (u64, u64) {
    let disks = Disks::new_with_refreshed_list();
    for disk in &disks {
        if path.starts_with(disk.mount_point()) {
            return (disk.available_space(), disk.total_space());
        }
    }
    (0, 0)
}

// ============================================================================
// Llama Server Lifecycle (M8.6)
// ============================================================================

/// Pick the best Vulkan device for llama.cpp by running `--list-devices` once.
/// Caches the result in `<llama_dir>/vulkan-device.txt` so we don't re-run on
/// every spawn. Prefers NVIDIA discrete GPUs, then the device with the most
/// free VRAM. Returns None if detection fails (llama.cpp will use its default).
pub fn pick_best_vulkan_device(llama_dir: &Path, binary: &Path) -> Option<String> {
    let cache_path = llama_dir.join("vulkan-device.txt");
    if let Ok(cached) = fs::read_to_string(&cache_path) {
        let cached = cached.trim().to_string();
        if !cached.is_empty() {
            return Some(cached);
        }
    }

    // Run `llama-server --list-devices` on a separate thread with a timeout.
    // This is a diagnostic flag that enumerates devices and exits; it should
    // complete in under a second, but we cap at 10s for safety.
    let (tx, rx) = std::sync::mpsc::channel();
    let binary = binary.to_path_buf();
    std::thread::spawn(move || {
        let mut cmd = silent_command(&binary.to_string_lossy());
        cmd.arg("--list-devices");
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let _ = tx.send(cmd.output());
    });

    let output = match rx.recv_timeout(Duration::from_secs(10)) {
        Ok(Ok(o)) if o.status.success() => o,
        _ => return None,
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{}\n{}", stdout, stderr);

    // Best candidate: (device_id, vram_mib, is_nvidia)
    let mut best: Option<(String, u64, bool)> = None;
    for line in combined.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_lowercase();
        let Some(vulkan_idx) = lower.find("vulkan") else { continue };
        // Extract device id token: "Vulkan0", "Vulkan1", etc.
        let rest = &trimmed[vulkan_idx..];
        let id_end = rest
            .find(|c: char| c == ':' || c.is_whitespace())
            .unwrap_or(rest.len());
        let dev_id = rest[..id_end].trim();
        if !dev_id.starts_with("Vulkan") {
            continue;
        }
        let is_nvidia = lower.contains("nvidia")
            || lower.contains("gtx")
            || lower.contains("rtx")
            || lower.contains("geforce")
            || lower.contains("quadro");
        let vram_mib = extract_mib(trimmed);
        let better = match &best {
            None => true,
            Some((_, bv, bn)) => {
                if is_nvidia && !bn {
                    true
                } else if is_nvidia == *bn {
                    vram_mib > *bv
                } else {
                    false
                }
            }
        };
        if better {
            best = Some((dev_id.to_string(), vram_mib, is_nvidia));
        }
    }

    if let Some((dev_id, _, _)) = &best {
        let _ = fs::write(&cache_path, dev_id);
        return Some(dev_id.clone());
    }
    None
}

/// Extract a VRAM size in MiB from a device line like "... (5492 MiB free)".
fn extract_mib(line: &str) -> u64 {
    let lower = line.to_lowercase();
    let Some(idx) = lower.find("mib") else { return 0 };
    let before = &line[..idx];
    let digits: String = before
        .chars()
        .rev()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    digits.parse::<u64>().unwrap_or(0)
}

static LLAMA_SERVER: OnceLock<Mutex<Option<LlamaServerState>>> = OnceLock::new();
static LLAMA_EMBEDDINGS_SERVER: OnceLock<Mutex<Option<LlamaServerState>>> = OnceLock::new();

pub struct LlamaServerState {
    pub pid: u32,
    pub port: u16,
    pub model_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlamaServerStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub port: Option<u16>,
    pub model_path: Option<String>,
}

#[tauri::command]
pub async fn llamacpp_spawn_server(
    app: AppHandle,
    model_path: String,
    port: u16,
    ctx_size: Option<u32>,
    ngl: Option<String>,       // "auto", "all", or a number
    flash_attn: Option<String>, // "on", "off", "auto"
    cache_type_k: Option<String>, // "f16", "q8_0", "q4_0", etc.
    cache_type_v: Option<String>,
    threads: Option<u32>,
    mmproj_path: Option<String>,
    no_mmproj_offload: Option<bool>,
    fit_target: Option<u32>,
) -> Result<LlamaServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        // Check if already running
        let server_state = LLAMA_SERVER.get_or_init(|| Mutex::new(None));
        let mut state = server_state.lock().map_err(|e| format!("lock error: {}", e))?;

        if let Some(ref existing) = *state {
            if is_process_alive(existing.pid) {
                return Ok(LlamaServerStatus {
                    running: true,
                    pid: Some(existing.pid),
                    port: Some(existing.port),
                    model_path: Some(existing.model_path.clone()),
                });
            }
        }

        // Kill any orphaned llama-server before starting a new one
        #[cfg(target_os = "windows")]
        {
            let _ = silent_command("taskkill")
                .args(["/F", "/IM", "llama-server.exe", "/T"])
                .output();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = Command::new("pkill")
                .args(["-9", "-f", "llama-server"])
                .output();
        }
        std::thread::sleep(std::time::Duration::from_millis(500));

        let dir = resources_dir(&app)?;
        let llama_dir = llamacpp_ai_dir(&dir);
        let binary = find_binary_in_dir(&llama_dir, llamacpp_binary_name())
            .map_err(|e| format!("llama-server binary not found: {}", e))?;

        // Pre-start verification: if the installed variant is CUDA on Windows,
        // verify that the CUDA runtime DLLs are present. Without them, the
        // server starts but cannot load models into VRAM (silent failure).
        #[cfg(target_os = "windows")]
        {
            let meta_path = llama_dir.join("variant.txt");
            if meta_path.exists() {
                let installed_variant = fs::read_to_string(&meta_path)
                    .unwrap_or_default()
                    .trim()
                    .to_string();
                if installed_variant == "cuda" {
                    let dll_path = llama_dir.join("cublas64_12.dll");
                    let cudart_path = llama_dir.join("cudart64_12.dll");
                    if !dll_path.exists() || !cudart_path.exists() {
                        return Err(format!(
                            "CUDA runtime DLLs missing (expected cublas64_12.dll and cudart64_12.dll in {}). \
                             Reinstall the CUDA variant from Preferences > Local Models, or switch to Vulkan/CPU.",
                            llama_dir.display()
                        ));
                    }
                }
            }
        }

        if !Path::new(&model_path).exists() {
            return Err(format!("model file not found: {}", model_path));
        }

        let mut cmd = Command::new(&binary);
        cmd.arg("--model").arg(&model_path);
        cmd.arg("--port").arg(port.to_string());
        cmd.arg("--host").arg("127.0.0.1");

        if let Some(ctx) = ctx_size {
            cmd.arg("--ctx-size").arg(ctx.to_string());
        }

        match ngl.as_deref() {
            Some("all") => { cmd.arg("--n-gpu-layers").arg("99"); }
            Some("auto") | None => { cmd.arg("--n-gpu-layers").arg("auto"); }
            Some(n) => { cmd.arg("--n-gpu-layers").arg(n); }
        }

        if let Some(fa) = flash_attn.as_deref() {
            cmd.arg("--flash-attn").arg(fa);
        } else {
            cmd.arg("--flash-attn").arg("auto");
        }

        if let Some(ctk) = cache_type_k.as_deref() {
            cmd.arg("--cache-type-k").arg(ctk);
        }
        if let Some(ctv) = cache_type_v.as_deref() {
            cmd.arg("--cache-type-v").arg(ctv);
        }

        if let Some(t) = threads {
            cmd.arg("--threads").arg(t.to_string());
        }

        if let Some(mmp) = mmproj_path.as_deref() {
            cmd.arg("--mmproj").arg(mmp);
        }

        // Read installed variant to drive device selection
        let meta_path = llama_dir.join("variant.txt");
        let installed_variant = if meta_path.exists() {
            fs::read_to_string(&meta_path)
                .unwrap_or_default()
                .trim()
                .to_string()
        } else {
            String::new()
        };

        // -fit off: only for Vulkan. On old NVIDIA drivers (e.g. 546.33 Pascal),
        // the Vulkan fitting logic computes 0 GPU layers and falls back to CPU.
        // On CUDA with recent drivers, fitting works correctly and should stay
        // enabled — disabling it on CUDA caused suboptimal VRAM/RAM split.
        if installed_variant == "vulkan" {
            cmd.arg("-fit").arg("off");
        }

        // --device selection for Vulkan: with multiple Vulkan devices (e.g. Intel
        // iGPU + NVIDIA dGPU on Surface Book 2), llama.cpp picks the first one
        // which is often the weak iGPU. We detect the best device once and cache
        // it in <llama_dir>/vulkan-device.txt.
        if installed_variant == "vulkan" {
            if let Some(dev) = pick_best_vulkan_device(&llama_dir, &binary) {
                cmd.arg("--device").arg(&dev);
            }
        }

        // --fit-target: VRAM margin to keep free (MiB). Only meaningful when
        // fitting is enabled (i.e. NOT Vulkan where we force -fit off). Lower
        // values = more VRAM for the model (faster). Default 1024 MiB.
        if installed_variant != "vulkan" {
            if let Some(ft) = fit_target {
                cmd.arg("--fit-target").arg(ft.to_string());
            }
        }

        // --no-mmproj-offload: keep the vision projector on CPU to avoid
        // exhausting VRAM on large models. Useful for 12B+ models on 6-8 GB GPUs.
        if no_mmproj_offload.unwrap_or(false) && mmproj_path.is_some() {
            cmd.arg("--no-mmproj-offload");
        }

        // Production settings for a desktop app
        cmd.arg("--parallel").arg("1");
        cmd.arg("--cont-batching");
        cmd.arg("--cache-prompt");

        // Redirect stdout/stderr to log file
        let log_path = dir.join("llama-server.log");
        let log_file = std::fs::File::create(&log_path)
            .map_err(|e| format!("create log file: {}", e))?;
        cmd.stdout(log_file.try_clone().map_err(|e| format!("clone stdout: {}", e))?);
        cmd.stderr(log_file);

        // On Windows, suppress the console window
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        let child = cmd.spawn().map_err(|e| format!("spawn llama-server: {}", e))?;
        let pid = child.id();

        *state = Some(LlamaServerState {
            pid,
            port,
            model_path: model_path.clone(),
        });

        Ok(LlamaServerStatus {
            running: true,
            pid: Some(pid),
        port: Some(port),
        model_path: Some(model_path),
    })
    })
    .await.map_err(|e| format!("join error: {}", e))?
}

#[tauri::command]
pub async fn llamacpp_stop_server() -> Result<LlamaServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        let server_state = LLAMA_SERVER.get_or_init(|| Mutex::new(None));
        let mut state = server_state.lock().map_err(|e| format!("lock error: {}", e))?;

        // Kill ALL llama-server instances immediately (catches orphans too)
        #[cfg(target_os = "windows")]
        {
            let _ = silent_command("taskkill")
                .args(["/F", "/IM", "llama-server.exe", "/T"])
                .output();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = Command::new("pkill")
                .args(["-9", "-f", "llama-server"])
                .output();
        }

        *state = None;
        Ok(LlamaServerStatus {
            running: false,
            pid: None,
            port: None,
            model_path: None,
        })
    })
    .await.map_err(|e| format!("join error: {}", e))?
}

#[tauri::command]
pub async fn llamacpp_server_status() -> Result<LlamaServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        let server_state = LLAMA_SERVER.get_or_init(|| Mutex::new(None));
        let state = server_state.lock().map_err(|e| format!("lock error: {}", e))?;

        match state.as_ref() {
            Some(existing) => {
                let alive = is_process_alive(existing.pid);
                Ok(LlamaServerStatus {
                    running: alive,
                    pid: if alive { Some(existing.pid) } else { None },
                    port: if alive { Some(existing.port) } else { None },
                    model_path: if alive { Some(existing.model_path.clone()) } else { None },
                })
            }
            None => Ok(LlamaServerStatus {
                running: false,
                pid: None,
                port: None,
                model_path: None,
            }),
        }
    }).await.map_err(|e| format!("join error: {}", e))?
}

#[tauri::command]
pub async fn llamacpp_spawn_embeddings_server(
    app: AppHandle,
    model_path: Option<String>,
    port: Option<u16>,
    threads: Option<u32>,
) -> Result<LlamaServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        let server_state = LLAMA_EMBEDDINGS_SERVER.get_or_init(|| Mutex::new(None));
        let mut state = server_state.lock().map_err(|e| format!("lock error: {}", e))?;

        if let Some(ref existing) = *state {
            if is_process_alive(existing.pid) {
                return Ok(LlamaServerStatus {
                    running: true,
                    pid: Some(existing.pid),
                    port: Some(existing.port),
                    model_path: Some(existing.model_path.clone()),
                });
            }
        }

        let dir = resources_dir(&app)?;
        let emb_dir = llamacpp_embeddings_dir(&dir);
        let binary = find_binary_in_dir(&emb_dir, llamacpp_binary_name())
            .map_err(|e| format!("llama-server binary not found in embeddings dir: {}", e))?;

        let resolved_model_path = match model_path {
            Some(p) => std::path::PathBuf::from(p),
            None => dir.join("nomic").join(NOMIC_MODEL_FILENAME),
        };
        if !resolved_model_path.exists() {
            return Err(format!(
                "nomic model not found at {} — download it from Preferences > Embeddings",
                resolved_model_path.display()
            ));
        }

        let actual_port = port.unwrap_or(EMBEDDINGS_PORT_DEFAULT);

        // Orphan-awareness without indiscriminate killing: if something is
        // already listening on our dedicated port, adopt it instead of
        // spawning a second instance (we can never kill another app's
        // process by name — that once risked taking down the chat server).
        if std::net::TcpStream::connect_timeout(
            &std::net::SocketAddr::from(([127, 0, 0, 1], actual_port)),
            std::time::Duration::from_millis(300),
        )
        .is_ok()
        {
            *state = Some(LlamaServerState {
                pid: 0,
                port: actual_port,
                model_path: resolved_model_path.display().to_string(),
            });
            return Ok(LlamaServerStatus {
                running: true,
                pid: None,
                port: Some(actual_port),
                model_path: Some(resolved_model_path.display().to_string()),
            });
        }

        let mut cmd = Command::new(&binary);
        cmd.arg("--model").arg(&resolved_model_path);
        cmd.arg("--port").arg(actual_port.to_string());
        cmd.arg("--host").arg("127.0.0.1");
        cmd.arg("--embedding");
        cmd.arg("--n-gpu-layers").arg("0"); // Always CPU for embeddings
        cmd.arg("--ctx-size").arg("8192");
        cmd.arg("--parallel").arg("1");

        if let Some(t) = threads {
            cmd.arg("--threads").arg(t.to_string());
        }

        // Redirect stdout/stderr to log file
        let log_path = dir.join("llama-embeddings-server.log");
        let log_file = std::fs::File::create(&log_path)
            .map_err(|e| format!("create embeddings log file: {}", e))?;
        cmd.stdout(log_file.try_clone().map_err(|e| format!("clone stdout: {}", e))?);
        cmd.stderr(log_file);

        // On Windows, suppress the console window
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        let child = cmd.spawn().map_err(|e| format!("spawn embeddings llama-server: {}", e))?;
        let pid = child.id();

        *state = Some(LlamaServerState {
            pid,
            port: actual_port,
            model_path: resolved_model_path.display().to_string(),
        });

        Ok(LlamaServerStatus {
            running: true,
            pid: Some(pid),
            port: Some(actual_port),
            model_path: Some(resolved_model_path.display().to_string()),
        })
    }).await.map_err(|e| format!("join error: {}", e))?
}

#[tauri::command]
pub async fn llamacpp_stop_embeddings_server() -> Result<LlamaServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        let server_state = LLAMA_EMBEDDINGS_SERVER.get_or_init(|| Mutex::new(None));
        let mut state = server_state.lock().map_err(|e| format!("lock error: {}", e))?;

        // Kill ONLY the instance we spawned (by PID). Never kill other
        // llama-server processes by name: the chat local models use the same
        // executable and must not be touched.
        if let Some(existing) = state.take() {
            if existing.pid != 0 && is_process_alive(existing.pid) {
                kill_pid(existing.pid);
            }
        }

        Ok(LlamaServerStatus {
            running: false,
            pid: None,
            port: None,
            model_path: None,
        })
    })
    .await.map_err(|e| format!("join error: {}", e))?
}

#[tauri::command]
pub async fn llamacpp_embeddings_server_status() -> Result<LlamaServerStatus, String> {
    tokio::task::spawn_blocking(move || {
        let server_state = LLAMA_EMBEDDINGS_SERVER.get_or_init(|| Mutex::new(None));
        let state = server_state.lock().map_err(|e| format!("lock error: {}", e))?;

        match state.as_ref() {
            Some(existing) => {
                let alive = is_process_alive(existing.pid);
                Ok(LlamaServerStatus {
                    running: alive,
                    pid: if alive { Some(existing.pid) } else { None },
                    port: if alive { Some(existing.port) } else { None },
                    model_path: if alive { Some(existing.model_path.clone()) } else { None },
                })
            }
            None => Ok(LlamaServerStatus {
                running: false,
                pid: None,
                port: None,
                model_path: None,
            }),
        }
    })
    .await.map_err(|e| format!("join error: {}", e))?
}

pub fn is_process_alive(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    {
        let result = silent_command("tasklist")
            .args(["/FI", &format!("PID eq {}", pid), "/NH"])
            .output();
        match result {
            Ok(output) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                stdout.contains(&pid.to_string())
            }
            Err(_) => false,
        }
    }
    #[cfg(target_os = "macos")]
    {
        let result = silent_command("kill")
            .args(["-0", &pid.to_string()])
            .output();
        match result {
            Ok(output) => output.status.success(),
            Err(_) => false,
        }
    }
    #[cfg(target_os = "linux")]
    {
        // Check if /proc/<pid> exists
        std::path::Path::new(&format!("/proc/{}", pid)).exists()
    }
}

/// Kill a specific process we own, by PID. Cross-platform, targeted:
/// never used with a process-name pattern.
fn kill_pid(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        let _ = silent_command("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("kill").args(["-9", &pid.to_string()]).output();
    }
}

#[cfg(test)]
mod download_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::thread;

    struct TestServer {
        url: String,
        sent: Arc<AtomicUsize>,
        stop: Arc<AtomicBool>,
        handle: Option<thread::JoinHandle<()>>,
    }

    impl TestServer {
        fn serve(total_bytes: usize, chunk: usize, delay_ms: u64) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let sent = Arc::new(AtomicUsize::new(0));
            let stop = Arc::new(AtomicBool::new(false));
            let sent_server = sent.clone();
            let stop_server = stop.clone();
            let handle = thread::spawn(move || {
                let Ok((mut socket, _)) = listener.accept() else {
                    return;
                };
                socket
                    .set_write_timeout(Some(Duration::from_millis(500)))
                    .ok();
                socket
                    .set_read_timeout(Some(Duration::from_millis(500)))
                    .ok();
                let mut request = Vec::new();
                let mut buf = [0u8; 1024];
                while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                    match socket.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => request.extend_from_slice(&buf[..n]),
                        Err(_) => break,
                    }
                }
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    total_bytes
                );
                if socket.write_all(header.as_bytes()).is_err() {
                    return;
                }
                let payload = vec![b'x'; chunk];
                let mut written = 0usize;
                while written < total_bytes && !stop_server.load(Ordering::Relaxed) {
                    let n = chunk.min(total_bytes - written);
                    if socket.write_all(&payload[..n]).is_err() {
                        break;
                    }
                    written += n;
                    sent_server.store(written, Ordering::Relaxed);
                    if delay_ms > 0 {
                        thread::sleep(Duration::from_millis(delay_ms));
                    }
                }
            });
            Self {
                url: format!("http://{}/file.bin", addr),
                sent,
                stop,
                handle: Some(handle),
            }
        }

        fn sent(&self) -> usize {
            self.sent.load(Ordering::Relaxed)
        }

        fn stop_and_join(mut self) {
            self.stop.store(true, Ordering::Relaxed);
            if let Some(handle) = self.handle.take() {
                let _ = handle.join();
            }
        }
    }

    fn unique_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aurawrite-download-test-{}-{}-{}",
            name,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn block_on<F: std::future::Future>(future: F) -> F::Output {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .unwrap()
            .block_on(future)
    }

    #[test]
    fn cancel_registry_marks_only_the_active_attempt() {
        let handle = DownloadCancelHandle::register("test-registry-a");
        assert!(!handle.is_cancelled());
        assert!(request_download_cancel("test-registry-a"));
        assert!(handle.is_cancelled());
        assert!(!request_download_cancel("test-registry-unknown"));
        drop(handle);
        assert!(!request_download_cancel("test-registry-a"));

        let fresh = DownloadCancelHandle::register("test-registry-a");
        assert!(!fresh.is_cancelled());
        assert!(!request_download_cancel("test-registry-b"));
        assert!(download_cancel("test-registry-a".to_string()));
        assert!(fresh.is_cancelled());
    }

    #[test]
    fn stream_download_completes_and_renames_part() {
        let server = TestServer::serve(64 * 1024, 16 * 1024, 0);
        let dir = unique_dir("complete");
        let dest = dir.join("model.bin");
        let part = dir.join("model.bin.part");
        let url = server.url.clone();

        let (result, chunks) = block_on(async {
            let client = reqwest::Client::new();
            let resp = client.get(&url).send().await.unwrap();
            let handle = DownloadCancelHandle::register("test-complete");
            let file = fs::File::create(&part).unwrap();
            let mut chunks = 0u64;
            let result = stream_response_to_file(
                resp,
                &part,
                &dest,
                0,
                Some(file),
                &handle,
                &mut |_downloaded, _total| {
                    chunks += 1;
                },
            )
            .await;
            (result, chunks)
        });

        assert_eq!(result.unwrap(), 64 * 1024);
        assert!(chunks > 0);
        assert!(!part.exists());
        assert!(dest.exists());
        assert_eq!(fs::metadata(&dest).unwrap().len(), 64 * 1024);
        server.stop_and_join();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn stream_download_cancel_stops_and_removes_partial() {
        let server = TestServer::serve(32 * 1024 * 1024, 16 * 1024, 5);
        let dir = unique_dir("cancel");
        let dest = dir.join("model.bin");
        let part = dir.join("model.bin.part");
        let url = server.url.clone();
        let part_for_task = part.clone();
        let dest_for_task = dest.clone();

        let (result, received) = block_on(async {
            let client = reqwest::Client::new();
            let resp = client.get(&url).send().await.unwrap();
            let handle = DownloadCancelHandle::register("test-stream-cancel");
            let received = Arc::new(AtomicUsize::new(0));
            let received_task = received.clone();
            let task = tokio::spawn(async move {
                let file = fs::File::create(&part_for_task).unwrap();
                let mut on_chunk = |downloaded: u64, _total: u64| {
                    received_task.store(downloaded as usize, Ordering::Relaxed);
                };
                stream_response_to_file(
                    resp,
                    &part_for_task,
                    &dest_for_task,
                    0,
                    Some(file),
                    &handle,
                    &mut on_chunk,
                )
                .await
            });
            let started = std::time::Instant::now();
            while received.load(Ordering::Relaxed) == 0
                && started.elapsed() < Duration::from_secs(5)
            {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            let seen = received.load(Ordering::Relaxed);
            assert!(seen > 0, "no bytes arrived before cancel");
            assert!(part.exists(), "partial file must exist while streaming");
            assert!(request_download_cancel("test-stream-cancel"));
            let result = task.await.unwrap();
            (result, seen)
        });

        assert!(received > 0);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("cancelled"));
        assert!(!part.exists(), "partial file must be removed on cancel");
        assert!(!dest.exists(), "destination must not be created on cancel");

        let sent_after_cancel = server.sent();
        thread::sleep(Duration::from_millis(150));
        let sent_later = server.sent();
        assert!(
            sent_later <= sent_after_cancel + 64 * 1024,
            "server kept sending after cancel: {} -> {}",
            sent_after_cancel,
            sent_later
        );
        server.stop_and_join();
        let _ = fs::remove_dir_all(&dir);
    }
}
