mod webview2;

use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static EMBEDDED_NSIS_SETUP: &[u8] = include_bytes!(
    "../../../desktop/src-tauri/target/release/bundle/nsis/Kaarjoo_1.0.0_x64-setup.exe"
);

#[derive(Clone, Serialize)]
struct InstallProgressEvent {
    progress: u8,
    stage: &'static str,
}

fn emit_progress(app: &AppHandle, progress: u8, stage: &'static str) {
    let _ = app.emit("install-progress", InstallProgressEvent { progress, stage });
}

#[tauri::command]
fn get_default_install_dir() -> String {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local_app_data)
            .join("Kaarjoo")
            .to_string_lossy()
            .to_string();
    }
    String::from("C:\\Program Files\\Kaarjoo")
}

#[tauri::command]
fn pick_install_dir(current_dir: String) -> Option<String> {
    let mut dialog = rfd::FileDialog::new();
    let current = PathBuf::from(&current_dir);
    if current.exists() {
        dialog = dialog.set_directory(current);
    }
    dialog
        .pick_folder()
        .map(|folder| folder.join("Kaarjoo").to_string_lossy().to_string())
}

#[tauri::command]
async fn run_silent_install(
    app: AppHandle,
    install_dir: String,
    desktop_shortcut: bool,
) -> Result<String, String> {
    let target_dir = if install_dir.trim().is_empty() {
        get_default_install_dir()
    } else {
        install_dir.trim().to_string()
    };

    emit_progress(&app, 14, "extract");

    let temp_setup = std::env::temp_dir().join("kaarjoo-setup-1.0.0-silent.exe");
    std::fs::write(&temp_setup, EMBEDDED_NSIS_SETUP)
        .map_err(|e| format!("Failed to stage installer payload: {e}"))?;

    emit_progress(&app, 32, "engine");

    let mut cmd = Command::new(&temp_setup);
    cmd.arg("/S");
    if !desktop_shortcut {
        // NSIS template flag: skip the desktop shortcut. Deleting the .lnk ourselves breaks
        // on machines whose Desktop is redirected (e.g. into OneDrive).
        cmd.arg("/NS");
    }
    // NSIS only honours /D= when it is the LAST argument and NOT quoted. `Command::arg`
    // quotes values containing spaces (e.g. a "First Last" user folder), which makes NSIS
    // ignore the path and fall back to a previous install location from the registry.
    #[cfg(windows)]
    cmd.raw_arg(nsis_install_dir_arg(&target_dir));
    #[cfg(not(windows))]
    cmd.arg(nsis_install_dir_arg(&target_dir));
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch silent setup: {e}"))?;

    let mut pct: u8 = 36;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let _ = std::fs::remove_file(&temp_setup);
                if !status.success() {
                    return Err(format!(
                        "Installer exited with non-zero code: {:?}",
                        status.code()
                    ));
                }
                break;
            }
            Ok(None) => {
                std::thread::sleep(Duration::from_millis(350));
                if pct < 88 {
                    pct = (pct + 4).min(88);
                }
                let stage = if pct < 65 { "engine" } else { "shortcuts" };
                emit_progress(&app, pct, stage);
            }
            Err(e) => {
                let _ = std::fs::remove_file(&temp_setup);
                return Err(format!("Failed while waiting for installer: {e}"));
            }
        }
    }

    emit_progress(&app, 92, "shortcuts");
    emit_progress(&app, 97, "verify");

    // An exe left over from an older install would make an existence check pass even when
    // NSIS wrote somewhere else, so confirm the location NSIS itself recorded.
    #[cfg(windows)]
    {
        let registered = registered_install_dir().ok_or_else(|| {
            "Verification failed: installer did not record an install location".to_string()
        })?;
        if !same_dir(&registered, &target_dir) {
            return Err(format!(
                "Verification failed: Kaarjoo was installed to {registered} instead of {target_dir}"
            ));
        }
    }

    let installed_exe = PathBuf::from(&target_dir).join("kaarjoo-desktop.exe");
    if !installed_exe.exists() {
        return Err(format!(
            "Verification failed: expected executable not found at {}",
            installed_exe.display()
        ));
    }

    emit_progress(&app, 100, "verify");
    Ok(target_dir)
}

/// `/D=` argument for NSIS. Must be passed unquoted (see `run_silent_install`).
fn nsis_install_dir_arg(target_dir: &str) -> String {
    format!("/D={}", target_dir.trim().trim_end_matches(['\\', '/']))
}

/// Registry key the Tauri NSIS template writes `$INSTDIR` to (`MANUPRODUCTKEY`).
#[cfg(windows)]
const INSTALL_DIR_REG_KEY: &str = r"HKCU\Software\kaarjoo\Kaarjoo";

#[cfg(windows)]
fn registered_install_dir() -> Option<String> {
    let output = Command::new("reg")
        .args(["query", INSTALL_DIR_REG_KEY, "/ve"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_reg_default_value(&String::from_utf8_lossy(&output.stdout))
}

/// Extracts the data of the default value from `reg query <key> /ve` output.
fn parse_reg_default_value(stdout: &str) -> Option<String> {
    stdout.lines().find_map(|line| {
        let idx = line.find("REG_SZ")?;
        let value = line[idx + "REG_SZ".len()..].trim();
        (!value.is_empty()).then(|| value.to_string())
    })
}

fn same_dir(a: &str, b: &str) -> bool {
    let norm = |s: &str| {
        s.trim()
            .trim_matches('"')
            .trim_end_matches(['\\', '/'])
            .replace('/', "\\")
            .to_lowercase()
    };
    norm(a) == norm(b)
}

#[tauri::command]
fn launch_installed_app(app: AppHandle, install_dir: String) -> Result<(), String> {
    let exe = PathBuf::from(&install_dir).join("kaarjoo-desktop.exe");
    if !exe.exists() {
        return Err(format!("Application not found at {}", exe.display()));
    }
    Command::new(&exe)
        .spawn()
        .map_err(|e| format!("Failed to launch Kaarjoo: {e}"))?;
    app.exit(0);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Setup's window is a web view: without the WebView2 Runtime it cannot open at all.
    if !webview2::ensure_runtime() {
        std::process::exit(1);
    }
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_default_install_dir,
            pick_install_dir,
            run_silent_install,
            launch_installed_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kaarjoo installer");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_dir_arg_is_unquoted_and_keeps_spaces() {
        assert_eq!(
            nsis_install_dir_arg(r"C:\Users\First Last\AppData\Local\Kaarjoo\"),
            r"/D=C:\Users\First Last\AppData\Local\Kaarjoo"
        );
    }

    #[test]
    fn parses_reg_query_default_value() {
        let out = concat!(
            "\r\n",
            r"HKEY_CURRENT_USER\Software\kaarjoo\Kaarjoo",
            "\r\n",
            r"    (Default)    REG_SZ    C:\Users\First Last\AppData\Local\Kaarjoo",
            "\r\n\r\n"
        );
        assert_eq!(
            parse_reg_default_value(out).as_deref(),
            Some(r"C:\Users\First Last\AppData\Local\Kaarjoo")
        );
        assert_eq!(parse_reg_default_value("ERROR: not found"), None);
    }

    #[test]
    fn compares_install_dirs_loosely() {
        assert!(same_dir(r"C:\Users\A B\Kaarjoo\", r"c:\users\a b\kaarjoo"));
        assert!(same_dir(r#""C:\X\Kaarjoo""#, r"C:\X\Kaarjoo"));
        assert!(!same_dir(
            r"C:\Temp\kaarjoo_install_test",
            r"C:\Users\A B\AppData\Local\Kaarjoo"
        ));
    }
}
