//! Kaarjoo Setup's own window is a web view, so on a computer without the Microsoft Edge
//! WebView2 Runtime it could not open at all, and the app installer's own WebView2 step never
//! ran. Setup now checks for the runtime before creating any window and, if it is missing,
//! installs it with Microsoft's bootstrapper (shipped inside Setup, about 2 MB; it downloads
//! the runtime, so this one case needs internet). Windows 11 and updated Windows 10 already
//! have the runtime, so for almost everyone nothing happens.

use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Microsoft's Evergreen WebView2 bootstrapper (signed by Microsoft Corporation, v1.3.319.43).
static WEBVIEW2_BOOTSTRAPPER: &[u8] = include_bytes!("../resources/MicrosoftEdgeWebview2Setup.exe");

/// Where the runtime registers itself (Microsoft: "Detect if a WebView2 Runtime is already
/// installed"): per machine on 64-bit and 32-bit Windows, and per user.
const RUNTIME_CLIENT_KEYS: [&str; 3] = [
    r"HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    r"HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    r"HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
];

const DOWNLOAD_PAGE: &str = "https://developer.microsoft.com/microsoft-edge/webview2/";

/// The `pv` (version) value from `reg query <key> /v pv` output, if it names a real version.
pub fn parse_runtime_version(stdout: &str) -> Option<String> {
    stdout.lines().find_map(|line| {
        let line = line.trim();
        if !line.to_ascii_lowercase().starts_with("pv") {
            return None;
        }
        let idx = line.find("REG_SZ")?;
        let value = line[idx + "REG_SZ".len()..].trim();
        // Microsoft: an empty value or 0.0.0.0 means the runtime is not (or no longer) installed.
        (!value.is_empty() && value != "0.0.0.0").then(|| value.to_string())
    })
}

#[cfg(windows)]
pub fn installed_runtime_version() -> Option<String> {
    RUNTIME_CLIENT_KEYS.iter().find_map(|key| {
        let output = Command::new("reg")
            .args(["query", key, "/v", "pv"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        parse_runtime_version(&String::from_utf8_lossy(&output.stdout))
    })
}

#[cfg(not(windows))]
pub fn installed_runtime_version() -> Option<String> {
    Some(String::from("not-windows"))
}

fn message(title: &str, text: &str, level: rfd::MessageLevel) {
    rfd::MessageDialog::new()
        .set_title(title)
        .set_description(text)
        .set_level(level)
        .set_buttons(rfd::MessageButtons::Ok)
        .show();
}

/// Makes sure the WebView2 Runtime is installed before Setup opens its window. Returns false
/// (after telling the user what to do) when it is still missing.
pub fn ensure_runtime() -> bool {
    if installed_runtime_version().is_some() {
        return true;
    }
    message(
        "Kaarjoo Setup",
        "Kaarjoo needs Microsoft Edge WebView2, which is missing on this computer. \
         Setup will install it now (it is downloaded from Microsoft, so an internet connection is needed).\n\n\
         کارجو به Microsoft Edge WebView2 نیاز دارد که روی این رایانه نیست. \
         نصب‌کننده الان آن را نصب می‌کند (از مایکروسافت دانلود می‌شود و اینترنت لازم است).",
        rfd::MessageLevel::Info,
    );

    let bootstrapper = std::env::temp_dir().join("kaarjoo-webview2-setup.exe");
    let installed = std::fs::write(&bootstrapper, WEBVIEW2_BOOTSTRAPPER).is_ok()
        // Microsoft's own progress window is shown (no /silent), so the user sees the download.
        && Command::new(&bootstrapper)
            .arg("/install")
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
    let _ = std::fs::remove_file(&bootstrapper);

    if installed && installed_runtime_version().is_some() {
        return true;
    }
    message(
        "Kaarjoo Setup",
        &format!(
            "Microsoft Edge WebView2 could not be installed. Check the internet connection and run Kaarjoo Setup again, \
             or install the \"Evergreen\" runtime from {DOWNLOAD_PAGE} first.\n\n\
             نصب Microsoft Edge WebView2 انجام نشد. اتصال اینترنت را بررسی کنید و دوباره نصب‌کننده را اجرا کنید، \
             یا نسخهٔ Evergreen را از {DOWNLOAD_PAGE} نصب کنید."
        ),
        rfd::MessageLevel::Error,
    );
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_runtime_version_and_ignores_an_uninstalled_one() {
        let installed = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}\r\n    pv    REG_SZ    131.0.2903.70\r\n";
        assert_eq!(
            parse_runtime_version(installed).as_deref(),
            Some("131.0.2903.70")
        );
        let removed = "    pv    REG_SZ    0.0.0.0\r\n";
        assert_eq!(parse_runtime_version(removed), None);
        assert_eq!(parse_runtime_version("    pv    REG_SZ    \r\n"), None);
        assert_eq!(
            parse_runtime_version(
                "ERROR: The system was unable to find the specified registry key or value."
            ),
            None
        );
    }

    #[test]
    fn ships_microsofts_bootstrapper() {
        // A Windows executable, about 2 MB (the full offline runtime would be over 100 MB).
        assert_eq!(&WEBVIEW2_BOOTSTRAPPER[..2], b"MZ");
        assert!(WEBVIEW2_BOOTSTRAPPER.len() > 1_000_000 && WEBVIEW2_BOOTSTRAPPER.len() < 5_000_000);
    }
}
