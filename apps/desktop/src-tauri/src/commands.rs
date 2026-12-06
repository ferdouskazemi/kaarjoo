use crate::application_fsm;
use crate::db;
use crate::models::*;
use crate::state::AppState;
use crate::SystemStatus;
use base64::Engine as _;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

const MAX_RESUME_BYTES: u64 = 25 * 1024 * 1024; // 25 MB
/// Minimum match score a discovered job needs before the pipeline shows it.
/// eval/scripts/run-discovery-eval.ts asserts against the same value.
pub(crate) const DISCOVERY_MIN_SCORE: f64 = 55.0;

// -----------------------------------------------------------------------------
// System
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn get_system_status(app: tauri::AppHandle) -> Result<SystemStatus, String> {
    Ok(SystemStatus {
        app_version: app.package_info().version.to_string(),
        os: std::env::consts::OS.to_string(),
        is_ready: true,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn app_restart(app: tauri::AppHandle) -> Result<(), String> {
    app.restart();
}

/// A web address that may be handed to the system browser: http(s) only, no spaces or control
/// characters (so it cannot become a command-line argument of its own), a sane length.
pub(crate) fn is_openable_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let web = (lower.starts_with("https://") || lower.starts_with("http://"))
        && url.len() > "https://".len();
    // A letter the user sends from their own e-mail app (ADR 0002 Phase 8): one plain address.
    let mail = lower.strip_prefix("mailto:").is_some_and(|rest| {
        let address = rest.split('?').next().unwrap_or("");
        address.contains('@')
            && address
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "._%+-@".contains(c))
    });
    (web || mail)
        && url.len() <= 4096
        && !url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '"')
}

/// Opens a job posting or company page in the user's default browser. Links that open a new
/// window do nothing inside the app's own window (2026-12-01: "Apply yourself" on manual-only
/// jobs did nothing), so the UI sends them here.
#[tauri::command]
#[specta::specta]
pub async fn system_open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    if !is_openable_url(&url) {
        return Err(format!("Not a web address Kaarjoo opens: {url}"));
    }
    // The system's own way first (ShellExecute on Windows, through the shell plugin); the owner
    // reported "View posting" doing nothing (2026-12-02), so rundll32 stays only as a fallback.
    #[allow(deprecated)]
    let primary = {
        use tauri_plugin_shell::ShellExt;
        app.shell().open(url.clone(), None)
    };
    let primary_err = match primary {
        Ok(()) => return Ok(()),
        Err(e) => e.to_string(),
    };
    tracing::warn!(error = %primary_err, "opening a link with the system handler failed; trying the fallback");
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("rundll32.exe");
        // url.dll hands the address to the default browser without a shell, so "&" in a URL
        // is not read as a command separator (as it would be with "cmd /c start").
        c.args(["url.dll,FileProtocolHandler", &url]);
        c.creation_flags(0x08000000);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open the browser: {primary_err}; {e}"))
}

// -----------------------------------------------------------------------------
// Profiles
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn profile_get(state: State<'_, AppState>) -> Result<Option<UserProfileDto>, String> {
    db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("Database error fetching profile: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn profile_save(
    state: State<'_, AppState>,
    profile: UserProfileDto,
) -> Result<(), String> {
    db::save_profile(&state.pool, &profile)
        .await
        .map_err(|e| format!("Database error saving profile: {}", e))
}

fn verify_magic_bytes(ext: &str, bytes: &[u8]) -> Result<(), String> {
    match ext {
        "pdf" => {
            if !bytes.starts_with(b"%PDF-") {
                return Err("File extension is .pdf but magic bytes do not match %PDF-".to_string());
            }
        }
        "docx" | "odt" => {
            if !bytes.starts_with(&[0x50, 0x4B, 0x03, 0x04]) {
                return Err(format!(
                    "File extension is .{} but magic bytes do not match ZIP (PK)",
                    ext
                ));
            }
        }
        "doc" => {
            let is_ole = bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
            let is_text = std::str::from_utf8(bytes).is_ok();
            if !is_ole && !is_text {
                return Err(
                    "File extension is .doc but content is neither OLE2 nor valid text".to_string(),
                );
            }
        }
        "rtf" => {
            if !bytes.starts_with(b"{\\rtf") {
                return Err(
                    "File extension is .rtf but magic bytes do not match {\\rtf".to_string()
                );
            }
        }
        "png" => {
            if !bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
                return Err("File extension is .png but magic bytes do not match PNG".to_string());
            }
        }
        "jpg" | "jpeg" => {
            if !bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
                return Err(
                    "File extension is .jpg/.jpeg but magic bytes do not match JPEG".to_string(),
                );
            }
        }
        "webp" => {
            if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
                return Err(
                    "File extension is .webp but magic bytes do not match RIFF/WEBP".to_string(),
                );
            }
        }
        "txt" | "md" => {
            if bytes.contains(&0) || std::str::from_utf8(bytes).is_err() {
                return Err(format!(
                    "File extension is .{} but content is not valid UTF-8 text",
                    ext
                ));
            }
        }
        _ => {
            return Err(format!("Unsupported file extension: .{}", ext));
        }
    }
    Ok(())
}

pub fn stage_resume_source_file(
    app_data_dir: &std::path::Path,
    source_path: &std::path::Path,
) -> Result<(std::path::PathBuf, String, i64, &'static str), String> {
    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .ok_or_else(|| "Selected file must have a valid extension".to_string())?;

    let metadata = std::fs::metadata(source_path)
        .map_err(|e| format!("Failed to inspect selected file: {}", e))?;
    if !metadata.is_file() {
        return Err("Selected path is not a regular file".to_string());
    }
    if metadata.len() == 0 {
        return Err("Selected file is empty".to_string());
    }
    if metadata.len() > MAX_RESUME_BYTES {
        return Err(format!(
            "File exceeds 25 MB limit ({} bytes)",
            metadata.len()
        ));
    }

    let bytes =
        std::fs::read(source_path).map_err(|e| format!("Failed to read selected file: {}", e))?;
    verify_magic_bytes(&ext, &bytes)?;

    let sha_hex = hex::encode(Sha256::digest(&bytes));
    let sources_dir = app_data_dir.join("sources");
    std::fs::create_dir_all(&sources_dir)
        .map_err(|e| format!("Failed to create sources directory: {}", e))?;

    let staged_path = sources_dir.join(format!("{}.{}", sha_hex, ext));
    std::fs::write(&staged_path, &bytes)
        .map_err(|e| format!("Failed to stage resume into sources/: {}", e))?;

    let mime_type = detect_mime_from_ext(&staged_path);
    Ok((staged_path, sha_hex, bytes.len() as i64, mime_type))
}

#[tauri::command]
#[specta::specta]
pub async fn profile_import_resume(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<ProfileExtractionResultDto>, String> {
    let app_clone = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .add_filter(
                "Resume & Scanned Documents",
                &[
                    "pdf", "docx", "doc", "odt", "rtf", "txt", "md", "png", "jpg", "jpeg", "webp",
                ],
            )
            .blocking_pick_file()
    })
    .await
    .map_err(|e| format!("Dialog task failed: {}", e))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let _ = app.emit("profile:fileSelected", json!({ "selected": true }));
    let source_path = file_path
        .into_path()
        .map_err(|e| format!("Selected file path is not a local filesystem path: {}", e))?;
    import_document_file(&app, &state, source_path)
        .await
        .map(Some)
}

/// Several files at once (owner, 2026-12-03: "a photo, a certificate and a résumé"): each is
/// read for what it is; a résumé updates the profile, the others are kept as documents.
#[tauri::command]
#[specta::specta]
pub async fn profile_import_documents(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<DocumentImportResultDto>, String> {
    let app_clone = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .add_filter(
                "Resume, certificates, licenses, transcripts, photo",
                &[
                    "pdf", "docx", "doc", "odt", "rtf", "txt", "md", "png", "jpg", "jpeg", "webp",
                ],
            )
            .blocking_pick_files()
    })
    .await
    .map_err(|e| format!("Dialog task failed: {}", e))?;
    let Some(files) = picked else {
        return Ok(vec![]);
    };
    let _ = app.emit("profile:fileSelected", json!({ "selected": true }));
    let paths = files
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .collect();
    Ok(import_document_paths(&app, &state, paths).await)
}

/// The file types "Add documents" reads (the picker's filter).
const DOCUMENT_EXTENSIONS: &[&str] = &[
    "pdf", "docx", "doc", "odt", "rtf", "txt", "md", "png", "jpg", "jpeg", "webp",
];
/// At most this many files from one drop (a folder dropped by mistake is not read whole).
const MAX_DROPPED_FILES: usize = 40;

/// The files to read from what was dropped on the window: each supported file, and the
/// supported files directly inside a dropped folder (by name), at most `MAX_DROPPED_FILES`.
pub(crate) fn expand_dropped_paths(paths: &[String]) -> Vec<std::path::PathBuf> {
    let supported = |p: &std::path::Path| {
        p.is_file()
            && p.extension()
                .and_then(|e| e.to_str())
                .map(|e| DOCUMENT_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
                .unwrap_or(false)
    };
    let mut out = Vec::new();
    for raw in paths {
        let path = std::path::PathBuf::from(raw);
        if path.is_dir() {
            let mut inside: Vec<_> = std::fs::read_dir(&path)
                .map(|rd| rd.filter_map(|e| e.ok().map(|e| e.path())).collect())
                .unwrap_or_default();
            inside.sort();
            out.extend(inside.into_iter().filter(|p| supported(p)));
        } else if supported(&path) {
            out.push(path);
        }
    }
    out.dedup();
    out.truncate(MAX_DROPPED_FILES);
    out
}

/// Files dropped on the window from a folder (owner, 2026-12-05: dropping opened the résumé
/// picker and took one file): read like "Add documents", without a picker.
#[tauri::command]
#[specta::specta]
pub async fn profile_import_dropped_files(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<DocumentImportResultDto>, String> {
    let files = expand_dropped_paths(&paths);
    if files.is_empty() {
        return Err(
            "None of the dropped items is a file the app reads (PDF, Word, text or an image)."
                .to_string(),
        );
    }
    let _ = app.emit("profile:fileSelected", json!({ "selected": true }));
    Ok(import_document_paths(&app, &state, files).await)
}

/// Reads each file for what it is (résumé, certificate, letter, …) and reports what was read.
async fn import_document_paths(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    paths: Vec<std::path::PathBuf>,
) -> Vec<DocumentImportResultDto> {
    let mut results = Vec::new();
    for path in paths {
        let file_name = path
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_default();
        match import_document_file(app, state, path).await {
            Ok(dto) => results.push(DocumentImportResultDto {
                file_name,
                kind: dto
                    .document_kind
                    .clone()
                    .unwrap_or_else(|| "resume".to_string()),
                summary: dto.document_summary.clone(),
                error: None,
            }),
            Err(e) => results.push(DocumentImportResultDto {
                file_name,
                kind: "other".to_string(),
                summary: None,
                error: Some(e),
            }),
        }
    }
    results
}

/// Reads one picked file: stages it, asks the engine what it is and what it says, keeps
/// certificates, licenses, transcripts, evaluations and the photo as documents, and merges a
/// résumé into the profile.
async fn import_document_file(
    app: &tauri::AppHandle,
    state: &State<'_, AppState>,
    source_path: std::path::PathBuf,
) -> Result<ProfileExtractionResultDto, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve appDataDir: {}", e))?;
    let original_name = source_path
        .file_name()
        .map(|f| f.to_string_lossy().to_string())
        .unwrap_or_else(|| "resume.pdf".to_string());

    let (staged_path, sha_hex, file_size, mime_type) =
        stage_resume_source_file(&app_data_dir, &source_path)?;
    let staged_str = staged_path.to_string_lossy().to_string();

    // The rules' reading comes back in seconds; the local AI improves it afterwards in the
    // background (owner, 2026-12-02: reading with the AI on the CPU took 2-3 minutes).
    let res = state
        .engine
        .request(
            "profile.parseAndExtract",
            json!({ "filePath": staged_str, "aiLater": true }),
        )
        .await?;

    let kind = res
        .get("documentKind")
        .and_then(|v| v.as_str())
        .unwrap_or("resume")
        .to_string();
    let doc_id = format!("doc_{}", &sha_hex[..sha_hex.len().min(12)]);
    let summary = save_document_reading(
        &state.pool,
        &doc_id,
        &staged_str,
        &original_name,
        &kind,
        &res,
    )
    .await;
    let mut extraction: ProfileExtractionResultDto = serde_json::from_value(res)
        .map_err(|e| format!("Failed to parse profile extraction response: {}", e))?;
    extraction.document_kind = Some(kind.clone());
    if kind != "resume" {
        // A certificate, letter, article or photo never becomes the profile; what it adds (a job,
        // courses, an article, an award, a reference) is merged into it once.
        apply_or_keep_document_facts(state, &doc_id).await;
        if let Ok(Some(current)) = db::get_profile(&state.pool).await {
            extraction.profile = current;
        }
        extraction.document_summary = summary;
        extraction.ai_pending = Some(false);
        return Ok(extraction);
    }

    // Preserve existing user profile by merging & bumping version rather than silent overwrite
    if let Ok(Some(existing)) = db::get_profile(&state.pool).await {
        if let Ok(merged_val) = state
            .engine
            .request(
                "profile.merge",
                json!({ "profiles": [existing.clone(), extraction.profile.clone()] }),
            )
            .await
        {
            // The engine answers { mergedProfile, conflicts }: before 2026-12-05 the whole answer was
            // read as the profile, which failed, so a second résumé replaced the first.
            let merged_val = merged_val
                .get("mergedProfile")
                .cloned()
                .unwrap_or(merged_val);
            if let Ok(mut merged) = serde_json::from_value::<UserProfileDto>(merged_val) {
                merged.id = existing.id.clone();
                merged.version = existing.version + 1;
                merged.updated_at = chrono_lite_iso();
                extraction.profile = merged;
            }
        }
    }

    db::save_profile(&state.pool, &extraction.profile)
        .await
        .map_err(|e| format!("Database error saving extracted profile: {}", e))?;

    db::save_source_file(
        &state.pool,
        &extraction.source_file_id,
        &extraction.profile.id,
        &staged_str,
        &original_name,
        file_size,
        mime_type,
        &sha_hex,
        extraction.pages_count,
        false,
    )
    .await
    .map_err(|e| format!("Database error saving source file: {}", e))?;

    // The academic sections of the résumé, joined to what is stored (documents' items, the user's
    // own, a first CV's articles); then what documents read before any résumé add to it.
    let existing_academic = db::get_all_settings(&state.pool)
        .await
        .unwrap_or_default()
        .get("academic.profile")
        .and_then(|t| serde_json::from_str::<serde_json::Value>(t).ok())
        .unwrap_or(serde_json::Value::Null);
    if let Ok(academic) = state
        .engine
        .request(
            "academic.extractProfile",
            json!({ "filePath": staged_str, "profile": extraction.profile, "existing": existing_academic }),
        )
        .await
    {
        let _ = db::set_setting(&state.pool, "academic.profile", &academic.to_string()).await;
    }
    apply_pending_document_facts(state).await;
    if let Ok(Some(current)) = db::get_profile(&state.pool).await {
        extraction.profile = current;
    }

    if extraction.ai_pending == Some(true) {
        spawn_profile_ai_refinement(
            app.clone(),
            staged_str.clone(),
            extraction.source_file_id.clone(),
            extraction.profile.clone(),
        );
    }

    Ok(extraction)
}

/// Keeps what a file says in the `profile.documents` setting (the profile table has no place
/// for certificates): its credentials (one of each name and issuer), the document itself, the
/// photo, and a transcript's courses in the academic profile's coursework. Returns a short
/// summary of what was read.
async fn save_document_reading(
    pool: &db::DbPool,
    doc_id: &str,
    file_path: &str,
    file_name: &str,
    kind: &str,
    res: &serde_json::Value,
) -> Option<String> {
    let settings = db::get_all_settings(pool).await.unwrap_or_default();
    let mut docs: serde_json::Value = settings
        .get("profile.documents")
        .and_then(|t| serde_json::from_str(t).ok())
        .filter(|v: &serde_json::Value| v.is_object())
        .unwrap_or_else(|| json!({}));
    for key in ["credentials", "documents"] {
        if !docs.get(key).map(|v| v.is_array()).unwrap_or(false) {
            docs[key] = json!([]);
        }
    }
    let lower = |v: Option<&serde_json::Value>| {
        v.and_then(|x| x.as_str())
            .unwrap_or("")
            .trim()
            .to_lowercase()
    };
    let mut names: Vec<String> = Vec::new();
    if let Some(items) = res.get("credentials").and_then(|c| c.as_array()) {
        for (i, c) in items.iter().enumerate() {
            let name = lower(c.get("name"));
            if name.is_empty() {
                continue;
            }
            let issuer = lower(c.get("issuer"));
            let raw_name = c.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
            let base = credential_base_name(raw_name);
            let abbr = credential_abbreviation(raw_name);
            let list = docs["credentials"].as_array_mut().expect("array");
            let same = list.iter().position(|x| {
                let other = x.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let other_issuer = lower(x.get("issuer"));
                (credential_base_name(other) == base
                    && (other_issuer == issuer || issuer.is_empty() || other_issuer.is_empty()))
                    || (abbr.is_some() && abbr == credential_abbreviation(other))
            });
            if let Some(j) = same {
                // One credential: the later reading fills what the first lacked (a résumé line has
                // no number or date; the certificate itself does, and its full name).
                let existing = &mut list[j];
                let blank = |v: Option<&serde_json::Value>| {
                    v.and_then(|x| x.as_str())
                        .map(|s| s.trim().is_empty())
                        .unwrap_or(true)
                };
                for key in [
                    "issuer",
                    "issued",
                    "expires",
                    "credentialId",
                    "holder",
                    "status",
                ] {
                    if blank(existing.get(key)) && !blank(c.get(key)) {
                        existing[key] = c[key].clone();
                    }
                }
                if kind != "resume" {
                    if existing.get("source").and_then(|v| v.as_str()) != Some("document") {
                        existing["name"] = json!(raw_name);
                    }
                    if blank(existing.get("documentId")) {
                        existing["documentId"] = json!(doc_id);
                    }
                    existing["source"] = json!("document");
                    names.push(raw_name.to_string());
                }
                continue;
            }
            let mut item = c.clone();
            item["id"] = json!(format!("cred_{}_{}", doc_id, i + 1));
            item["source"] = json!(if kind == "resume" {
                "resume"
            } else {
                "document"
            });
            if kind != "resume" {
                item["documentId"] = json!(doc_id);
            }
            names.push(
                c.get("name")
                    .and_then(|n| n.as_str())
                    .unwrap_or("")
                    .to_string(),
            );
            list.push(item);
        }
    }
    let summary = match kind {
        "certificate" | "license" => res
            .get("credentials")
            .and_then(|c| c.as_array())
            .and_then(|a| a.first())
            .map(|c| {
                let parts: Vec<&str> = ["name", "issuer", "issued"]
                    .iter()
                    .filter_map(|k| c.get(*k).and_then(|v| v.as_str()))
                    .filter(|s| !s.is_empty())
                    .collect();
                parts.join(", ")
            }),
        "transcript" => res.get("transcript").map(|t| {
            let n = t
                .get("courses")
                .and_then(|c| c.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            let inst = t.get("institution").and_then(|v| v.as_str()).unwrap_or("");
            let gpa = t
                .get("gpa")
                .and_then(|v| v.as_str())
                .map(|g| format!(", GPA {}", g))
                .unwrap_or_default();
            format!(
                "{} courses{}{}",
                n,
                if inst.is_empty() {
                    String::new()
                } else {
                    format!(", {}", inst)
                },
                gpa
            )
        }),
        "resume" if !names.is_empty() => Some(names.join("; ")),
        _ => res
            .get("summary")
            .and_then(|v| v.as_str())
            .filter(|v| !v.trim().is_empty())
            .map(|v| v.to_string()),
    };
    // What the document adds to the profile, until it is merged (a letter read before any résumé
    // waits for the profile).
    let facts = res
        .get("facts")
        .filter(|f| f.as_object().map(|o| !o.is_empty()).unwrap_or(false))
        .cloned();
    let entry = json!({
        "id": doc_id,
        "fileName": file_name,
        "filePath": file_path,
        "kind": kind,
        "addedAt": chrono_lite_iso(),
        "summary": summary,
        "holder": res.get("holder").cloned().unwrap_or(serde_json::Value::Null),
    });
    let mut entry = entry;
    if let Some(f) = facts {
        entry["pendingFacts"] = f;
    }
    if let Some(list) = docs["documents"].as_array_mut() {
        list.retain(|d| d.get("id").and_then(|v| v.as_str()) != Some(doc_id));
        list.push(entry);
    }
    if kind == "photo" {
        docs["photo"] = json!({
            "documentId": doc_id,
            "dataUrl": res.get("photoDataUrl").cloned().unwrap_or(serde_json::Value::Null),
        });
    }
    if kind == "transcript" {
        if let Some(courses) = res
            .get("transcript")
            .and_then(|t| t.get("courses"))
            .and_then(|c| c.as_array())
        {
            let mut academic: serde_json::Value = settings
                .get("academic.profile")
                .and_then(|t| serde_json::from_str(t).ok())
                .filter(|v: &serde_json::Value| v.is_object())
                .unwrap_or_else(|| json!({}));
            if !academic
                .get("coursework")
                .map(|v| v.is_array())
                .unwrap_or(false)
            {
                academic["coursework"] = json!([]);
            }
            let list = academic["coursework"].as_array_mut().expect("array");
            for (i, c) in courses.iter().enumerate() {
                let course = lower(c.get("course"));
                if course.is_empty() || list.iter().any(|x| lower(x.get("course")) == course) {
                    continue;
                }
                let mut item = c.clone();
                item["id"] = json!(format!("cw_{}_{}", doc_id, i + 1));
                list.push(item);
            }
            let _ = db::set_setting(pool, "academic.profile", &academic.to_string()).await;
        }
    }
    let _ = db::set_setting(pool, "profile.documents", &docs.to_string()).await;
    summary
}

/// Merges the facts a document read (`pendingFacts` on its entry in `profile.documents`) into the
/// profile's jobs and the academic profile, once there is a profile; otherwise they wait.
async fn apply_or_keep_document_facts(state: &State<'_, AppState>, doc_id: &str) {
    let Ok(Some(profile)) = db::get_profile(&state.pool).await else {
        return;
    };
    let settings = db::get_all_settings(&state.pool).await.unwrap_or_default();
    let mut docs: serde_json::Value = settings
        .get("profile.documents")
        .and_then(|t| serde_json::from_str(t).ok())
        .unwrap_or_else(|| json!({}));
    let Some(list) = docs.get_mut("documents").and_then(|d| d.as_array_mut()) else {
        return;
    };
    let Some(entry) = list
        .iter_mut()
        .find(|d| d.get("id").and_then(|v| v.as_str()) == Some(doc_id))
    else {
        return;
    };
    let Some(facts) = entry.get("pendingFacts").cloned() else {
        return;
    };
    let academic = settings
        .get("academic.profile")
        .and_then(|t| serde_json::from_str::<serde_json::Value>(t).ok())
        .unwrap_or(serde_json::Value::Null);
    let Ok(out) = state
        .engine
        .request(
            "profile.mergeDocumentFacts",
            json!({ "profile": profile, "academic": academic, "facts": facts, "docId": doc_id }),
        )
        .await
    else {
        return;
    };
    if let Some(obj) = entry.as_object_mut() {
        obj.remove("pendingFacts");
    }
    if out.get("holderMismatch").and_then(|v| v.as_bool()) == Some(true) {
        entry["factsSkipped"] = json!("holder");
    } else {
        let experience = out
            .get("added")
            .and_then(|a| a.get("experience"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if matches!(experience, "added" | "merged") {
            if let Some(mut updated) = out
                .get("profile")
                .cloned()
                .and_then(|p| serde_json::from_value::<UserProfileDto>(p).ok())
            {
                updated.id = profile.id.clone();
                updated.version = profile.version + 1;
                updated.updated_at = chrono_lite_iso();
                let _ = db::save_profile(&state.pool, &updated).await;
            }
        }
        if let Some(a) = out.get("academic") {
            let _ = db::set_setting(&state.pool, "academic.profile", &a.to_string()).await;
        }
        // An evaluation report answers "Has your foreign degree been evaluated?" unless the user did.
        if out.get("evaluationReceived").and_then(|v| v.as_bool()) == Some(true) {
            if settings
                .get("pref.academic.foreignDegree")
                .map(|v| v.is_empty())
                .unwrap_or(true)
            {
                let _ = db::set_setting(&state.pool, "pref.academic.foreignDegree", "yes").await;
            }
            if settings
                .get("pref.academic.evaluationDone")
                .map(|v| v.is_empty() || v == "no")
                .unwrap_or(true)
            {
                let _ = db::set_setting(&state.pool, "pref.academic.evaluationDone", "yes").await;
            }
        }
    }
    let _ = db::set_setting(&state.pool, "profile.documents", &docs.to_string()).await;
}

/// Merges every document's waiting facts (read before the first résumé).
async fn apply_pending_document_facts(state: &State<'_, AppState>) {
    let settings = db::get_all_settings(&state.pool).await.unwrap_or_default();
    let ids: Vec<String> = settings
        .get("profile.documents")
        .and_then(|t| serde_json::from_str::<serde_json::Value>(t).ok())
        .and_then(|d| d.get("documents").and_then(|l| l.as_array()).cloned())
        .unwrap_or_default()
        .iter()
        .filter(|d| d.get("pendingFacts").is_some())
        .filter_map(|d| d.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .collect();
    for id in ids {
        apply_or_keep_document_facts(state, &id).await;
    }
}

/// Runs the local AI over a résumé that was just read by the rules and saves what it improves.
/// The UI hears "profile:aiRefining" when it starts and "profile:aiRefined" ({ changed, error })
/// when it ends. If the user edited the profile meanwhile, the AI's answers are merged into the
/// newer version, which only fills blanks and replaces values that read like sentences.
fn spawn_profile_ai_refinement(
    app: tauri::AppHandle,
    file_path: String,
    source_file_id: String,
    base: UserProfileDto,
) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        let _ = app.emit("profile:aiRefining", json!({ "active": true }));
        let outcome = match state
            .engine
            .request(
                "profile.refineWithAi",
                json!({ "filePath": file_path, "sourceFileId": source_file_id, "profile": base }),
            )
            .await
        {
            Err(e) => json!({ "active": false, "changed": [], "error": e }),
            Ok(val) => {
                let mut changed: Vec<String> = val
                    .get("changed")
                    .and_then(|c| serde_json::from_value(c.clone()).ok())
                    .unwrap_or_default();
                if !changed.is_empty() {
                    let latest = db::get_profile(&state.pool).await.ok().flatten();
                    let refined: Option<(UserProfileDto, i32)> = match latest {
                        Some(l) if l.version == base.version && l.id == base.id => val
                            .get("profile")
                            .and_then(|p| serde_json::from_value(p.clone()).ok())
                            .map(|p| (p, l.version)),
                        Some(l) => {
                            let version = l.version;
                            match state
                                .engine
                                .request(
                                    "profile.mergeAi",
                                    json!({ "profile": l, "ai": val.get("ai").cloned().unwrap_or(serde_json::Value::Null) }),
                                )
                                .await
                            {
                                Ok(m) => {
                                    changed = m
                                        .get("changed")
                                        .and_then(|c| serde_json::from_value(c.clone()).ok())
                                        .unwrap_or_default();
                                    m.get("profile")
                                        .and_then(|p| serde_json::from_value(p.clone()).ok())
                                        .map(|p| (p, version))
                                }
                                Err(_) => None,
                            }
                        }
                        None => None,
                    };
                    match refined {
                        Some((mut p, version)) if !changed.is_empty() => {
                            p.id = base.id.clone();
                            p.version = version + 1;
                            p.updated_at = chrono_lite_iso();
                            if let Err(e) = db::save_profile(&state.pool, &p).await {
                                tracing::warn!(error = %e, "saving the AI-improved profile failed");
                                changed.clear();
                            }
                        }
                        _ => changed.clear(),
                    }
                }
                json!({ "active": false, "changed": changed })
            }
        };
        let _ = app.emit("profile:aiRefined", outcome);
    });
}

fn detect_mime_from_ext(path: &std::path::Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("pdf") => "application/pdf",
        Some("docx") => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        Some("doc") => "application/msword",
        Some("odt") => "application/vnd.oasis.opendocument.text",
        Some("rtf") => "application/rtf",
        Some("txt") => "text/plain",
        Some("md") => "text/markdown",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

fn save_screenshot_to_disk(
    app_handle: &tauri::AppHandle,
    app_id: &str,
    label: &str,
    raw_or_path: Option<String>,
) -> Option<String> {
    let val = raw_or_path?;
    if !val.starts_with("data:image/") {
        return Some(val);
    }
    let Some((_, b64)) = val.split_once(";base64,") else {
        return Some(val);
    };
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) else {
        return Some(val);
    };
    let Ok(app_data) = app_handle.path().app_data_dir() else {
        return Some(val);
    };
    let dir = app_data.join("screenshots").join(app_id);
    if std::fs::create_dir_all(&dir).is_err() {
        return Some(val);
    }
    let file_path = dir.join(format!("{}.jpg", label));
    if std::fs::write(&file_path, &bytes).is_ok() {
        Some(file_path.to_string_lossy().to_string())
    } else {
        Some(val)
    }
}

/// Home for distances (`pref.academic.home`: a US ZIP and the usual driving speed) for the
/// engine's ranking, or null. A far part-time academic post ranks lower (2026-12-05).
pub(crate) async fn academic_home_value(pool: &db::DbPool) -> serde_json::Value {
    db::get_all_settings(pool)
        .await
        .ok()
        .and_then(|s| s.get("pref.academic.home").cloned())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .filter(|v| v.get("zip").and_then(|z| z.as_str()).is_some())
        .unwrap_or(serde_json::Value::Null)
}

/// The person's answer to "Are you willing to relocate?" (`pref.answers` → `relocation`): true,
/// false, or null when not answered. Only a "No" lets the drive from home lower a job's rank
/// (owner, 2026-12-05: "location may not matter to the person").
pub(crate) async fn willing_to_relocate_value(pool: &db::DbPool) -> serde_json::Value {
    let answer = db::get_all_settings(pool)
        .await
        .ok()
        .and_then(|s| s.get("pref.answers").cloned())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| {
            v.get("relocation")
                .and_then(|r| r.as_str())
                .map(|r| r.trim().to_ascii_lowercase())
        });
    match answer.as_deref() {
        Some("yes") => json!(true),
        Some("no") => json!(false),
        _ => serde_json::Value::Null,
    }
}

/// The saved academic profile (ADR 0002 Phase 2) as JSON for the engine, or null.
pub(crate) async fn academic_profile_value(pool: &db::DbPool) -> serde_json::Value {
    db::get_all_settings(pool)
        .await
        .ok()
        .and_then(|s| s.get("academic.profile").cloned())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .unwrap_or(serde_json::Value::Null)
}

/// "CWI" in "AWS Certified Welding Inspector (CWI)": an abbreviation in brackets, which names the
/// credential however the rest is spelled.
pub(crate) fn credential_abbreviation(name: &str) -> Option<String> {
    let mut rest = name;
    while let Some(start) = rest.find('(') {
        let after = &rest[start + 1..];
        let end = after.find(')')?;
        let inner = &after[..end];
        let mut chars = inner.chars();
        if let Some(first) = chars.next() {
            if first.is_ascii_uppercase()
                && (2..=10).contains(&inner.len())
                && chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '-')
            {
                return Some(inner.to_string());
            }
        }
        rest = &after[end + 1..];
    }
    None
}

/// The credential's name, lower-cased, without a closing note in brackets: "Teaching Online
/// (30 hours)" is "teaching online". An abbreviation in brackets stays part of the name.
pub(crate) fn credential_base_name(name: &str) -> String {
    let t = name.trim();
    if t.ends_with(')') {
        if let Some(start) = t.rfind('(') {
            let head = t[..start].trim();
            if !head.is_empty() && credential_abbreviation(&t[start..]).is_none() {
                return head.to_lowercase();
            }
        }
    }
    t.to_lowercase()
}

/// Whether the name on a certificate is the profile's person: every word of the shorter name is
/// in the longer one. None when either name is missing.
pub(crate) fn holder_matches(holder: Option<&str>, full_name: Option<&str>) -> Option<bool> {
    let words = |s: &str| -> Vec<String> {
        s.to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| {
                w.chars().count() > 1
                    && !matches!(
                        *w,
                        "dr" | "mr" | "mrs" | "ms" | "prof" | "phd" | "msn" | "rn" | "md"
                    )
            })
            .map(|w| w.to_string())
            .collect()
    };
    let (holder, full_name) = (holder?, full_name?);
    // "پریسا جعفری" and "Parisa Jafari" cannot be compared letter by letter: unknown, not a mismatch.
    let persian = |s: &str| s.chars().any(|c| ('\u{0600}'..='\u{06FF}').contains(&c));
    let latin = |s: &str| s.chars().any(|c| c.is_ascii_alphabetic());
    if (persian(holder) && !latin(holder) && latin(full_name) && !persian(full_name))
        || (persian(full_name) && !latin(full_name) && latin(holder) && !persian(holder))
    {
        return None;
    }
    let a = words(holder);
    let b = words(full_name);
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let (short, long) = if a.len() <= b.len() {
        (&a, &b)
    } else {
        (&b, &a)
    };
    Some(short.iter().all(|w| long.contains(w)))
}

/// The `profile.documents` setting as JSON (certificates, licenses, uploaded files, photo).
async fn profile_documents_value(pool: &db::DbPool) -> serde_json::Value {
    db::get_all_settings(pool)
        .await
        .ok()
        .and_then(|s| s.get("profile.documents").cloned())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .unwrap_or_else(|| json!({}))
}

/// The profile as the engine reads it, with the certificates and licenses the user listed or
/// uploaded (2026-12-03: the profile table keeps none). Credentials issued to someone else are
/// left out unless the user confirmed them.
pub(crate) async fn profile_with_credentials(
    pool: &db::DbPool,
    profile: &UserProfileDto,
) -> serde_json::Value {
    let mut value = serde_json::to_value(profile).unwrap_or(serde_json::Value::Null);
    let docs = profile_documents_value(pool).await;
    let name = profile.contact.full_name.as_deref();
    let certs: Vec<String> = docs
        .get("credentials")
        .and_then(|c| c.as_array())
        .map(|items| {
            items
                .iter()
                .filter(|c| {
                    c.get("confirmed").and_then(|v| v.as_bool()) == Some(true)
                        || holder_matches(c.get("holder").and_then(|h| h.as_str()), name)
                            != Some(false)
                })
                .filter_map(|c| {
                    c.get("name")
                        .and_then(|n| n.as_str())
                        .map(|n| n.to_string())
                })
                .collect()
        })
        .unwrap_or_default();
    if value.is_object() {
        value["certifications"] = json!(certs);
    }
    value
}

/// The user's own uploaded files for application forms (2026-12-03): the latest transcript,
/// credential evaluation, license, certificate and photo; a license or certificate issued to
/// someone else is never sent.
pub(crate) async fn documents_fill_context(
    pool: &db::DbPool,
    profile: Option<&UserProfileDto>,
) -> serde_json::Value {
    let docs = profile_documents_value(pool).await;
    let name = profile.and_then(|p| p.contact.full_name.as_deref());
    let mut out = serde_json::Map::new();
    if let Some(items) = docs.get("documents").and_then(|d| d.as_array()) {
        for d in items {
            let kind = d.get("kind").and_then(|k| k.as_str()).unwrap_or("");
            if !matches!(
                kind,
                "transcript"
                    | "evaluation"
                    | "license"
                    | "certificate"
                    | "photo"
                    | "recommendation"
                    | "teaching_statement"
                    | "research_statement"
                    | "diversity_statement"
                    | "teaching_evaluation"
            ) {
                continue;
            }
            if matches!(kind, "license" | "certificate" | "recommendation")
                && holder_matches(d.get("holder").and_then(|h| h.as_str()), name) == Some(false)
            {
                continue;
            }
            if let Some(path) = d.get("filePath").and_then(|p| p.as_str()) {
                // Later uploads replace earlier ones of the same kind.
                out.insert(kind.to_string(), json!(path));
            }
        }
    }
    serde_json::Value::Object(out)
}

/// The academic settings a faculty application form needs (ADR 0002 Phase 7): the career
/// track, the academic profile, the foreign-degree answers and the document drafts. The engine
/// uses them only for academic postings.
pub(crate) async fn academic_fill_context(pool: &db::DbPool) -> serde_json::Value {
    let settings = db::get_all_settings(pool).await.unwrap_or_default();
    let json_of = |key: &str| {
        settings
            .get(key)
            .and_then(|t| serde_json::from_str::<serde_json::Value>(t).ok())
            .unwrap_or(serde_json::Value::Null)
    };
    let text_of = |key: &str| {
        settings
            .get(key)
            .map(|t| serde_json::Value::String(t.trim_matches('"').to_string()))
            .unwrap_or(serde_json::Value::Null)
    };
    json!({
        "careerTrack": text_of("pref.careerTrack"),
        "academicProfile": json_of("academic.profile"),
        "foreignDegree": text_of("pref.academic.foreignDegree"),
        "evaluationDone": text_of("pref.academic.evaluationDone"),
        "drafts": json_of("academic.documents"),
    })
}

/// Reads the academic sections of the latest résumé (publications, teaching, courses,
/// references...; ADR 0002 Phase 2), saves them as the `academic.profile` setting and returns
/// them as JSON.
#[tauri::command]
#[specta::specta]
pub async fn academic_extract_profile(state: State<'_, AppState>) -> Result<String, String> {
    let file_path = db::get_latest_source_file_path(&state.pool)
        .await
        .map_err(|e| format!("Database error: {}", e))?
        .ok_or_else(|| "No résumé has been read yet.".to_string())?;
    let profile = db::get_profile(&state.pool).await.ok().flatten();
    // A new reading keeps what documents and the user added (it overwrote them before 2026-12-05).
    let existing = db::get_all_settings(&state.pool)
        .await
        .unwrap_or_default()
        .get("academic.profile")
        .and_then(|t| serde_json::from_str::<serde_json::Value>(t).ok())
        .unwrap_or(serde_json::Value::Null);
    let res = state
        .engine
        .request(
            "academic.extractProfile",
            json!({ "filePath": file_path, "profile": profile, "existing": existing }),
        )
        .await?;
    let text = res.to_string();
    db::set_setting(&state.pool, "academic.profile", &text)
        .await
        .map_err(|e| format!("Database error saving the academic profile: {}", e))?;
    Ok(text)
}

/// One academic request to the engine (ADR 0002): documents, interview questions, income...
/// Only `academic.*` methods; parameters and result travel as JSON text.
#[tauri::command]
#[specta::specta]
pub async fn academic_call(
    state: State<'_, AppState>,
    method: String,
    params_json: String,
) -> Result<String, String> {
    if !method.starts_with("academic.") || method == "academic.extractProfile" {
        return Err(format!("Not an academic request Kaarjoo makes: {method}"));
    }
    let params: serde_json::Value =
        serde_json::from_str(&params_json).map_err(|e| format!("Invalid parameters: {}", e))?;
    let res = state.engine.request(&method, params).await?;
    Ok(res.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn profile_clear(state: State<'_, AppState>) -> Result<(), String> {
    db::clear_profile(&state.pool)
        .await
        .map_err(|e| format!("Database error clearing profile: {}", e))
}

// -----------------------------------------------------------------------------
// Jobs
// -----------------------------------------------------------------------------

pub(crate) async fn enrich_search_query(
    pool: &db::DbPool,
    mut query: JobsSearchQueryDto,
) -> (Option<UserProfileDto>, JobsSearchQueryDto) {
    let profile_opt = db::get_profile(pool).await.ok().flatten();
    let settings = db::get_all_settings(pool).await.unwrap_or_default();

    let mut titles: Vec<String> = query
        .titles
        .clone()
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if titles.is_empty() {
        if let Some(ref prof) = profile_opt {
            for t in &prof.target_titles {
                let trimmed = t.trim();
                if !trimmed.is_empty() && !titles.iter().any(|x| x.eq_ignore_ascii_case(trimmed)) {
                    titles.push(trimmed.to_string());
                }
            }
            if titles.is_empty() {
                if let Some(first_exp) = prof.experiences.first() {
                    if let Some(ref exp_title) = first_exp.title {
                        let trimmed = exp_title.trim();
                        if !trimmed.is_empty() {
                            titles.push(trimmed.to_string());
                        }
                    }
                }
            }
        }
        if let Some(pref_titles) = settings.get("pref.desiredTitles") {
            let parsed: Vec<String> = if pref_titles.trim_start().starts_with('[') {
                serde_json::from_str(pref_titles).unwrap_or_default()
            } else {
                pref_titles
                    .split([',', ';', '\n'])
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            };
            for t in parsed {
                if !titles.iter().any(|x| x.eq_ignore_ascii_case(&t)) {
                    titles.push(t);
                }
            }
        }
    }
    if !titles.is_empty() {
        query.titles = Some(titles);
    }

    if query.skills.as_ref().is_none_or(|s| s.is_empty()) {
        if let Some(ref prof) = profile_opt {
            let skills: Vec<String> = prof
                .skills
                .iter()
                .map(|s| s.name.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            if !skills.is_empty() {
                query.skills = Some(skills);
            }
        }
    }

    let mut locs: Vec<String> = query
        .locations
        .clone()
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if locs.is_empty() {
        if let Some(pref_locs) = settings.get("pref.locations") {
            for part in pref_locs.split([',', ';', '\n']) {
                let trimmed = part.trim();
                if !trimmed.is_empty() && !locs.iter().any(|x| x.eq_ignore_ascii_case(trimmed)) {
                    locs.push(trimmed.to_string());
                }
            }
        }
        if locs.is_empty() {
            if let Some(ref prof) = profile_opt {
                if let Some(ref loc) = prof.contact.location {
                    let trimmed = loc.trim();
                    if !trimmed.is_empty() {
                        locs.push(trimmed.to_string());
                    }
                }
            }
        }
        if !locs.is_empty() {
            query.locations = Some(locs.clone());
        }
    }

    // Academic job search (ADR 0002): the career track and the degrees it is planned from.
    if query.career_track.is_none() {
        if let Some(track) = settings.get("pref.careerTrack") {
            let t = track.trim().trim_matches('"').to_ascii_lowercase();
            if t == "academic" || t == "both" || t == "industry" {
                query.career_track = Some(t);
            }
        }
    }
    if query.degrees.as_ref().is_none_or(|d| d.is_empty()) {
        if let Some(ref prof) = profile_opt {
            let degrees: Vec<String> = prof
                .education
                .iter()
                .map(|e| {
                    format!(
                        "{} | {}",
                        e.degree.trim(),
                        e.field_of_study.as_deref().unwrap_or("").trim()
                    )
                })
                .filter(|d| d.trim() != "|")
                .collect();
            if !degrees.is_empty() {
                query.degrees = Some(degrees);
            }
        }
    }

    if query.remote_only.is_none() {
        let pref_remote = settings
            .get("pref.remote")
            .map(|s| s.as_str())
            .unwrap_or("");
        let has_physical_loc = locs.iter().any(|l| !l.eq_ignore_ascii_case("remote"));
        if pref_remote.eq_ignore_ascii_case("remote") && !has_physical_loc {
            query.remote_only = Some(true);
        }
    }

    (profile_opt, query)
}

pub(crate) fn apply_matches_to_search_jobs(
    mut jobs: Vec<JobPostingDto>,
    matches: &[MatchResultDto],
) -> Vec<JobPostingDto> {
    let score_map: std::collections::HashMap<&str, f64> = matches
        .iter()
        .map(|m| (m.job_id.as_str(), m.score))
        .collect();

    for job in &mut jobs {
        if let Some(&score) = score_map.get(job.id.as_str()) {
            job.match_score = Some(score);
        }
    }

    jobs.sort_by(|a, b| {
        let sa = a.match_score.unwrap_or(-1.0);
        let sb = b.match_score.unwrap_or(-1.0);
        sb.partial_cmp(&sa)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.title.cmp(&b.title))
    });

    jobs
}

/// Keeps only jobs that cleared the discovery threshold. If ranking failed for the whole
/// search (no job has a score), the unranked list is returned so the user still sees the
/// role-filtered results instead of an empty drawer.
pub(crate) fn filter_discovery_results(jobs: Vec<JobPostingDto>) -> Vec<JobPostingDto> {
    if jobs.iter().all(|j| j.match_score.is_none()) {
        if !jobs.is_empty() {
            tracing::warn!(
                count = jobs.len(),
                "Discovery results are unranked; returning them without the score threshold"
            );
        }
        return jobs;
    }
    jobs.into_iter()
        .filter(|j| j.match_score.is_some_and(|s| s >= DISCOVERY_MIN_SCORE))
        .collect()
}

pub(crate) async fn persist_search_results_and_matches(
    pool: &db::DbPool,
    mut jobs: Vec<JobPostingDto>,
    matches: &[MatchResultDto],
) -> Result<Vec<JobPostingDto>, String> {
    let _ = db::mark_stale_jobs(pool, 14).await;
    db::save_jobs_batch(pool, &mut jobs)
        .await
        .map_err(|e| format!("Database error saving search jobs: {}", e))?;

    for m in matches {
        if let Err(e) = db::save_match(pool, m).await {
            tracing::warn!(job_id = %m.job_id, error = %e, "Failed to persist match row");
        }
    }

    Ok(apply_matches_to_search_jobs(jobs, matches))
}

#[tauri::command]
#[specta::specta]
pub async fn jobs_search(
    state: State<'_, AppState>,
    query: JobsSearchQueryDto,
) -> Result<JobsSearchResponseDto, String> {
    let _ = db::mark_stale_jobs(&state.pool, 14).await;
    let (profile_opt, enriched_query) = enrich_search_query(&state.pool, query).await;

    let params = serde_json::to_value(&enriched_query).unwrap_or(json!({}));
    let res = state.engine.request("jobs.search", params).await?;

    let (jobs, sources): (Vec<JobPostingDto>, Vec<SourceSearchStatusDto>) =
        if let Some(jobs_val) = res.get("jobs") {
            let j: Vec<JobPostingDto> = serde_json::from_value(jobs_val.clone())
                .map_err(|e| format!("Failed to parse jobs list: {}", e))?;
            let s: Vec<SourceSearchStatusDto> = res
                .get("sources")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            (j, s)
        } else {
            let j: Vec<JobPostingDto> = serde_json::from_value(res)
                .map_err(|e| format!("Failed to parse jobs search response: {}", e))?;
            (j, Vec::new())
        };

    // Score and rank ALL jobs returned by THIS search (never substituting old DB top 30)
    let matches: Vec<MatchResultDto> = if let Some(profile) = profile_opt {
        if !jobs.is_empty() {
            match state
                .engine
                .request(
                    "matching.rankAllJobs",
                    json!({ "profile": profile_with_credentials(&state.pool, &profile).await, "jobs": jobs, "careerTrack": enriched_query.career_track, "academicProfile": academic_profile_value(&state.pool).await, "home": academic_home_value(&state.pool).await, "willingToRelocate": willing_to_relocate_value(&state.pool).await }),
                )
                .await
            {
                Ok(rank_res) => {
                    serde_json::from_value::<Vec<MatchResultDto>>(rank_res).unwrap_or_default()
                }
                Err(e) => {
                    tracing::warn!(error = %e, "matching.rankAllJobs failed; returning unranked search results");
                    Vec::new()
                }
            }
        } else {
            Vec::new()
        }
    } else {
        Vec::new()
    };

    let ranked_this_search =
        persist_search_results_and_matches(&state.pool, jobs, &matches).await?;

    Ok(JobsSearchResponseDto {
        jobs: ranked_this_search,
        sources,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn jobs_get_all(
    state: State<'_, AppState>,
    ats_type: Option<String>,
    remote_type: Option<String>,
    search: Option<String>,
    limit: Option<u32>,
) -> Result<Vec<JobPostingDto>, String> {
    db::get_jobs(
        &state.pool,
        ats_type.as_deref(),
        remote_type.as_deref(),
        search.as_deref(),
        limit.unwrap_or(50) as i64,
    )
    .await
    .map_err(|e| format!("Database error fetching jobs: {}", e))
}

/// One job added by pasting its link: the engine reads it (board API or the page's JobPosting
/// data), the job is saved, scored against the résumé and returned with its score.
#[tauri::command]
#[specta::specta]
pub async fn jobs_import_url(
    state: State<'_, AppState>,
    url: String,
) -> Result<JobPostingDto, String> {
    let res = state
        .engine
        .request("jobs.importFromUrl", json!({ "url": url }))
        .await?;
    save_and_score_added_job(&state, res).await
}

/// Adds a job from text the person pasted (a LinkedIn posting, an e-mail, a PDF): saved and
/// scored like a job added by link. Nothing is read from the web.
#[tauri::command]
#[specta::specta]
pub async fn jobs_import_text(
    state: State<'_, AppState>,
    job: PastedJobDto,
) -> Result<JobPostingDto, String> {
    let res = state
        .engine
        .request(
            "jobs.importFromText",
            serde_json::to_value(&job).map_err(|e| e.to_string())?,
        )
        .await?;
    save_and_score_added_job(&state, res).await
}

/// A job the person added (by link or by pasting): saved, then scored against the profile.
async fn save_and_score_added_job(
    state: &State<'_, AppState>,
    res: serde_json::Value,
) -> Result<JobPostingDto, String> {
    let job: JobPostingDto = serde_json::from_value(res)
        .map_err(|e| format!("Failed to read the imported job: {}", e))?;
    let mut jobs = vec![job];
    db::save_jobs_batch(&state.pool, &mut jobs)
        .await
        .map_err(|e| format!("Database error saving the imported job: {}", e))?;
    let mut job = jobs.remove(0);
    if let Ok(Some(profile)) = db::get_profile(&state.pool).await {
        if let Ok(rank) = state
            .engine
            .request(
                "matching.rankAllJobs",
                json!({ "profile": profile_with_credentials(&state.pool, &profile).await, "jobs": [job.clone()] }),
            )
            .await
        {
            let matches: Vec<MatchResultDto> = serde_json::from_value(rank).unwrap_or_default();
            for m in &matches {
                let _ = db::save_match(&state.pool, m).await;
            }
            if let Some(m) = matches.first() {
                job.match_score = Some(m.score);
            }
        }
    }
    Ok(job)
}

/// Logos for the companies in the job list. The engine looks them up on the job's own pages and
/// the employer's site and keeps them on disk; companies still being looked up come back pending.
#[tauri::command]
#[specta::specta]
pub async fn jobs_company_logos(
    state: State<'_, AppState>,
    items: Vec<CompanyLogoRequestDto>,
) -> Result<Vec<CompanyLogoDto>, String> {
    if items.is_empty() {
        return Ok(Vec::new());
    }
    let items: Vec<CompanyLogoRequestDto> = items.into_iter().take(60).collect();
    let res = state
        .engine
        .request("companies.logos", json!({ "items": items }))
        .await?;
    let logos = res.get("logos").cloned().unwrap_or_else(|| json!([]));
    serde_json::from_value(logos).map_err(|e| format!("Failed to read company logos: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn jobs_get(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<JobPostingDto>, String> {
    db::get_job_by_id(&state.pool, &id)
        .await
        .map_err(|e| format!("Database error fetching job: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn jobs_search_fts(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<JobPostingDto>, String> {
    db::search_jobs_fts(&state.pool, &query, limit.unwrap_or(50) as i64)
        .await
        .map_err(|e| format!("FTS search error: {}", e))
}

// -----------------------------------------------------------------------------
// Company Directory
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn directory_list(
    state: State<'_, AppState>,
    ats_type: Option<String>,
    country: Option<String>,
    remote_policy: Option<String>,
    search: Option<String>,
    is_followed: Option<bool>,
    limit: Option<u32>,
) -> Result<Vec<CompanyBoardDto>, String> {
    db::get_company_directory(
        &state.pool,
        ats_type.as_deref(),
        country.as_deref(),
        remote_policy.as_deref(),
        search.as_deref(),
        is_followed,
        limit.unwrap_or(100) as i64,
    )
    .await
    .map_err(|e| format!("Directory listing error: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn directory_toggle_follow(
    state: State<'_, AppState>,
    board_id: String,
    is_followed: bool,
) -> Result<(), String> {
    db::toggle_company_follow(&state.pool, &board_id, is_followed)
        .await
        .map_err(|e| format!("Error toggling company follow: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn directory_upsert(
    state: State<'_, AppState>,
    company: CompanyBoardDto,
) -> Result<(), String> {
    db::upsert_company_board(&state.pool, &company)
        .await
        .map_err(|e| format!("Error upserting company board: {}", e))
}

// -----------------------------------------------------------------------------
// Matching
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn matching_score_job(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<MatchResultDto, String> {
    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "No candidate profile found. Please upload a résumé first.".to_string())?;

    let job = db::get_job_by_id(&state.pool, &job_id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| format!("Job '{}' not found", job_id))?;

    // P1-4: Return existing application row for (job_id, profile_id) instead of duplicating
    let params = json!({
        "profile": profile,
        "job": job
    });

    let res = state.engine.request("matching.scoreJob", params).await?;

    let match_result: MatchResultDto =
        serde_json::from_value(res).map_err(|e| format!("Failed to parse match result: {}", e))?;

    // Persist match in database
    db::save_match(&state.pool, &match_result)
        .await
        .map_err(|e| format!("Database error saving match: {}", e))?;

    Ok(match_result)
}

#[tauri::command]
#[specta::specta]
pub async fn matching_rank_all(state: State<'_, AppState>) -> Result<Vec<MatchResultDto>, String> {
    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "No candidate profile found. Please upload a résumé first.".to_string())?;

    let jobs = db::get_jobs(&state.pool, None, None, None, 100)
        .await
        .map_err(|e| format!("DB error: {}", e))?;

    let career_track = db::get_all_settings(&state.pool)
        .await
        .unwrap_or_default()
        .get("pref.careerTrack")
        .map(|t| t.trim().trim_matches('"').to_ascii_lowercase())
        .filter(|t| t == "academic" || t == "both" || t == "industry");
    let params = json!({
        "profile": profile_with_credentials(&state.pool, &profile).await,
        "jobs": jobs,
        "careerTrack": career_track,
        "academicProfile": academic_profile_value(&state.pool).await,
        "home": academic_home_value(&state.pool).await,
        "willingToRelocate": willing_to_relocate_value(&state.pool).await
    });

    let res = state.engine.request("matching.rankAllJobs", params).await?;

    let ranked: Vec<MatchResultDto> = serde_json::from_value(res)
        .map_err(|e| format!("Failed to parse ranked matches: {}", e))?;

    for m in &ranked {
        let _ = db::save_match(&state.pool, m).await;
    }

    Ok(ranked)
}

#[tauri::command]
#[specta::specta]
pub async fn matching_record_feedback(
    state: State<'_, AppState>,
    job_id: String,
    feedback: String,
) -> Result<(), String> {
    if feedback != "relevant" && feedback != "irrelevant" {
        return Err(format!(
            "Invalid feedback '{}': must be 'relevant' or 'irrelevant'",
            feedback
        ));
    }

    db::save_feedback(&state.pool, &job_id, &feedback)
        .await
        .map_err(|e| format!("DB error: {}", e))?;

    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error fetching profile: {}", e))?
        .ok_or_else(|| "No candidate profile found for feedback.".to_string())?;

    state
        .engine
        .request(
            "matching.recordFeedback",
            json!({ "profileId": profile.id, "jobId": job_id, "feedback": feedback }),
        )
        .await?;

    Ok(())
}

// -----------------------------------------------------------------------------
// Documents
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn documents_tailor(
    state: State<'_, AppState>,
    job_id: String,
    template_id: String,
    lang: String,
) -> Result<TailoredDocumentResultDto, String> {
    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "No candidate profile found. Please upload a résumé first.".to_string())?;

    let job = db::get_job_by_id(&state.pool, &job_id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| format!("Job '{}' not found", job_id))?;

    let params = json!({
        "profile": profile,
        "job": job,
        "templateId": template_id,
        "language": lang
    });

    let res = state.engine.request("documents.tailor", params).await?;

    let result: TailoredDocumentResultDto = serde_json::from_value(res)
        .map_err(|e| format!("Failed to parse tailored document response: {}", e))?;

    Ok(result)
}

#[tauri::command]
#[specta::specta]
pub async fn documents_export_pdf(
    state: State<'_, AppState>,
    html: String,
    filename: String,
) -> Result<String, String> {
    let res = state
        .engine
        .request(
            "documents.exportPdf",
            json!({ "html": html, "filename": filename }),
        )
        .await?;

    let path = res
        .get("filePath")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing filePath in exportPdf response".to_string())?;

    Ok(path.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn documents_export_docx(
    state: State<'_, AppState>,
    content_json: String,
    filename: String,
) -> Result<String, String> {
    let res = state
        .engine
        .request(
            "documents.exportDocx",
            json!({ "contentJson": content_json, "filename": filename }),
        )
        .await?;

    let path = res
        .get("filePath")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing filePath in exportDocx response".to_string())?;

    Ok(path.to_string())
}

// -----------------------------------------------------------------------------
// Applications
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn applications_get_all(
    state: State<'_, AppState>,
) -> Result<Vec<ApplicationRecordDto>, String> {
    db::get_all_applications(&state.pool)
        .await
        .map_err(|e| format!("Database error fetching applications: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn applications_get(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<ApplicationRecordDto>, String> {
    db::get_application_by_id(&state.pool, &id)
        .await
        .map_err(|e| format!("Database error fetching application: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn applications_create(
    state: State<'_, AppState>,
    job_id: String,
    mode: String,
    resume_path: Option<String>,
    cover_letter: Option<String>,
) -> Result<ApplicationRecordDto, String> {
    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "No candidate profile found. Please upload a résumé first.".to_string())?;

    let job = db::get_job_by_id(&state.pool, &job_id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| format!("Job '{}' not found", job_id))?;

    // P1-4: Return existing application row for (job_id, profile_id) instead of duplicating
    if let Ok(Some(mut existing)) =
        db::get_application_by_job_and_profile(&state.pool, &job.id, &profile.id).await
    {
        let mut changed = false;
        if existing.tailored_resume_path.is_none() && resume_path.is_some() {
            existing.tailored_resume_path = resume_path;
            changed = true;
        }
        if existing.cover_letter_text.is_none() && cover_letter.is_some() {
            existing.cover_letter_text = cover_letter;
            changed = true;
        }
        if changed {
            existing.updated_at = chrono_lite_iso();
            let _ = db::create_or_update_application(&state.pool, &existing).await;
        }
        return Ok(existing);
    }

    let app_id = format!("app_{}_{}", job.id, uuid::Uuid::new_v4().simple());
    let now = chrono_lite_iso();

    let app_record = ApplicationRecordDto {
        id: app_id,
        job_id: job.id,
        job_title: job.title,
        company: job.company,
        location: job.location,
        apply_url: job.apply_url,
        ats_type: job.ats_type,
        mode,
        status: "saved".to_string(),
        match_score: job.match_score,
        profile_id: profile.id,
        tailored_resume_path: resume_path,
        cover_letter_text: cover_letter,
        cover_letter_path: None,
        notes: None,
        interview_date: None,
        submitted_at: None,
        screenshot_before_submit: None,
        screenshot_confirmation: None,
        stop_reason: None,
        stop_message: None,
        missing_required_fields: Vec::new(),
        submit_attempt_id: None,
        filled_fields: Vec::new(),
        review_checklist: Vec::new(),
        timeline: vec![TimelineEventDto {
            id: format!("tl_init_{}", uuid::Uuid::new_v4().simple()),
            status: "saved".to_string(),
            timestamp: now.clone(),
            title: "Application Created".to_string(),
            note: None,
        }],
        created_at: now.clone(),
        updated_at: now,
    };

    db::create_or_update_application(&state.pool, &app_record)
        .await
        .map_err(|e| format!("Database error creating application: {}", e))?;

    Ok(app_record)
}

#[tauri::command]
#[specta::specta]
pub async fn applications_update_status(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    status: String,
) -> Result<(), String> {
    let event = application_fsm::user_event_from_status(&status)?;
    application_fsm::transition_application(&state.pool, &id, event, Some(&app_handle)).await?;
    if matches!(status.as_str(), "withdrawn" | "cancelled") {
        let _ = state
            .engine
            .request("application.cancel", json!({ "id": id }))
            .await;
        let handle = app_handle.clone();
        let pool = state.pool.clone();
        let engine = state.engine.clone();
        tauri::async_runtime::spawn(async move {
            promote_next_ready_to_fill(handle, pool, engine).await;
        });
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn applications_update_notes(
    state: State<'_, AppState>,
    id: String,
    notes: String,
) -> Result<(), String> {
    db::update_application_notes(&state.pool, &id, &notes)
        .await
        .map_err(|e| format!("Database error updating notes: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn pipeline_start_discovery(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<JobPostingDto>, String> {
    let task_id = format!("task_disc_{}", uuid::Uuid::new_v4().simple());
    let _ = db::create_task(&state.pool, &task_id, "discover", "{}").await;
    let _ = app_handle.emit(
        "task:progress",
        json!({ "taskId": task_id, "stage": "discover", "pct": 10, "message": "Searching boards..." }),
    );

    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "No candidate profile found.".to_string())?;

    let mut titles: Vec<String> = profile
        .target_titles
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if titles.is_empty() {
        if let Some(first_exp) = profile.experiences.first() {
            if let Some(ref exp_title) = first_exp.title {
                let trimmed = exp_title.trim();
                if !trimmed.is_empty() {
                    titles.push(trimmed.to_string());
                }
            }
        }
    }
    let skills: Vec<String> = profile
        .skills
        .iter()
        .map(|s| s.name.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let search_res = jobs_search(
        state.clone(),
        JobsSearchQueryDto {
            keywords: None,
            titles: if titles.is_empty() {
                None
            } else {
                Some(titles)
            },
            skills: if skills.is_empty() {
                None
            } else {
                Some(skills)
            },
            locations: None,
            remote_only: None,
            company: None,
            ats_type: None,
            limit: Some(300),
            career_track: None,
            degrees: None,
        },
    )
    .await?;

    if !search_res.sources.is_empty()
        && search_res.sources.iter().all(|s| s.status == "failed")
        && search_res.jobs.is_empty()
    {
        let err_msg =
            "All job sources failed to respond. Check your internet connection and try again.";
        let _ = db::update_task_status(&state.pool, &task_id, "failed", None, Some(err_msg)).await;
        return Err(err_msg.to_string());
    }

    let _ = db::update_task_status(&state.pool, &task_id, "done", None, None).await;
    let _ = app_handle.emit(
        "task:progress",
        json!({ "taskId": task_id, "stage": "discover", "pct": 100, "message": "Discovery complete" }),
    );
    Ok(filter_discovery_results(search_res.jobs))
}

/// Documents prepared for one application.
#[derive(Debug, Default, Clone)]
pub(crate) struct PreparedDocuments {
    pub resume_path: Option<String>,
    pub cover_letter_text: Option<String>,
    pub cover_letter_path: Option<String>,
    pub error: Option<String>,
}

/// Minimal printable page for a cover letter (paragraphs from blank lines, RTL for Persian).
pub(crate) fn cover_letter_html(text: &str, applicant: &str, rtl: bool) -> String {
    let escape = |s: &str| {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    };
    let paragraphs: String = text
        .split("\n\n")
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(|p| format!("<p>{}</p>", escape(p).replace('\n', "<br>")))
        .collect();
    let (dir, align) = if rtl {
        ("rtl", "right")
    } else {
        ("ltr", "left")
    };
    format!(
        "<!doctype html><html dir=\"{dir}\"><head><meta charset=\"utf-8\"><title>{title}</title><style>\
         body{{font-family:Inter,Vazirmatn,Segoe UI,Arial,sans-serif;font-size:11.5pt;line-height:1.55;color:#111;margin:22mm 20mm;text-align:{align}}}\
         h1{{font-size:15pt;margin:0 0 14pt}}p{{margin:0 0 10pt}}</style></head>\
         <body><h1>{name}</h1>{paragraphs}</body></html>",
        title = escape(&format!("{applicant} - Cover Letter")),
        name = escape(applicant),
    )
}

/// Tailors the résumé and writes the cover letter for one job: résumé PDF, cover letter text and
/// a cover letter PDF for forms that ask for a file ("Cover letter", "Additional attachments").
pub(crate) async fn prepare_job_documents(
    engine: &crate::engine::EngineClient,
    profile: &UserProfileDto,
    job: &JobPostingDto,
) -> PreparedDocuments {
    let mut docs = PreparedDocuments::default();
    let rtl = job
        .description_markdown
        .chars()
        .any(|c| ('\u{0600}'..='\u{06FF}').contains(&c));
    let doc_lang = if rtl { "fa" } else { "en" };
    let tailor_res = match engine
        .request(
            "documents.tailor",
            json!({ "profile": profile, "job": job, "templateId": "ats-clean", "language": doc_lang }),
        )
        .await
    {
        Ok(v) => v,
        Err(e) => {
            docs.error = Some(format!("Document tailoring failed: {}", e));
            return docs;
        }
    };
    docs.cover_letter_text = tailor_res
        .get("coverLetterText")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    match tailor_res.get("resumeHtml").and_then(|v| v.as_str()) {
        Some(html) => match engine
            .request(
                "documents.exportPdf",
                json!({ "html": html, "filename": format!("tailored_{}.pdf", job.id) }),
            )
            .await
        {
            Ok(pdf_val) => {
                docs.resume_path = extract_export_pdf_path(&pdf_val);
                if docs.resume_path.is_none() {
                    docs.error =
                        Some("Tailored résumé PDF export returned no output path.".to_string());
                }
            }
            Err(e) => docs.error = Some(format!("Tailored résumé PDF export failed: {}", e)),
        },
        None => docs.error = Some("Tailored résumé HTML was empty.".to_string()),
    }

    if let Some(text) = docs.cover_letter_text.clone() {
        let applicant = profile.contact.full_name.clone().unwrap_or_default();
        let html = cover_letter_html(&text, applicant.trim(), rtl);
        match engine
            .request(
                "documents.exportPdf",
                json!({ "html": html, "filename": format!("cover_letter_{}.pdf", job.id) }),
            )
            .await
        {
            Ok(pdf_val) => docs.cover_letter_path = extract_export_pdf_path(&pdf_val),
            Err(e) => {
                // The text still fills cover-letter text boxes; only file fields lose it.
                tracing::warn!(job_id = %job.id, error = %e, "Cover letter PDF export failed");
            }
        }
    }
    docs
}

pub(crate) fn extract_export_pdf_path(pdf_val: &serde_json::Value) -> Option<String> {
    pdf_val
        .get("outputPath")
        .and_then(|v| v.as_str())
        .or_else(|| pdf_val.get("filePath").and_then(|v| v.as_str()))
        .or_else(|| pdf_val.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
}

#[tauri::command]
#[specta::specta]
pub async fn pipeline_cancel(state: State<'_, AppState>) -> Result<(), String> {
    state
        .pipeline_cancelled
        .store(true, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn applications_prepare(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    job_ids: Vec<String>,
) -> Result<Vec<ApplicationRecordDto>, String> {
    state
        .pipeline_cancelled
        .store(false, std::sync::atomic::Ordering::SeqCst);
    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "No candidate profile found.".to_string())?;

    let mut prepared = Vec::new();
    let total = job_ids.len().max(1);

    for (idx, job_id) in job_ids.iter().enumerate() {
        if state
            .pipeline_cancelled
            .load(std::sync::atomic::Ordering::SeqCst)
        {
            break;
        }
        let task_id = format!("task_prep_{}", uuid::Uuid::new_v4().simple());
        if let Err(e) = db::create_task(
            &state.pool,
            &task_id,
            "tailor",
            &json!({ "jobId": job_id }).to_string(),
        )
        .await
        {
            tracing::warn!(job_id = %job_id, error = %e, "Failed to persist tailor task row");
        }
        let pct = ((idx + 1) * 100) / total;
        let _ = app_handle.emit(
            "task:progress",
            json!({ "taskId": task_id, "appId": job_id, "stage": "tailor", "pct": pct, "message": "Tailoring documents..." }),
        );

        let mut docs = PreparedDocuments::default();
        match db::get_job_by_id(&state.pool, job_id).await {
            Ok(Some(job)) => docs = prepare_job_documents(&state.engine, &profile, &job).await,
            Ok(None) => docs.error = Some(format!("Job '{}' not found in local database.", job_id)),
            Err(e) => docs.error = Some(format!("Database error loading job '{}': {}", job_id, e)),
        }
        let prep_error = docs.error.clone();

        let created = applications_create(
            state.clone(),
            job_id.clone(),
            "review".to_string(),
            docs.resume_path.clone(),
            docs.cover_letter_text.clone(),
        )
        .await?;
        if let Err(e) = db::set_application_documents(
            &state.pool,
            &created.id,
            docs.resume_path.as_deref(),
            docs.cover_letter_text.as_deref(),
            docs.cover_letter_path.as_deref(),
        )
        .await
        {
            tracing::warn!(app_id = %created.id, error = %e, "Failed to store prepared documents");
        }

        if let Some(ref err_msg) = prep_error {
            tracing::error!(job_id = %job_id, error = %err_msg, "applications_prepare failed tailoring/PDF export");
            let _ = app_handle.emit(
                "task:progress",
                json!({ "taskId": task_id, "appId": created.id, "stage": "error", "pct": pct, "message": err_msg, "error": err_msg }),
            );
            let _ = db::update_application_review_outcome(
                &state.pool,
                &created.id,
                "needs_user",
                Some("tailoring_failed"),
                Some(err_msg),
                "[]",
            )
            .await;
            let _ =
                db::update_task_status(&state.pool, &task_id, "failed", None, Some(err_msg)).await;
            let updated = db::get_application_by_id(&state.pool, &created.id)
                .await
                .map_err(|e| format!("DB error: {}", e))?
                .unwrap_or(created);
            prepared.push(updated);
        } else {
            let _ = application_fsm::transition_application(
                &state.pool,
                &created.id,
                application_fsm::AppTransitionEvent::PrepareKit,
                Some(&app_handle),
            )
            .await;
            let _ = db::update_task_status(&state.pool, &task_id, "done", None, None).await;
            prepared.push(created);
        }
    }

    Ok(prepared)
}

#[tauri::command]
#[specta::specta]
pub async fn applications_close_all(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let res = state
        .engine
        .request("application.closeAll", json!({}))
        .await?;
    let closed_count = res.get("closedCount").and_then(|v| v.as_i64()).unwrap_or(0);
    let _ = app_handle.emit("app:application-updated", json!({ "closedAll": true }));
    Ok(closed_count)
}

pub(crate) fn promote_next_ready_to_fill<'a>(
    app_handle: tauri::AppHandle,
    pool: db::DbPool,
    engine: std::sync::Arc<crate::engine::EngineClient>,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + 'a>> {
    Box::pin(async move {
        if let Ok(Some(next_id)) = db::claim_next_ready_to_fill_application(&pool).await {
            if let Ok(Some(row)) = db::get_application_by_id(&pool, &next_id).await {
                let _ = app_handle.emit("app:application-updated", &row);
            }
            if let Err(e) =
                execute_review_internal(app_handle.clone(), pool.clone(), engine, next_id.clone())
                    .await
            {
                tracing::warn!(app_id = %next_id, error = %e, "Failed to auto-promote next ready_to_fill application");
            }
        }
    })
}

#[tauri::command]
#[specta::specta]
pub async fn applications_fill(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    app_ids: Vec<String>,
) -> Result<Vec<ApplicationRecordDto>, String> {
    if app_ids.is_empty() {
        return Ok(Vec::new());
    }
    if state
        .pipeline_cancelled
        .load(std::sync::atomic::Ordering::SeqCst)
    {
        return Ok(Vec::new());
    }

    // B2: One review window at a time. Fill ONLY the first application visibly; queue the rest as 'ready_to_fill'.
    let first_id = app_ids[0].clone();
    let rest_ids: Vec<String> = app_ids[1..].to_vec();
    if !rest_ids.is_empty() {
        let _ = db::mark_applications_ready_to_fill(&state.pool, &rest_ids).await;
        for q_id in &rest_ids {
            if let Ok(Some(q_app)) = db::get_application_by_id(&state.pool, q_id).await {
                let _ = app_handle.emit("app:application-updated", &q_app);
            }
        }
    }

    let _ = app_handle.emit(
        "task:progress",
        json!({ "taskId": first_id, "appId": first_id, "stage": "fill", "pct": 100, "message": "Opening review window..." }),
    );
    let first_res = execute_review_internal(
        app_handle.clone(),
        state.pool.clone(),
        state.engine.clone(),
        first_id,
    )
    .await?;

    let mut results = vec![first_res];
    for q_id in &rest_ids {
        if let Ok(Some(q_app)) = db::get_application_by_id(&state.pool, q_id).await {
            results.push(q_app);
        }
    }
    Ok(results)
}

#[tauri::command]
#[specta::specta]
pub async fn applications_execute_review(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ApplicationRecordDto, String> {
    execute_review_internal(app_handle, state.pool.clone(), state.engine.clone(), id).await
}

/// What `jobs.checkOpen` needs to find a posting on its board.
pub(crate) fn posting_check_params(job: &JobPostingDto) -> serde_json::Value {
    json!({
        "job": {
            "id": job.id,
            "atsType": job.ats_type,
            "canonicalUrl": job.canonical_url,
            "applyUrl": job.apply_url,
            "expiresAt": job.expires_at,
        }
    })
}

pub(crate) fn closed_posting_message(company: &str, reason: &str) -> String {
    format!(
        "This posting is no longer open on {}'s job board ({}), so it was skipped.",
        company, reason
    )
}

pub(crate) async fn execute_review_internal(
    app_handle: tauri::AppHandle,
    pool: db::DbPool,
    engine: std::sync::Arc<crate::engine::EngineClient>,
    id: String,
) -> Result<ApplicationRecordDto, String> {
    // B5: Clear previous stop reason/message on retry
    let _ = db::update_application_review_outcome(&pool, &id, "filling", None, None, "[]").await;

    let app = db::get_application_by_id(&pool, &id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| format!("Application '{}' not found", id))?;

    let profile = db::get_profile(&pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "Profile not found".to_string())?;

    let job = db::get_job_by_id(&pool, &app.job_id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "Job not found".to_string())?;

    // A posting can close after it was found (the list keeps jobs for 14 days): ask the
    // employer's board first and skip a closed one instead of opening a dead form. If the
    // check itself fails (offline, slow board), the application goes ahead as before.
    match engine
        .request("jobs.checkOpen", posting_check_params(&job))
        .await
    {
        Ok(v) if v.get("status").and_then(|s| s.as_str()) == Some("closed") => {
            let reason = v.get("reason").and_then(|s| s.as_str()).unwrap_or("closed");
            let message = closed_posting_message(&job.company, reason);
            tracing::info!(app_id = %app.id, job_id = %job.id, reason, "Posting is closed; skipping");
            let _ = db::set_job_status(&pool, &job.id, "closed").await;
            if let Err(db_err) = db::update_application_review_outcome(
                &pool,
                &app.id,
                "failed",
                Some("job_closed"),
                Some(&message),
                "[]",
            )
            .await
            {
                tracing::warn!(app_id = %app.id, error = %db_err, "Failed to record a closed posting");
            }
            if let Ok(Some(row)) = db::get_application_by_id(&pool, &app.id).await {
                let _ = app_handle.emit("app:application-updated", &row);
            }
            spawn_promote_next_unless_stopped(&app_handle, &pool, &engine);
            return Err(message);
        }
        Ok(_) => {}
        Err(e) => {
            tracing::warn!(job_id = %job.id, error = %e, "Could not check whether the posting is still open; continuing");
        }
    }

    // Applications prepared before documents were stored have none: prepare them now, so the
    // form gets the tailored résumé and a cover letter file instead of the original CV only.
    let mut app = app;
    if app.tailored_resume_path.is_none() || app.cover_letter_path.is_none() {
        let docs = prepare_job_documents(&engine, &profile, &job).await;
        if let Some(err) = &docs.error {
            tracing::warn!(app_id = %app.id, error = %err, "Preparing documents before filling failed");
        }
        let _ = db::set_application_documents(
            &pool,
            &app.id,
            docs.resume_path.as_deref(),
            docs.cover_letter_text.as_deref(),
            docs.cover_letter_path.as_deref(),
        )
        .await;
        app.tailored_resume_path = app.tailored_resume_path.or(docs.resume_path);
        app.cover_letter_text = app.cover_letter_text.or(docs.cover_letter_text);
        app.cover_letter_path = app.cover_letter_path.or(docs.cover_letter_path);
    }

    // Create a task record in SQLite
    let task_id = format!("task_review_{}", uuid::Uuid::new_v4().simple());
    let _ = db::create_task(
        &pool,
        &task_id,
        "application_review",
        &serde_json::to_string(&app).unwrap_or_default(),
    )
    .await;

    let window_bounds = app_handle.get_webview_window("main").and_then(|win| {
        let pos = win.outer_position().ok()?;
        let size = win.outer_size().ok()?;
        Some(json!({
            "x": pos.x + size.width as i32 + 12,
            "y": pos.y,
            "width": 820,
            "height": size.height.max(700)
        }))
    });

    // Fall back to the most recent staged CV (.pdf / .docx) in sources/ if no tailored resume is attached yet
    let resolved_resume_path: Option<String> = app.tailored_resume_path.clone().or_else(|| {
        let sources_dir = app_handle.path().app_data_dir().ok()?.join("sources");
        let entries = std::fs::read_dir(sources_dir).ok()?;
        entries
            .filter_map(|e| e.ok())
            .filter(|e| {
                e.path()
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "pdf" | "docx"))
                    .unwrap_or(false)
            })
            .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
            .map(|e| e.path().to_string_lossy().to_string())
    });

    // Call engine sidecar RPC application.execute (which runs Playwright in Review mode)
    let answers = build_fill_answers(&pool).await;
    let mut params = json!({
        "id": app.id,
        "job": job,
        "profile": profile_with_credentials(&pool, &profile).await,
        "mode": "review",
        "resumePath": resolved_resume_path,
        "coverLetterText": app.cover_letter_text,
        "coverLetterPath": app.cover_letter_path,
        "answers": answers,
        "academic": academic_fill_context(&pool).await,
        "documents": documents_fill_context(&pool, Some(&profile)).await
    });
    if let Some(bounds) = window_bounds {
        params["windowBounds"] = bounds;
    }

    let res = match engine.request("application.execute", params).await {
        Ok(v) => v,
        Err(e) => {
            let _ = db::update_task_status(&pool, &task_id, "failed", None, Some(&e)).await;
            // Never leave the row in 'filling' (it would look like an open window and stall
            // the queue): record the skip, close any half-open window, and move on.
            tracing::warn!(app_id = %app.id, error = %e, "application.execute failed; skipping to next");
            if let Err(cancel_err) = engine
                .request("application.cancel", json!({ "id": app.id }))
                .await
            {
                tracing::debug!(app_id = %app.id, error = %cancel_err, "No engine session to close after failure");
            }
            let skip_message = format!("Skipped automatically: {}", e);
            if let Err(db_err) = db::update_application_review_outcome(
                &pool,
                &app.id,
                "failed",
                Some("browser_error"),
                Some(&skip_message),
                "[]",
            )
            .await
            {
                tracing::warn!(app_id = %app.id, error = %db_err, "Failed to record skipped application");
            }
            if let Ok(Some(row)) = db::get_application_by_id(&pool, &app.id).await {
                let _ = app_handle.emit("app:application-updated", &row);
            }
            spawn_promote_next_unless_stopped(&app_handle, &pool, &engine);
            return Err(e);
        }
    };

    let _ = db::update_task_status(
        &pool,
        &task_id,
        "done",
        Some(&serde_json::to_string(&res).unwrap_or_default()),
        None,
    )
    .await;

    let raw_screenshot: Option<String> = res
        .get("screenshotBeforeSubmit")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let screenshot = save_screenshot_to_disk(&app_handle, &app.id, "before_submit", raw_screenshot);

    let mut checklist_val = res.get("reviewChecklist").cloned().unwrap_or(json!([]));
    if app.tailored_resume_path.is_none() && resolved_resume_path.is_some() {
        if let Some(arr) = checklist_val.as_array_mut() {
            arr.push(json!({
                "id": "fallback_original_cv",
                "label": "Résumé file",
                "value": resolved_resume_path.as_deref().unwrap_or("original_cv"),
                "status": "warning",
                "source": "profile",
                "note": "Tailored résumé PDF was unavailable; original uploaded CV was attached instead."
            }));
        }
    }
    let checklist_json = serde_json::to_string(&checklist_val).unwrap_or_else(|_| "[]".to_string());

    let mapped_status = map_execute_status_with_queue(&res);
    let stop_reason = res
        .get("stopReason")
        .and_then(|v| v.as_str())
        .filter(|s| *s != "none");
    let stop_message = res.get("stopMessage").and_then(|v| v.as_str());
    let missing_fields_val = missing_required_fields(&res);
    let missing_fields_json =
        serde_json::to_string(&missing_fields_val).unwrap_or_else(|_| "[]".to_string());

    let step_id = format!("step_{}", uuid::Uuid::new_v4().simple());
    db::record_application_step(
        &pool,
        &step_id,
        &app.id,
        "review_ready",
        mapped_status,
        &checklist_json,
        screenshot.as_deref(),
    )
    .await
    .map_err(|e| format!("DB error recording step: {}", e))?;

    let step = batch_step_after_fill(mapped_status);
    if step == BatchStep::CloseAndAdvance {
        // The engine keeps a 'needs_user' window open; in a batch that would block every
        // queued application, so close it and keep the reason for a later Retry.
        if let Err(e) = engine
            .request("application.cancel", json!({ "id": app.id }))
            .await
        {
            tracing::warn!(app_id = %app.id, error = %e, "Failed to close review window before skipping");
        }
    }
    let stored_status = if step == BatchStep::CloseAndAdvance {
        "failed"
    } else {
        mapped_status
    };
    tracing::info!(app_id = %app.id, status = stored_status, reason = ?stop_reason, "Fill attempt finished");

    db::update_application_review_outcome(
        &pool,
        &app.id,
        stored_status,
        stop_reason,
        stop_message,
        &missing_fields_json,
    )
    .await
    .map_err(|e| format!("DB error updating application review outcome: {}", e))?;

    let updated = db::get_application_by_id(&pool, &app.id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "Failed to reload updated application".to_string())?;
    let _ = app_handle.emit("app:application-updated", &updated);

    if matches!(step, BatchStep::CloseAndAdvance | BatchStep::Advance) {
        spawn_promote_next_unless_stopped(&app_handle, &pool, &engine);
    }

    Ok(updated)
}

/// What the review queue does after one fill attempt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BatchStep {
    /// A filled form is waiting for the user's Submit or Skip; keep its window open.
    WaitForUser,
    /// Queued behind another open window; nothing to do until that one finishes.
    Queued,
    /// The engine left a window open that cannot be completed automatically (no form,
    /// sign-in page, unknown required answers): close it, keep the reason, open the next.
    CloseAndAdvance,
    /// The engine already closed the window (failed or submitted): open the next.
    Advance,
}

pub(crate) fn batch_step_after_fill(mapped_status: &str) -> BatchStep {
    match mapped_status {
        "needs_review" => BatchStep::WaitForUser,
        "ready_to_fill" => BatchStep::Queued,
        "needs_user" => BatchStep::CloseAndAdvance,
        _ => BatchStep::Advance,
    }
}

/// Opens the next queued application in the background unless the user pressed Stop.
pub(crate) fn spawn_promote_next_unless_stopped(
    app_handle: &tauri::AppHandle,
    pool: &db::DbPool,
    engine: &std::sync::Arc<crate::engine::EngineClient>,
) {
    let stopped = app_handle
        .try_state::<AppState>()
        .map(|s| {
            s.pipeline_cancelled
                .load(std::sync::atomic::Ordering::SeqCst)
        })
        .unwrap_or(false);
    if stopped {
        tracing::info!("Batch stopped by user; not opening the next queued application");
        return;
    }
    let (handle, pool, engine) = (app_handle.clone(), pool.clone(), engine.clone());
    tauri::async_runtime::spawn(async move {
        promote_next_ready_to_fill(handle, pool, engine).await;
    });
}

/// Required questions still unanswered after a fill. The engine's application record has no
/// `missingRequiredFields`, so the list is taken from the checklist (empty or failed required
/// items) when the reply does not carry one; otherwise the batch panel showed "Ready" and a
/// Submit that could only fail.
pub(crate) fn missing_required_fields(res: &serde_json::Value) -> serde_json::Value {
    if let Some(list) = res
        .get("missingRequiredFields")
        .and_then(|v| v.as_array())
        .filter(|l| !l.is_empty())
    {
        return json!(list);
    }
    let labels: Vec<String> = res
        .get("reviewChecklist")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter(|i| {
                    let status = i.get("status").and_then(|s| s.as_str()).unwrap_or("");
                    let required = i
                        .get("required")
                        .and_then(|r| r.as_bool())
                        .unwrap_or(status == "empty_required");
                    status == "empty_required" || (status == "failed" && required)
                })
                .filter_map(|i| i.get("label").and_then(|l| l.as_str()).map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    json!(labels)
}

/// Saved-answer keys for common screening questions ("Common questions" in Preferences).
pub(crate) const SCREENING_ANSWER_KEYS: [&str; 18] = [
    "work_authorization",
    "visa_sponsorship",
    "age_18",
    "how_heard",
    "relocation",
    "onsite",
    "notice_period",
    "salary",
    "years_of_experience",
    "government_official",
    "government_relative",
    "referral",
    "pronouns",
    "us_person",
    "security_clearance",
    "employee_relative",
    "travel",
    "preferred_name",
];

/// Answers the applicant saved, in the shape the engine's form mapper reads: the structured
/// "Common questions" (`pref.answers`), the free-form answer bank (`pref.answerBank`, question
/// text -> answer) and the older single fields (`pref.salaryFloor`, `pref.noticePeriod`).
pub(crate) fn fill_answers_from_settings(
    settings: &HashMap<String, String>,
) -> serde_json::Map<String, serde_json::Value> {
    let mut out = serde_json::Map::new();
    if let Some(raw) = settings.get("pref.answerBank") {
        if let Ok(rows) = serde_json::from_str::<Vec<serde_json::Value>>(raw) {
            for row in rows {
                let q = row
                    .get("question")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let a = row
                    .get("answer")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                if !q.is_empty() && !a.is_empty() {
                    out.insert(q.to_string(), json!(a));
                }
            }
        }
    }
    let trimmed = |key: &str| {
        settings
            .get(key)
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    if let Some(v) = trimmed("pref.salaryFloor") {
        out.insert("salary".into(), json!(v));
    }
    if let Some(v) = trimmed("pref.noticePeriod") {
        out.insert("notice_period".into(), json!(v));
    }
    if let Some(v) = trimmed("pref.workAuth") {
        // Older free-text field; only a plain yes/no can answer the yes/no question.
        if v.eq_ignore_ascii_case("yes") || v.eq_ignore_ascii_case("no") {
            out.insert("work_authorization".into(), json!(v));
        }
    }
    if let Some(raw) = settings.get("pref.answers") {
        if let Ok(serde_json::Value::Object(map)) = serde_json::from_str::<serde_json::Value>(raw) {
            for (k, v) in map {
                if let Some(s) = v.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                    out.insert(k, json!(s));
                }
            }
        }
    }
    out
}

pub(crate) async fn build_fill_answers(
    pool: &db::DbPool,
) -> serde_json::Map<String, serde_json::Value> {
    let settings = db::get_all_settings(pool).await.unwrap_or_default();
    fill_answers_from_settings(&settings)
}

/// Saves answers given in the app for next time: common questions under their key, profile
/// links into the profile, other questions into the answer bank. Consents and demographic
/// questions are never remembered.
async fn remember_answers(
    pool: &db::DbPool,
    answers: &[&AnswerFieldInputDto],
) -> Result<(), String> {
    let settings = db::get_all_settings(pool)
        .await
        .map_err(|e| format!("DB error reading settings: {}", e))?;
    let mut structured: serde_json::Map<String, serde_json::Value> = settings
        .get("pref.answers")
        .and_then(|r| serde_json::from_str::<serde_json::Value>(r).ok())
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    let mut bank: Vec<serde_json::Value> = settings
        .get("pref.answerBank")
        .and_then(|r| serde_json::from_str(r).ok())
        .unwrap_or_default();
    let (mut structured_changed, mut bank_changed) = (false, false);

    for a in answers {
        let value = a.value.trim();
        if value.is_empty() {
            continue;
        }
        let canonical = a.canonical_field.as_deref().unwrap_or("");
        if canonical == "consent" || canonical.starts_with("eeo_") {
            continue;
        }
        if SCREENING_ANSWER_KEYS.contains(&canonical) {
            structured.insert(canonical.to_string(), json!(value));
            structured_changed = true;
            continue;
        }
        let link_key = match canonical {
            "linkedin" => Some(db::PROFILE_LINK_KEYS[0]),
            "github" => Some(db::PROFILE_LINK_KEYS[1]),
            "portfolio" => Some(db::PROFILE_LINK_KEYS[2]),
            _ => None,
        };
        if let Some(key) = link_key {
            db::set_setting(pool, key, value)
                .await
                .map_err(|e| format!("DB error saving link: {}", e))?;
            continue;
        }
        if !canonical.is_empty() {
            // Other profile facts (name, phone, employer...) belong in the profile itself.
            continue;
        }
        let Some(label) = a.label.as_deref().map(str::trim).filter(|l| !l.is_empty()) else {
            continue;
        };
        let existing = bank.iter_mut().find(|r| {
            r.get("question")
                .and_then(|q| q.as_str())
                .map(|q| q.trim().eq_ignore_ascii_case(label))
                .unwrap_or(false)
        });
        match existing {
            Some(row) => row["answer"] = json!(value),
            None => bank.push(json!({ "question": label, "answer": value })),
        }
        bank_changed = true;
    }
    if structured_changed {
        db::set_setting(
            pool,
            "pref.answers",
            &serde_json::Value::Object(structured).to_string(),
        )
        .await
        .map_err(|e| format!("DB error saving answers: {}", e))?;
    }
    if bank_changed {
        db::set_setting(
            pool,
            "pref.answerBank",
            &serde_json::Value::Array(bank).to_string(),
        )
        .await
        .map_err(|e| format!("DB error saving answer bank: {}", e))?;
    }
    Ok(())
}

/// Fills questions on the open review window with answers the applicant typed or picked in the
/// app, optionally remembers them for later forms, and stores the refreshed checklist.
#[tauri::command]
#[specta::specta]
pub async fn applications_answer_fields(
    state: State<'_, AppState>,
    id: String,
    answers: Vec<AnswerFieldInputDto>,
    remember: bool,
) -> Result<AnswerFieldsResultDto, String> {
    if answers.is_empty() {
        return Err("No answers to fill".to_string());
    }
    let payload: Vec<serde_json::Value> = answers
        .iter()
        .map(|a| json!({ "fieldId": a.field_id, "label": a.label, "value": a.value }))
        .collect();
    let res = state
        .engine
        .request(
            "application.answerFields",
            json!({ "id": id, "answers": payload }),
        )
        .await?;
    let result: AnswerFieldsResultDto = serde_json::from_value(res.clone())
        .map_err(|e| format!("Unexpected reply from the form engine: {}", e))?;

    if remember {
        let filled: Vec<&AnswerFieldInputDto> = answers
            .iter()
            .filter(|a| {
                result
                    .results
                    .iter()
                    .any(|r| r.field_id == a.field_id && r.ok)
            })
            .collect();
        remember_answers(&state.pool, &filled).await?;
    }

    let checklist_json =
        serde_json::to_string(&res.get("reviewChecklist").cloned().unwrap_or(json!([])))
            .unwrap_or_else(|_| "[]".to_string());
    let step_id = format!("step_{}", uuid::Uuid::new_v4().simple());
    db::record_application_step(
        &state.pool,
        &step_id,
        &id,
        "answers_filled",
        "needs_review",
        &checklist_json,
        None,
    )
    .await
    .map_err(|e| format!("DB error recording step: {}", e))?;
    let missing_json =
        serde_json::to_string(&result.missing_required_fields).unwrap_or_else(|_| "[]".to_string());
    let message = (!result.missing_required_fields.is_empty()).then(|| {
        format!(
            "Please provide answers for required fields: {}",
            result.missing_required_fields.join(", ")
        )
    });
    let reason = message.as_ref().map(|_| "unknown_required_field");
    db::update_application_review_outcome(
        &state.pool,
        &id,
        "needs_review",
        reason,
        message.as_deref(),
        &missing_json,
    )
    .await
    .map_err(|e| format!("DB error updating application: {}", e))?;
    Ok(result)
}

/// User chose "Skip" on a filled form: close its window, keep it for later, open the next.
#[tauri::command]
#[specta::specta]
pub async fn applications_skip_review(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ApplicationRecordDto, String> {
    if let Err(e) = state
        .engine
        .request("application.cancel", json!({ "id": id }))
        .await
    {
        tracing::debug!(app_id = %id, error = %e, "No engine session to close on skip");
    }
    db::update_application_review_outcome(&state.pool, &id, "saved", None, None, "[]")
        .await
        .map_err(|e| format!("DB error skipping application: {}", e))?;
    let updated = db::get_application_by_id(&state.pool, &id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| format!("Application '{}' not found", id))?;
    let _ = app_handle.emit("app:application-updated", &updated);
    tracing::info!(app_id = %id, "User skipped review; opening next queued application");
    spawn_promote_next_unless_stopped(&app_handle, &state.pool, &state.engine);
    Ok(updated)
}

pub(crate) fn map_execute_status_with_queue(res: &serde_json::Value) -> &'static str {
    match res.get("status").and_then(|v| v.as_str()) {
        Some("needs_review") => "needs_review",
        Some("needs_user") => "needs_user",
        Some("ready_to_fill") => "ready_to_fill",
        Some("submitted") => "submitted_unverified",
        _ => "failed",
    }
}

pub(crate) fn map_execute_status(res: &serde_json::Value) -> &'static str {
    map_execute_status_with_queue(res)
}

/// The engine left the browser window open for the user after Submit (no confirmation seen, or
/// no Submit button found): the stop reason and message to record, or None for other outcomes.
pub(crate) fn submit_needs_user(
    res: &serde_json::Value,
) -> Option<(Option<String>, Option<String>)> {
    if res.get("status").and_then(|v| v.as_str()) != Some("needs_user") {
        return None;
    }
    let text = |key: &str| res.get(key).and_then(|v| v.as_str()).map(str::to_string);
    Some((text("stopReason"), text("stopMessage")))
}

pub(crate) fn map_submit_outcome(
    res: &serde_json::Value,
) -> Result<(&'static str, Option<String>), String> {
    if res.get("refilled").and_then(|v| v.as_bool()) == Some(true)
        || res.get("status").and_then(|v| v.as_str()) == Some("needs_review")
    {
        return Err("Form session expired and was refilled; please review the updated form before submitting.".to_string());
    }

    match res.get("status").and_then(|v| v.as_str()) {
        Some("submitted") | Some("applied") => {
            let screenshot = res
                .get("screenshotConfirmation")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let has_confirmation = screenshot.as_deref().is_some_and(|s| !s.is_empty())
                || res
                    .get("confirmationText")
                    .and_then(|v| v.as_str())
                    .is_some_and(|s| !s.is_empty());
            if has_confirmation {
                Ok(("submitted_verified", screenshot))
            } else {
                Ok(("submitted_unverified", screenshot))
            }
        }
        other => {
            let msg = res
                .get("stopMessage")
                .and_then(|v| v.as_str())
                .unwrap_or("Submission did not succeed");
            Err(format!(
                "Submission failed (engine status: {}): {}",
                other.unwrap_or("unknown"),
                msg
            ))
        }
    }
}

#[tauri::command]
#[specta::specta]
pub async fn applications_resume(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ApplicationRecordDto, String> {
    let profile = db::get_profile(&state.pool)
        .await
        .map_err(|e| format!("DB error: {}", e))?;

    let res = state
        .engine
        .request(
            "application.resume",
            json!({
                "id": id,
                "profile": profile,
                "answers": build_fill_answers(&state.pool).await,
            }),
        )
        .await?;

    let status = map_execute_status(&res);
    let stop_reason = res
        .get("stopReason")
        .and_then(|v| v.as_str())
        .unwrap_or("none");
    let stop_message = res.get("stopMessage").and_then(|v| v.as_str());
    let checklist_val = res.get("reviewChecklist").cloned().unwrap_or(json!([]));
    let checklist_json = serde_json::to_string(&checklist_val).unwrap_or_else(|_| "[]".to_string());
    let missing_fields_val = missing_required_fields(&res);
    let missing_fields_json =
        serde_json::to_string(&missing_fields_val).unwrap_or_else(|_| "[]".to_string());

    let screenshot_before = save_screenshot_to_disk(
        &app_handle,
        &id,
        "before",
        res.get("screenshotBeforeSubmit")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
    );
    let step_id = format!("step_{}", uuid::Uuid::new_v4().simple());
    db::record_application_step(
        &state.pool,
        &step_id,
        &id,
        "resume_review",
        status,
        &checklist_json,
        screenshot_before.as_deref(),
    )
    .await
    .map_err(|e| format!("DB error recording step: {}", e))?;

    db::update_application_review_outcome(
        &state.pool,
        &id,
        status,
        if stop_reason == "none" {
            None
        } else {
            Some(stop_reason)
        },
        stop_message,
        &missing_fields_json,
    )
    .await
    .map_err(|e| format!("DB update error: {}", e))?;

    let updated = db::get_application_by_id(&state.pool, &id)
        .await
        .map_err(|e| format!("DB fetch error: {}", e))?
        .ok_or_else(|| format!("Application '{}' disappeared", id))?;
    let _ = app_handle.emit("app:application-updated", &updated);
    Ok(updated)
}

#[tauri::command]
#[specta::specta]
pub async fn applications_submit_reviewed(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ApplicationRecordDto, String> {
    let mut app = db::get_application_by_id(&state.pool, &id)
        .await
        .map_err(|e| format!("DB error: {}", e))?
        .ok_or_else(|| "Application not found".to_string())?;

    if app.status == "submitted_verified"
        || app.status == "submitted_unverified"
        || app.status == "applied"
    {
        return Err(format!(
            "Application '{}' was already submitted ({}).",
            id, app.status
        ));
    }
    if app.status != "needs_review" {
        return Err(format!(
            "Cannot submit application '{}': status is '{}', expected 'needs_review'.",
            id, app.status
        ));
    }
    // The engine re-reads the live form before submitting and refuses while a required answer is
    // missing. The list stored at fill time is not checked here: the applicant may have answered
    // since (in the window or in the app), and a stale list made Submit fail for good.

    let attempt_id = uuid::Uuid::new_v4().to_string();
    db::set_submit_attempt_id(&state.pool, &id, &attempt_id)
        .await
        .map_err(|e| format!("DB error persisting submit attempt id: {}", e))?;
    app.submit_attempt_id = Some(attempt_id.clone());

    let profile = db::get_profile(&state.pool).await.ok().flatten();
    let job = db::get_job_by_id(&state.pool, &app.job_id)
        .await
        .ok()
        .flatten();

    let res = state
        .engine
        .request(
            "application.submitReviewed",
            json!({
                "id": id,
                "submitAttemptId": attempt_id,
                "profile": profile,
                "job": job,
                "tailoredResumePath": app.tailored_resume_path,
                "coverLetterText": app.cover_letter_text,
            }),
        )
        .await?;

    // The engine clicked Submit but saw no confirmation (or found no Submit button): the browser
    // window stays open for the user, so record that instead of reporting a failure.
    if let Some((stop_reason, stop_message)) = submit_needs_user(&res) {
        app.status = "needs_user".to_string();
        app.stop_reason = stop_reason;
        app.stop_message = stop_message;
        app.updated_at = chrono_lite_iso();
        db::create_or_update_application(&state.pool, &app)
            .await
            .map_err(|e| format!("Database error updating application: {}", e))?;
        let _ = app_handle.emit("app:application-updated", &app);
        return Ok(app);
    }

    let (new_status, raw_screenshot) = map_submit_outcome(&res)?;
    let screenshot = save_screenshot_to_disk(&app_handle, &app.id, "confirmation", raw_screenshot);

    app.status = new_status.to_string();
    app.submitted_at = Some(chrono_lite_iso());
    app.screenshot_confirmation = screenshot;
    app.stop_reason = None;
    app.stop_message = None;
    app.updated_at = chrono_lite_iso();

    db::create_or_update_application(&state.pool, &app)
        .await
        .map_err(|e| format!("Database error updating application: {}", e))?;

    let _ = app_handle.emit("app:application-updated", &app);
    spawn_promote_next_unless_stopped(&app_handle, &state.pool, &state.engine);

    Ok(app)
}

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------

#[tauri::command]
#[specta::specta]
pub async fn settings_get_all(
    state: State<'_, AppState>,
) -> Result<HashMap<String, String>, String> {
    db::get_all_settings(&state.pool)
        .await
        .map_err(|e| format!("Database error fetching settings: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn settings_set(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<(), String> {
    db::set_setting(&state.pool, &key, &value)
        .await
        .map_err(|e| format!("Database error saving setting: {}", e))
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct WipeSummaryDto {
    pub db_rows_deleted: i64,
    pub browsers_closed: i64,
    pub folders_removed: Vec<String>,
    pub models_removed: bool,
}

#[tauri::command]
#[specta::specta]
pub async fn settings_wipe_all_data(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    include_models: Option<bool>,
) -> Result<WipeSummaryDto, String> {
    state
        .pipeline_cancelled
        .store(true, std::sync::atomic::Ordering::SeqCst);

    let browsers_closed = match state
        .engine
        .request("application.closeAll", json!({}))
        .await
    {
        Ok(val) => val.get("closedCount").and_then(|v| v.as_i64()).unwrap_or(0),
        Err(_) => 0,
    };

    let remove_models = include_models.unwrap_or(false);
    if remove_models {
        let _ = state.engine.request("models.unloadAll", json!({})).await;
    }

    let db_rows_deleted = db::wipe_all_data(&state.pool)
        .await
        .map_err(|e| format!("Database error wiping data: {}", e))?;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve appDataDir: {}", e))?;

    let mut folders_removed = Vec::new();
    for folder in [
        "sources",
        "exports",
        "screenshots",
        "browser-sessions",
        "browser_sessions",
        "embeddings",
        "logs",
    ] {
        let dir = app_data_dir.join(folder);
        if dir.exists() && std::fs::remove_dir_all(&dir).is_ok() {
            folders_removed.push(folder.to_string());
        }
    }

    let mut models_removed = false;
    if remove_models {
        let models_dir = app_data_dir.join("models");
        if models_dir.exists() && std::fs::remove_dir_all(&models_dir).is_ok() {
            folders_removed.push("models".to_string());
            models_removed = true;
        }
    }

    Ok(WipeSummaryDto {
        db_rows_deleted,
        browsers_closed,
        folders_removed,
        models_removed,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn directory_check_update(
    state: State<'_, AppState>,
    current_version: String,
) -> Result<DirectoryUpdateCheckDto, String> {
    let res = state
        .engine
        .request(
            "directory.checkUpdate",
            json!({ "currentVersion": current_version }),
        )
        .await?;

    let has_update = res
        .get("hasUpdate")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let new_manifest = res.get("newManifest");
    let latest_version = new_manifest
        .and_then(|m| m.get("version"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let sha256 = new_manifest
        .and_then(|m| m.get("sha256"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Ok(DirectoryUpdateCheckDto {
        has_update,
        current_version,
        latest_version,
        sha256,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn models_get_status(state: State<'_, AppState>) -> Result<Vec<ModelStatusDto>, String> {
    let res = state.engine.request("models.getStatus", json!({})).await?;

    serde_json::from_value(res).map_err(|e| format!("Failed to parse model status: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn models_detect_hardware(
    state: State<'_, AppState>,
) -> Result<AiHardwareReportDto, String> {
    let res = state
        .engine
        .request("models.detectHardware", json!({}))
        .await?;

    serde_json::from_value(res).map_err(|e| format!("Failed to parse hardware report: {}", e))
}

#[tauri::command]
#[specta::specta]
pub async fn models_download(
    state: State<'_, AppState>,
    model_id: String,
) -> Result<ModelStatusDto, String> {
    let res = state
        .engine
        .request("models.download", json!({ "modelId": model_id }))
        .await?;

    serde_json::from_value(res)
        .map_err(|e| format!("Failed to parse model download response: {}", e))
}

/// Pauses a background model download; the next "Download" resumes from the saved chunks.
#[tauri::command]
#[specta::specta]
pub async fn models_download_cancel(
    state: State<'_, AppState>,
    model_id: String,
) -> Result<bool, String> {
    let res = state
        .engine
        .request("models.downloadCancel", json!({ "modelId": model_id }))
        .await?;
    Ok(res
        .get("cancelled")
        .and_then(|v| v.as_bool())
        .unwrap_or(false))
}

/// Downloads still running in the engine, so the UI can show them after navigating away.
#[tauri::command]
#[specta::specta]
pub async fn models_active_downloads(
    state: State<'_, AppState>,
) -> Result<Vec<ModelDownloadProgressDto>, String> {
    let res = state
        .engine
        .request("models.activeDownloads", json!({}))
        .await?;
    serde_json::from_value(res).map_err(|e| format!("Failed to parse active downloads: {}", e))
}

/// Most recent `max_lines` lines of the newest daily log file (app + engine stderr).
pub(crate) fn read_recent_log_lines(
    logs_dir: &std::path::Path,
    max_lines: usize,
) -> (Option<std::path::PathBuf>, Vec<String>) {
    let newest = std::fs::read_dir(logs_dir).ok().and_then(|entries| {
        entries
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.extension().and_then(|x| x.to_str()) == Some("log"))
            .max_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok())
    });
    let Some(path) = newest else {
        return (None, Vec::new());
    };
    let text = std::fs::read(&path)
        .map(|b| String::from_utf8_lossy(&b).into_owned())
        .unwrap_or_default();
    let all: Vec<&str> = text.lines().collect();
    let start = all.len().saturating_sub(max_lines);
    let lines = all[start..].iter().map(|l| l.to_string()).collect();
    (Some(path), lines)
}

#[tauri::command]
#[specta::specta]
pub async fn logs_get_recent(
    app_handle: tauri::AppHandle,
    max_lines: Option<u32>,
) -> Result<LogsSnapshotDto, String> {
    let logs_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| format!("App data dir unavailable: {}", e))?
        .join("logs");
    let max = max_lines.unwrap_or(500).clamp(1, 5000) as usize;
    let (file, lines) = read_recent_log_lines(&logs_dir, max);
    let setup_warning = std::fs::read_to_string(logs_dir.join("logging-setup-warning.txt"))
        .ok()
        .filter(|s| !s.trim().is_empty());
    Ok(LogsSnapshotDto {
        file_path: file.map(|p| p.to_string_lossy().to_string()),
        logs_dir: logs_dir.to_string_lossy().to_string(),
        lines,
        setup_warning,
    })
}

fn chrono_lite_iso() -> String {
    time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_else(|_| "1970-01-01T00:00:00Z".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dropped_files_and_folders_become_the_supported_files() {
        // 2026-12-05: files dropped from a folder opened the résumé picker and only one was read.
        let root = std::env::temp_dir().join(format!("kaarjoo-drop-{}", std::process::id()));
        let folder = root.join("documents");
        std::fs::create_dir_all(folder.join("inner")).unwrap();
        for f in ["01-cv.pdf", "02-letter.DOCX", "setup.exe"] {
            std::fs::write(folder.join(f), b"x").unwrap();
        }
        std::fs::write(folder.join("inner").join("deep.pdf"), b"x").unwrap();
        let photo = root.join("photo.jpg");
        std::fs::write(&photo, b"x").unwrap();
        let program = root.join("tool.exe");
        std::fs::write(&program, b"x").unwrap();

        let got = expand_dropped_paths(&[
            folder.to_string_lossy().to_string(),
            photo.to_string_lossy().to_string(),
            program.to_string_lossy().to_string(),
            root.join("missing.pdf").to_string_lossy().to_string(),
        ]);
        let names: Vec<String> = got
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().to_string())
            .collect();
        // The folder's own files in name order (not its sub-folders), then the photo; no programs.
        assert_eq!(names, vec!["01-cv.pdf", "02-letter.DOCX", "photo.jpg"]);
        let _ = std::fs::remove_dir_all(&root);
    }

    fn discovery_job(id: &str, score: Option<f64>) -> JobPostingDto {
        JobPostingDto {
            id: id.to_string(),
            source_id: "greenhouse".to_string(),
            source_name: "Acme".to_string(),
            canonical_url: format!("https://example.com/{}", id),
            apply_url: format!("https://example.com/{}", id),
            title: format!("Job {}", id),
            company: "Acme".to_string(),
            location: Some("Remote".to_string()),
            remote_type: "remote".to_string(),
            employment_type: None,
            salary: None,
            description_markdown: "Full description".to_string(),
            requirements: vec![],
            posted_at: None,
            expires_at: None,
            ats_type: "greenhouse".to_string(),
            content_hash: format!("hash_{}", id),
            sim_hash: None,
            match_score: score,
            company_logo_url: None,
            first_seen: None,
        }
    }

    #[test]
    fn test_read_recent_log_lines_takes_tail_of_newest_file() {
        let dir =
            std::env::temp_dir().join(format!("kaarjoo_logs_{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("kaarjoo.2026-11-29.log"),
            "old line
",
        )
        .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(
            dir.join("kaarjoo.2026-11-30.log"),
            "a
b
c
d
",
        )
        .unwrap();
        std::fs::write(dir.join("logging-setup-warning.txt"), "ignored by reader").unwrap();

        let (file, lines) = read_recent_log_lines(&dir, 2);
        assert!(file.unwrap().ends_with("kaarjoo.2026-11-30.log"));
        assert_eq!(lines, vec!["c".to_string(), "d".to_string()]);

        let (none, empty) = read_recent_log_lines(&dir.join("missing"), 10);
        assert!(none.is_none() && empty.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_missing_required_fields_falls_back_to_the_checklist() {
        let reply = json!({
            "status": "needs_review",
            "reviewChecklist": [
                { "label": "First Name", "status": "ok", "required": true },
                { "label": "Are you at least 18?", "status": "empty_required", "required": true },
                { "label": "Resume", "status": "failed", "required": true },
                { "label": "Website", "status": "failed", "required": false },
                { "label": "Gender", "status": "empty_optional", "required": false }
            ]
        });
        assert_eq!(
            missing_required_fields(&reply),
            json!(["Are you at least 18?", "Resume"])
        );
        let explicit = json!({ "missingRequiredFields": ["Phone"], "reviewChecklist": [] });
        assert_eq!(missing_required_fields(&explicit), json!(["Phone"]));
        assert_eq!(missing_required_fields(&json!({})), json!([]));
    }

    #[test]
    fn test_cover_letter_html_escapes_and_keeps_paragraphs() {
        let html = cover_letter_html(
            "Dear team,\n\nI build <React> apps & tools.\nThanks.",
            "Jane Doe",
            false,
        );
        assert!(html.contains("<h1>Jane Doe</h1>"));
        assert!(html.contains("<p>Dear team,</p>"));
        assert!(html.contains("I build &lt;React&gt; apps &amp; tools.<br>Thanks."));
        assert!(html.contains("dir=\"ltr\""));
        assert!(cover_letter_html("سلام", "سارا", true).contains("dir=\"rtl\""));
    }

    #[test]
    fn test_fill_answers_merge_saved_preferences() {
        let mut settings = HashMap::new();
        settings.insert(
            "pref.answerBank".to_string(),
            r#"[{"question":"Why do you want to join?","answer":"I like the product"},{"question":" ","answer":"x"}]"#.to_string(),
        );
        settings.insert("pref.salaryFloor".to_string(), "90000".to_string());
        settings.insert("pref.noticePeriod".to_string(), "2 weeks".to_string());
        settings.insert("pref.workAuth".to_string(), "US citizen".to_string());
        settings.insert(
            "pref.answers".to_string(),
            r#"{"work_authorization":"Yes","visa_sponsorship":"No","salary":"120000","pronouns":""}"#.to_string(),
        );
        let answers = fill_answers_from_settings(&settings);
        assert_eq!(answers["Why do you want to join?"], "I like the product");
        assert_eq!(answers["visa_sponsorship"], "No");
        // Structured "Common questions" win over the older single fields.
        assert_eq!(answers["salary"], "120000");
        assert_eq!(answers["notice_period"], "2 weeks");
        // Free text that is not yes/no never answers the yes/no question; empty answers are dropped.
        assert_eq!(answers["work_authorization"], "Yes");
        assert!(!answers.contains_key("pronouns"));
        assert!(!answers.contains_key(" "));
        assert!(fill_answers_from_settings(&HashMap::new()).is_empty());
    }

    #[test]
    fn test_batch_step_after_fill_never_stalls_the_queue() {
        assert_eq!(
            batch_step_after_fill("needs_review"),
            BatchStep::WaitForUser
        );
        assert_eq!(batch_step_after_fill("ready_to_fill"), BatchStep::Queued);
        assert_eq!(
            batch_step_after_fill("needs_user"),
            BatchStep::CloseAndAdvance
        );
        assert_eq!(batch_step_after_fill("failed"), BatchStep::Advance);
        assert_eq!(
            batch_step_after_fill("submitted_unverified"),
            BatchStep::Advance
        );
    }

    #[test]
    fn test_filter_discovery_results_applies_threshold() {
        let jobs = vec![
            discovery_job("high", Some(81.0)),
            discovery_job("edge", Some(DISCOVERY_MIN_SCORE)),
            discovery_job("low", Some(54.9)),
            discovery_job("unscored", None),
        ];
        let ids: Vec<String> = filter_discovery_results(jobs)
            .into_iter()
            .map(|j| j.id)
            .collect();
        assert_eq!(ids, vec!["high".to_string(), "edge".to_string()]);
    }

    #[test]
    fn test_filter_discovery_results_keeps_unranked_search() {
        let jobs = vec![discovery_job("a", None), discovery_job("b", None)];
        assert_eq!(filter_discovery_results(jobs).len(), 2);
        assert!(filter_discovery_results(vec![]).is_empty());
    }

    #[test]
    fn test_map_execute_status_never_fabricates_needs_review() {
        assert_eq!(
            map_execute_status(&json!({ "status": "needs_review" })),
            "needs_review"
        );
        assert_eq!(
            map_execute_status(&json!({ "status": "needs_user" })),
            "needs_user"
        );
        assert_eq!(map_execute_status(&json!({ "status": "failed" })), "failed");
        assert_eq!(map_execute_status(&json!({})), "failed");
    }

    #[test]
    fn test_map_submit_outcome_separates_verified_unverified_and_refilled() {
        let verified = map_submit_outcome(&json!({
            "status": "submitted",
            "screenshotConfirmation": "data:image/jpeg;base64,abc"
        }));
        assert_eq!(verified.unwrap().0, "submitted_verified");

        let unverified = map_submit_outcome(&json!({
            "status": "submitted"
        }));
        assert_eq!(unverified.unwrap().0, "submitted_unverified");

        let refilled = map_submit_outcome(&json!({
            "status": "needs_review",
            "refilled": true
        }));
        assert!(refilled.is_err());

        let failed = map_submit_outcome(&json!({
            "status": "failed",
            "stopMessage": "Submit failed"
        }));
        assert!(failed.is_err());
    }

    #[test]
    fn test_chrono_lite_iso_is_rfc3339() {
        let ts = chrono_lite_iso();
        assert!(ts.contains('T') && ts.ends_with('Z'));
        assert!(ts.starts_with("20"));
    }

    #[test]
    fn test_stage_resume_source_file_validates_magic_bytes_and_stages() {
        let base = std::env::temp_dir().join(format!("kaarjoo_stage_test_{}", std::process::id()));
        let app_data = base.join("app_data");
        std::fs::create_dir_all(&base).unwrap();

        let fake_pdf = base.join("fake.pdf");
        std::fs::write(&fake_pdf, b"<html>not a pdf</html>").unwrap();
        assert!(stage_resume_source_file(&app_data, &fake_pdf).is_err());

        let valid_pdf = base.join("valid.pdf");
        std::fs::write(&valid_pdf, b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n").unwrap();
        let (staged, sha, size, mime) = stage_resume_source_file(&app_data, &valid_pdf).unwrap();
        assert!(staged.starts_with(app_data.join("sources")));
        assert!(staged.to_string_lossy().ends_with(&format!("{}.pdf", sha)));
        assert_eq!(mime, "application/pdf");
        assert!(size > 0);

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn test_extract_export_pdf_path_reads_object_output_path() {
        let engine_obj = json!({
            "success": true,
            "size": 12450,
            "outputPath": "C:\\Users\\Test\\AppData\\Local\\Kaarjoo\\exports\\tailored_job1.pdf",
            "filePath": "C:\\Users\\Test\\AppData\\Local\\Kaarjoo\\exports\\tailored_job1.pdf"
        });
        assert_eq!(
            extract_export_pdf_path(&engine_obj),
            Some(
                "C:\\Users\\Test\\AppData\\Local\\Kaarjoo\\exports\\tailored_job1.pdf".to_string()
            )
        );

        let missing_obj = json!({ "success": false });
        assert_eq!(extract_export_pdf_path(&missing_obj), None);
    }

    #[tokio::test]
    async fn test_documents_are_kept_apart_and_merged_once() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        // Made-up readings as the engine returns them.
        let cert = json!({
            "documentKind": "certificate",
            "holder": "Robert Hayes",
            "credentials": [{ "kind": "certificate", "name": "Certified Welding Inspector (CWI)", "issuer": "Example Welding Institute", "issued": "2019-03" }]
        });
        let summary = save_document_reading(
            &pool,
            "doc_a",
            "C:/data/sources/a.png",
            "cert.png",
            "certificate",
            &cert,
        )
        .await;
        assert_eq!(
            summary.as_deref(),
            Some("Certified Welding Inspector (CWI), Example Welding Institute, 2019-03")
        );
        // The same credential from the résumé is not added twice.
        let resume = json!({ "documentKind": "resume", "credentials": [{ "kind": "certificate", "name": "Certified Welding Inspector (CWI)" }, { "kind": "certificate", "name": "OSHA 30-Hour Construction Safety" }] });
        save_document_reading(
            &pool,
            "doc_b",
            "C:/data/sources/b.pdf",
            "cv.pdf",
            "resume",
            &resume,
        )
        .await;
        let transcript = json!({ "documentKind": "transcript", "transcript": { "institution": "Example State University", "gpa": "3.78", "courses": [{ "course": "MATH 230 Advanced Engineering Mathematics", "units": 3, "unitType": "semester", "level": "graduate", "grade": "A" }] } });
        let t = save_document_reading(
            &pool,
            "doc_c",
            "C:/data/sources/c.pdf",
            "tr.pdf",
            "transcript",
            &transcript,
        )
        .await;
        assert_eq!(
            t.as_deref(),
            Some("1 courses, Example State University, GPA 3.78")
        );
        let photo =
            json!({ "documentKind": "photo", "photoDataUrl": "data:image/png;base64,AAAA" });
        save_document_reading(
            &pool,
            "doc_d",
            "C:/data/sources/d.png",
            "me.png",
            "photo",
            &photo,
        )
        .await;

        let settings = db::get_all_settings(&pool).await.unwrap();
        let docs: serde_json::Value =
            serde_json::from_str(settings.get("profile.documents").unwrap()).unwrap();
        let names: Vec<&str> = docs["credentials"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| c["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            vec![
                "Certified Welding Inspector (CWI)",
                "OSHA 30-Hour Construction Safety"
            ]
        );
        assert_eq!(docs["credentials"][0]["source"], "document");
        assert_eq!(docs["documents"].as_array().unwrap().len(), 4);
        assert_eq!(docs["photo"]["documentId"], "doc_d");
        let academic: serde_json::Value =
            serde_json::from_str(settings.get("academic.profile").unwrap()).unwrap();
        assert_eq!(
            academic["coursework"][0]["course"],
            "MATH 230 Advanced Engineering Mathematics"
        );
        // The fill context sends the user's own files, never a certificate issued to someone else.
        let mut prof = sample_profile_for_documents();
        let ctx = documents_fill_context(&pool, Some(&prof)).await;
        assert_eq!(ctx["transcript"], "C:/data/sources/c.pdf");
        assert_eq!(ctx["photo"], "C:/data/sources/d.png");
        assert!(ctx.get("certificate").is_none());
        prof.contact.full_name = Some("Robert Hayes".to_string());
        assert_eq!(
            documents_fill_context(&pool, Some(&prof)).await["certificate"],
            "C:/data/sources/a.png"
        );
    }

    fn sample_profile_for_documents() -> UserProfileDto {
        let v = json!({
            "id": "p1", "version": 1, "contact": { "fullName": "Layla Rahimi" }, "summary": null,
            "experiences": [], "education": [], "skills": [], "targetTitles": [], "createdAt": "", "updatedAt": ""
        });
        serde_json::from_value(v).expect("profile")
    }

    #[tokio::test]
    async fn test_search_returns_only_current_search_results_and_marks_stale() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        let prof = UserProfileDto {
            id: "p1".to_string(),
            version: 1,
            contact: ContactInfoDto {
                full_name: Some("Test User".to_string()),
                email: Some("test@example.com".to_string()),
                phone: None,
                location: Some("Kabul".to_string()),
                linkedin_url: None,
                github_url: None,
                portfolio_url: None,
                provenance: None,
            },
            summary: Some("Accountant".to_string()),
            experiences: vec![],
            education: vec![],
            skills: vec![],
            target_titles: vec!["Accountant".to_string()],
            field_provenance: std::collections::HashMap::new(),
            issues: vec![],
            created_at: "2026-01-01T00:00:00Z".to_string(),
            updated_at: "2026-01-01T00:00:00Z".to_string(),
        };
        db::save_profile(&pool, &prof).await.unwrap();

        let make_job = |id: &str, title: &str, url: &str| JobPostingDto {
            id: id.to_string(),
            source_id: "greenhouse".to_string(),
            source_name: "Acme".to_string(),
            canonical_url: url.to_string(),
            apply_url: url.to_string(),
            title: title.to_string(),
            company: "Acme".to_string(),
            location: Some("Remote".to_string()),
            remote_type: "remote".to_string(),
            employment_type: None,
            salary: None,
            description_markdown: format!("Full description for {}", title),
            requirements: vec![],
            posted_at: None,
            expires_at: None,
            ats_type: "greenhouse".to_string(),
            content_hash: format!("hash_{}", id),
            sim_hash: None,
            match_score: None,
            company_logo_url: None,
            first_seen: None,
        };
        let make_match = |job_id: &str, score: f64| MatchResultDto {
            job_id: job_id.to_string(),
            profile_id: "p1".to_string(),
            score,
            breakdown: MatchBreakdownDto {
                hard_filter: 100.0,
                semantic: score,
                skill_coverage: score,
                rerank: score,
            },
            top_reasons: vec!["Match".to_string()],
            matched_skills: vec![],
            missing_skills: vec![],
            why_not_higher: None,
            user_feedback: None,
        };

        // Search 1 returns set X
        let set_x = vec![
            make_job("x1", "Data Scientist", "https://example.com/x1"),
            make_job("x2", "ML Engineer", "https://example.com/x2"),
        ];
        let matches_x = vec![make_match("x1", 95.0), make_match("x2", 91.0)];
        let res_1 = persist_search_results_and_matches(&pool, set_x, &matches_x)
            .await
            .unwrap();
        assert_eq!(res_1.len(), 2);
        assert_eq!(res_1[0].id, "x1");

        // Search 2 returns set Y with lower scores than X; result must contain ONLY Y
        let set_y = vec![
            make_job("y2", "Junior Accountant", "https://example.com/y2"),
            make_job("y1", "Senior Accountant", "https://example.com/y1"),
        ];
        let matches_y = vec![make_match("y2", 68.0), make_match("y1", 79.0)];
        let res_2 = persist_search_results_and_matches(&pool, set_y, &matches_y)
            .await
            .unwrap();
        let ids_2: Vec<String> = res_2.iter().map(|j| j.id.clone()).collect();
        assert_eq!(ids_2, vec!["y1".to_string(), "y2".to_string()]);
        assert_eq!(res_2[0].match_score, Some(79.0));

        // Jobs not seen for 14 days become stale and are excluded
        sqlx::query("UPDATE jobs SET last_seen = datetime('now', '-20 days') WHERE id = 'x1'")
            .execute(&pool)
            .await
            .unwrap();
        let marked = db::mark_stale_jobs(&pool, 14).await.unwrap();
        assert!(marked >= 1);
        let active_jobs = db::get_jobs(&pool, None, None, None, 50).await.unwrap();
        assert!(!active_jobs.iter().any(|j| j.id == "x1"));

        // Updating/uploading profile clears old matches so rescore is forced
        let mut updated_prof = prof.clone();
        updated_prof.version = 2;
        updated_prof.target_titles = vec!["Registered Nurse".to_string()];
        db::save_profile(&pool, &updated_prof).await.unwrap();
        assert!(db::get_match(&pool, "y1", "p1").await.unwrap().is_none());
        let loaded = db::get_profile(&pool).await.unwrap().unwrap();
        assert_eq!(loaded.target_titles, vec!["Registered Nurse".to_string()]);
    }

    #[tokio::test]
    async fn test_enrich_search_query_uses_titles_skills_and_preferences() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        let prof = UserProfileDto {
            id: "p_acc".to_string(),
            version: 1,
            contact: ContactInfoDto {
                full_name: Some("Ahmad".to_string()),
                email: Some("ahmad@example.com".to_string()),
                phone: None,
                location: Some("Kabul".to_string()),
                linkedin_url: None,
                github_url: None,
                portfolio_url: None,
                provenance: None,
            },
            summary: None,
            experiences: vec![],
            education: vec![],
            skills: vec![SkillItemDto {
                id: "s1".to_string(),
                name: "IFRS".to_string(),
                esco_id: None,
                category: Some("finance".to_string()),
                years_of_experience: None,
                level: None,
                confidence: Some(1.0),
                provenance: None,
            }],
            target_titles: vec!["Senior Accountant".to_string()],
            field_provenance: std::collections::HashMap::new(),
            issues: vec![],
            created_at: "2026-01-01T00:00:00Z".to_string(),
            updated_at: "2026-01-01T00:00:00Z".to_string(),
        };
        db::save_profile(&pool, &prof).await.unwrap();
        db::set_setting(&pool, "pref.locations", "Kabul, Afghanistan")
            .await
            .unwrap();
        db::set_setting(&pool, "pref.remote", "on-site")
            .await
            .unwrap();

        let (_, enriched) = enrich_search_query(
            &pool,
            JobsSearchQueryDto {
                keywords: None,
                titles: None,
                skills: None,
                locations: None,
                remote_only: None,
                company: None,
                ats_type: None,
                limit: Some(50),
                career_track: None,
                degrees: None,
            },
        )
        .await;

        assert_eq!(enriched.titles, Some(vec!["Senior Accountant".to_string()]));
        assert_eq!(enriched.skills, Some(vec!["IFRS".to_string()]));
        assert_eq!(
            enriched.locations,
            Some(vec!["Kabul".to_string(), "Afghanistan".to_string()])
        );
        assert_ne!(enriched.remote_only, Some(true));
    }

    #[tokio::test]
    async fn test_fill_queue_marks_rest_ready_to_fill_and_promotes_sequentially() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        sqlx::query(
            "INSERT INTO profiles (id, version, full_name, email, phone, location, summary, created_at, updated_at) VALUES ('p1', 1, 'User', 'u@example.com', '', '', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
        )
        .execute(&pool)
        .await
        .unwrap();

        for (i, id) in ["a1", "a2", "a3"].iter().enumerate() {
            let job_id = format!("j{}", i + 1);
            sqlx::query(
                "INSERT INTO jobs (id, source_id, canonical_url, apply_url, title, company, remote_type, employment_type, description_markdown, requirements_json, ats_type, content_hash, sim_hash, first_seen, last_seen, status) VALUES (?, 'src', ?, ?, 'Role', 'Org', 'remote', 'full-time', 'desc', '[]', 'generic', ?, 's', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'active')"
            )
            .bind(&job_id)
            .bind(format!("https://example.com/{}", job_id))
            .bind(format!("https://example.com/{}", job_id))
            .bind(format!("hash_{}", job_id))
            .execute(&pool)
            .await
            .unwrap();

            sqlx::query(
                "INSERT INTO applications (id, job_id, profile_id, status, mode, stop_reason, stop_message, created_at, updated_at) VALUES (?, ?, 'p1', 'saved', 'review', 'unrecognized_page', 'old stale error', ?, ?)"
            )
            .bind(id)
            .bind(&job_id)
            .bind(format!("2026-01-0{}T00:00:00Z", i + 1))
            .bind(format!("2026-01-0{}T00:00:00Z", i + 1))
            .execute(&pool)
            .await
            .unwrap();
        }

        // Queue rest [a2, a3] while a1 fills; old stop_message clears cleanly
        let count =
            db::mark_applications_ready_to_fill(&pool, &["a2".to_string(), "a3".to_string()])
                .await
                .unwrap();
        assert_eq!(count, 2);
        let a2 = db::get_application_by_id(&pool, "a2")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(a2.status, "ready_to_fill");
        assert_eq!(a2.stop_message, None);

        // First claim opens a2 (oldest queued), then second claim opens a3
        let next_1 = db::claim_next_ready_to_fill_application(&pool)
            .await
            .unwrap();
        assert_eq!(next_1.as_deref(), Some("a2"));
        assert_eq!(
            db::get_application_by_id(&pool, "a2")
                .await
                .unwrap()
                .unwrap()
                .status,
            "filling"
        );

        let next_2 = db::claim_next_ready_to_fill_application(&pool)
            .await
            .unwrap();
        assert_eq!(next_2.as_deref(), Some("a3"));
        assert!(db::claim_next_ready_to_fill_application(&pool)
            .await
            .unwrap()
            .is_none());

        // Withdrawing clears any old stopMessage on a1
        db::update_application_status(&pool, "a1", "withdrawn")
            .await
            .unwrap();
        let a1 = db::get_application_by_id(&pool, "a1")
            .await
            .unwrap()
            .unwrap();
        assert_eq!(a1.status, "withdrawn");
        assert_eq!(a1.stop_message, None);
    }

    /// Regression for 2026-12-01: the list showed the day Kaarjoo first saw a job as its
    /// "posted" date (so after a reset every job looked new). It now shows the board's date.
    #[tokio::test]
    async fn test_jobs_keep_the_boards_posting_date_and_hide_closed_or_expired_postings() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        let make_job = |id: &str, posted: Option<&str>, expires: Option<&str>| JobPostingDto {
            id: id.to_string(),
            source_id: "greenhouse".to_string(),
            source_name: "Acme".to_string(),
            canonical_url: format!("https://example.com/{}", id),
            apply_url: format!("https://example.com/{}", id),
            title: format!("Frontend Engineer {}", id),
            company: "Acme".to_string(),
            location: Some("Remote".to_string()),
            remote_type: "remote".to_string(),
            employment_type: None,
            salary: None,
            description_markdown: "desc".to_string(),
            requirements: vec![],
            posted_at: posted.map(str::to_string),
            expires_at: expires.map(str::to_string),
            ats_type: "greenhouse".to_string(),
            content_hash: format!("hash_{}", id),
            sim_hash: None,
            match_score: None,
            company_logo_url: None,
            first_seen: None,
        };
        let mut first = vec![
            make_job("old", Some("2026-05-19T09:16:30.000Z"), None),
            make_job("undated", None, None),
            make_job(
                "expired",
                Some("2026-10-01T00:00:00.000Z"),
                Some("2026-11-01T00:00:00.000Z"),
            ),
            make_job(
                "closing",
                Some("2026-11-20T00:00:00.000Z"),
                Some("2999-01-01T00:00:00.000Z"),
            ),
        ];
        db::save_jobs_batch(&pool, &mut first).await.unwrap();

        let listed = db::get_jobs(&pool, None, None, None, 50).await.unwrap();
        let by_id = |id: &str| listed.iter().find(|j| j.id == id).cloned();
        assert_eq!(
            by_id("old").unwrap().posted_at.as_deref(),
            Some("2026-05-19T09:16:30.000Z")
        );
        assert_eq!(
            by_id("undated").unwrap().posted_at,
            None,
            "no board date must stay no date"
        );
        assert!(
            by_id("expired").is_none(),
            "a posting past its closing date is hidden"
        );
        assert_eq!(
            by_id("closing").unwrap().expires_at.as_deref(),
            Some("2999-01-01T00:00:00.000Z")
        );

        assert!(
            by_id("old").unwrap().first_seen.is_some(),
            "the list needs when a job was first seen to mark new ones"
        );

        // A later search that gives no date keeps the date already known; a feed logo is kept
        // once known, even when a later search has none.
        let mut with_logo = make_job("old", None, None);
        with_logo.company_logo_url = Some("https://cdn.example/acme.png".to_string());
        db::save_jobs_batch(&pool, &mut [with_logo]).await.unwrap();
        let mut again = vec![make_job("old", None, None)];
        db::save_jobs_batch(&pool, &mut again).await.unwrap();
        let reloaded = db::get_job_by_id(&pool, "old").await.unwrap().unwrap();
        assert_eq!(
            reloaded.posted_at.as_deref(),
            Some("2026-05-19T09:16:30.000Z")
        );
        assert_eq!(
            reloaded.company_logo_url.as_deref(),
            Some("https://cdn.example/acme.png")
        );

        // A posting found closed before applying leaves the list.
        db::set_job_status(&pool, "closing", "closed")
            .await
            .unwrap();
        let after = db::get_jobs(&pool, None, None, None, 50).await.unwrap();
        assert!(!after.iter().any(|j| j.id == "closing"));

        // What the engine is asked, and what the user is told.
        let check = posting_check_params(&reloaded);
        assert_eq!(check["job"]["id"], "old");
        assert_eq!(check["job"]["atsType"], "greenhouse");
        assert!(
            closed_posting_message("Acme", "no longer on the Greenhouse board").contains("Acme")
        );
    }

    #[test]
    fn opens_only_plain_web_addresses_in_the_browser() {
        assert!(is_openable_url(
            "https://jobs.example.com/apply/123?ref=a&b=c"
        ));
        assert!(is_openable_url("http://example.com/job"));
        assert!(!is_openable_url("file:///C:/Windows/System32/calc.exe"));
        assert!(!is_openable_url("javascript:alert(1)"));
        assert!(!is_openable_url("https://example.com/a b"));
        assert!(!is_openable_url("https://example.com/\" -x"));
        assert!(!is_openable_url("https://"));
        assert_eq!(
            holder_matches(Some("Maria Santos"), Some("Maria Santos, MSN, RN")),
            Some(true)
        );
        assert_eq!(
            holder_matches(Some("John Miller"), Some("Layla Rahimi")),
            Some(false)
        );
        assert_eq!(holder_matches(None, Some("Layla Rahimi")), None);
        // A Persian name and an English one cannot be compared: unknown, not a mismatch.
        assert_eq!(
            holder_matches(Some("لیلا رحیمی"), Some("Layla Rahimi")),
            None
        );
        // A closing note in brackets is not part of a credential's name; an abbreviation is.
        assert_eq!(
            credential_base_name("Teaching Online Courses (30 hours)"),
            credential_base_name("Teaching Online Courses")
        );
        assert_eq!(
            credential_base_name("Certified Welding Inspector (CWI)"),
            "certified welding inspector (cwi)"
        );
        assert_eq!(
            credential_abbreviation("AWS Certified Welding Inspector (CWI)").as_deref(),
            Some("CWI")
        );
        assert_eq!(credential_abbreviation("First Aid (Online)"), None);
        assert!(is_openable_url(
            "mailto:jrivera@example.edu?subject=Adjunct%20biology&body=Dear%20Dr.%20Rivera%2C"
        ));
        assert!(!is_openable_url("mailto:?subject=x"));
        assert!(!is_openable_url("mailto:a@b.edu,c@d.edu"));
        assert!(!is_openable_url(
            "mailto:jrivera@example.edu?body=two words"
        ));
    }

    #[test]
    fn an_unconfirmed_submit_is_left_to_the_user_not_reported_as_failed() {
        let res = json!({
            "status": "needs_user",
            "stopReason": "submit_unverified",
            "stopMessage": "Submit was clicked but no confirmation appeared. The form shows: Resume/CV is required"
        });
        let (reason, message) = submit_needs_user(&res).unwrap();
        assert_eq!(reason.as_deref(), Some("submit_unverified"));
        assert!(message.unwrap().contains("Resume/CV is required"));
        assert!(submit_needs_user(&json!({ "status": "submitted" })).is_none());
    }
}
