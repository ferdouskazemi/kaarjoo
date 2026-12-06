use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::Manager;
use tauri_specta::{collect_commands, Builder};

pub mod application_fsm;
pub mod commands;
pub mod db;
pub mod engine;
pub mod error;
pub mod models;
pub mod state;

use engine::EngineClient;
use state::AppState;

#[derive(Debug, Serialize, Deserialize, Type)]
pub struct SystemStatus {
    pub app_version: String,
    pub os: String,
    pub is_ready: bool,
}

pub fn specta_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new().commands(collect_commands![
        commands::get_system_status,
        commands::app_restart,
        commands::system_open_url,
        commands::profile_get,
        commands::profile_save,
        commands::profile_import_resume,
        commands::profile_import_documents,
        commands::profile_import_dropped_files,
        commands::profile_clear,
        commands::academic_extract_profile,
        commands::academic_call,
        commands::jobs_search,
        commands::jobs_get_all,
        commands::jobs_company_logos,
        commands::jobs_import_url,
        commands::jobs_import_text,
        commands::jobs_get,
        commands::jobs_search_fts,
        commands::directory_list,
        commands::directory_toggle_follow,
        commands::directory_upsert,
        commands::matching_score_job,
        commands::matching_rank_all,
        commands::matching_record_feedback,
        commands::documents_tailor,
        commands::documents_export_pdf,
        commands::documents_export_docx,
        commands::applications_get_all,
        commands::applications_get,
        commands::applications_create,
        commands::applications_update_status,
        commands::applications_update_notes,
        commands::applications_execute_review,
        commands::applications_resume,
        commands::applications_submit_reviewed,
        commands::applications_close_all,
        commands::pipeline_start_discovery,
        commands::pipeline_cancel,
        commands::applications_prepare,
        commands::applications_fill,
        commands::settings_get_all,
        commands::settings_set,
        commands::settings_wipe_all_data,
        commands::directory_check_update,
        commands::models_get_status,
        commands::models_detect_hardware,
        commands::models_download,
        commands::models_download_cancel,
        commands::models_active_downloads,
        commands::logs_get_recent,
        commands::applications_skip_review,
        commands::applications_answer_fields,
    ])
}

pub fn run() {
    std::panic::set_hook(Box::new(|info| {
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .copied()
            .or_else(|| info.payload().downcast_ref::<String>().map(|s| s.as_str()))
            .unwrap_or("Unknown panic payload");
        let bt = std::backtrace::Backtrace::force_capture();
        let log_msg = format!(
            "PANIC: {}\nLocation: {:?}\nBacktrace:\n{}\n---\n",
            payload,
            info.location(),
            bt
        );
        let panic_path = dirs_or_temp_panic_path();
        if let Some(parent) = panic_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&panic_path)
        {
            use std::io::Write;
            let _ = f.write_all(log_msg.as_bytes());
        }
    }));

    let specta_builder = specta_builder();

    #[cfg(debug_assertions)]
    {
        let bindings_path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/bindings.ts");
        if let Err(err) = specta_builder.export(
            specta_typescript::Typescript::default()
                .bigint(specta_typescript::BigIntExportBehavior::Number),
            bindings_path,
        ) {
            eprintln!("Warning: failed to export typescript bindings: {:?}", err);
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(specta_builder.invoke_handler())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("com.kaarjoo.desktop"));

            std::fs::create_dir_all(&app_data_dir)?;
            let logs_dir = app_data_dir.join("logs");
            std::fs::create_dir_all(&logs_dir)?;

            // Initialize daily-rotating tracing subscriber (max 7 files; no engine stdout PII)
            let file_appender = tracing_appender::rolling::Builder::new()
                .rotation(tracing_appender::rolling::Rotation::DAILY)
                .filename_prefix("kaarjoo")
                .filename_suffix("log")
                .max_log_files(7)
                .build(&logs_dir)
                .expect("Failed to initialize log appender");
            let (non_blocking, _guard) = tracing_appender::non_blocking(file_appender);
            init_file_logging(non_blocking, &logs_dir);
            std::mem::forget(_guard);

            // Initialize SQLite DB with WAL mode & embedded migrations
            let pool = tauri::async_runtime::block_on(async {
                db::init_db(&app_data_dir)
                    .await
                    .expect("Failed to initialize SQLite database")
            });

            // Initialize Node Engine sidecar client
            let engine = EngineClient::new(app.handle().clone(), &app_data_dir, pool.clone());

            // Spawn sidecar asynchronously
            let engine_spawn = engine.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = engine_spawn.spawn().await {
                    tracing::error!("Failed to spawn engine sidecar on startup: {}", e);
                } else {
                    engine_spawn.start_health_check_loop();
                }
            });

            // Manage app state
            app.manage(AppState {
                pool,
                engine,
                pipeline_cancelled: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building kaarjoo desktop application")
        .run(|app_handle, event| {
            if matches!(
                event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    let engine = state.engine.clone();
                    tauri::async_runtime::block_on(async move {
                        if let Err(e) = engine
                            .request("application.closeAll", serde_json::json!({}))
                            .await
                        {
                            tracing::warn!("application.closeAll on exit failed: {}", e);
                        }
                        engine.shutdown().await;
                    });
                }
            }
        });
}

/// Installs the file subscriber as the global tracing dispatcher.
///
/// `fmt().try_init()` first installs a `log` -> `tracing` bridge and returns early (without
/// installing the subscriber) if any dependency already registered a `log` logger. That made
/// log files appear but stay empty. Here the subscriber is installed first and the bridge is
/// optional; any failure is written into the logs folder instead of being swallowed.
fn init_file_logging(
    writer: tracing_appender::non_blocking::NonBlocking,
    logs_dir: &std::path::Path,
) {
    let filter = tracing_subscriber::EnvFilter::try_from_env("KAARJOO_LOG")
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info"));
    let subscriber = tracing_subscriber::fmt()
        .with_writer(writer)
        .with_ansi(false)
        .with_env_filter(filter)
        .finish();
    let mut problems = Vec::new();
    if let Err(e) = tracing::subscriber::set_global_default(subscriber) {
        problems.push(format!("tracing subscriber not installed: {e}"));
    }
    if let Err(e) = tracing_log::LogTracer::init() {
        // Non-fatal: tracing events are still written; only `log`-crate records are skipped.
        problems.push(format!(
            "log bridge not installed (another log logger exists): {e}"
        ));
    }
    if !problems.is_empty() {
        let note = format!("{}\n", problems.join("\n"));
        let _ = std::fs::write(logs_dir.join("logging-setup-warning.txt"), note);
    }
    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        "Kaarjoo started; file logging active"
    );
}

fn dirs_or_temp_panic_path() -> std::path::PathBuf {
    #[cfg(target_os = "windows")]
    if let Ok(appdata) = std::env::var("APPDATA") {
        return std::path::PathBuf::from(appdata)
            .join("com.kaarjoo.desktop")
            .join("logs")
            .join("kaarjoo-panic.log");
    }
    std::env::temp_dir()
        .join("com.kaarjoo.desktop")
        .join("logs")
        .join("kaarjoo-panic.log")
}
