//! Keeps the app up to date. Release builds look for a newer build at the rolling "latest"
//! GitHub release (`plugins.updater` in tauri.conf.json), about a minute after the start and
//! every few hours after that, and download it in the background. Where the app can be
//! replaced without asking anyone (a Mac app or an AppImage in a folder the person may write
//! to), the new version is put in place right away and starts the next time the app does;
//! "Restart to update" in the top bar starts it now. The Windows installer and a Debian
//! package need the app closed, or a password, so those wait for that button.
//!
//! Every download is checked against the public key in tauri.conf.json before it is used.
//! Builds made on someone's own computer never update themselves: only the release build
//! (.github/workflows/build.yml) sets `LUKA_UPDATES`. See docs/updates.md.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::utils::config::BundleType;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// True in the release build from CI.
const RELEASE_BUILD: bool = option_env!("LUKA_UPDATES").is_some();
/// The first look, once the app has settled.
const FIRST_CHECK: Duration = Duration::from_secs(60);
/// Then this often, for an app that is left open for days.
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// Where updating is, as the Settings page and the top bar show it.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Status {
    /// This copy doesn't update itself: built locally, or a kind of install it can't replace.
    Unavailable,
    /// Nothing looked for yet.
    Idle,
    Checking,
    UpToDate,
    Downloading {
        version: String,
        /// None while the size isn't known.
        percent: Option<u8>,
    },
    /// The new version is here. `installed`: it is already in place and starts with the app.
    Ready { version: String, installed: bool },
    Failed { message: String },
}

#[derive(Default)]
pub struct UpdateState {
    status: Mutex<Option<Status>>,
    /// A downloaded update that still has to be installed, and its bytes.
    pending: Mutex<Option<(Update, Vec<u8>)>>,
    /// A check or download is under way.
    busy: AtomicBool,
}

/// How a kind of install takes an update.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Install {
    /// The files can be swapped while the app runs, with no questions asked.
    Quietly,
    /// It needs the app closed (Windows installer) or a password (Debian package, an app in a
    /// folder only an administrator may change), so it waits for "Restart to update".
    OnRestart,
}

/// What a kind of install allows. None: the updater can't replace it.
pub fn install_kind(bundle: Option<BundleType>, folder_writable: bool) -> Option<Install> {
    match bundle? {
        BundleType::App | BundleType::AppImage if folder_writable => Some(Install::Quietly),
        BundleType::App | BundleType::AppImage | BundleType::Deb | BundleType::Nsis => Some(Install::OnRestart),
        _ => None,
    }
}

/// The folder the updater swaps files in: the one holding Luka.app or the AppImage.
fn install_folder() -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        // Luka.app/Contents/MacOS/Luka
        let exe = std::env::current_exe().ok()?;
        Some(exe.parent()?.parent()?.parent()?.parent()?.to_path_buf())
    } else if cfg!(target_os = "linux") {
        Some(PathBuf::from(std::env::var_os("APPIMAGE")?).parent()?.to_path_buf())
    } else {
        None
    }
}

/// A file can be made in the folder, so the updater needs no password there.
fn writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".luka-update-check-{}", std::process::id()));
    let ok = std::fs::write(&probe, b"").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

fn this_install() -> Option<Install> {
    if !RELEASE_BUILD {
        return None;
    }
    let bundle = tauri::utils::platform::bundle_type();
    let folder_writable = install_folder().is_some_and(|dir| writable(&dir));
    install_kind(bundle, folder_writable)
}

fn set(app: &AppHandle, status: Status) {
    let state = app.state::<UpdateState>();
    *state.status.lock().unwrap() = Some(status.clone());
    let _ = app.emit("update-status", status);
}

fn current(app: &AppHandle) -> Status {
    let state = app.state::<UpdateState>();
    let status = state.status.lock().unwrap().clone();
    status.unwrap_or(if this_install().is_some() { Status::Idle } else { Status::Unavailable })
}

/// Looks for a newer version and downloads it; installs it too where that needs no one.
async fn check_and_fetch(app: &AppHandle) {
    let Some(install) = this_install() else {
        return set(app, Status::Unavailable);
    };
    // One at a time, and a version already waiting is enough.
    if matches!(current(app), Status::Ready { .. }) {
        return;
    }
    let state = app.state::<UpdateState>();
    if state.busy.swap(true, Ordering::SeqCst) {
        return;
    }
    let result = fetch(app, install).await;
    app.state::<UpdateState>().busy.store(false, Ordering::SeqCst);
    if let Err(message) = result {
        set(app, Status::Failed { message });
    }
}

async fn fetch(app: &AppHandle, install: Install) -> Result<(), String> {
    set(app, Status::Checking);
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(update) = update else {
        set(app, Status::UpToDate);
        return Ok(());
    };
    let version = update.version.clone();
    set(app, Status::Downloading { version: version.clone(), percent: None });

    let (mut got, mut shown) = (0u64, None);
    let bytes = update
        .download(
            |chunk, total| {
                got += chunk as u64;
                let percent = total.filter(|t| *t > 0).map(|t| (got * 100 / t).min(100) as u8);
                if percent != shown {
                    shown = percent;
                    set(app, Status::Downloading { version: version.clone(), percent });
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;

    if install == Install::Quietly {
        update.install(&bytes).map_err(|e| e.to_string())?;
        set(app, Status::Ready { version, installed: true });
    } else {
        *app.state::<UpdateState>().pending.lock().unwrap() = Some((update, bytes));
        set(app, Status::Ready { version, installed: false });
    }
    Ok(())
}

/// Starts looking for updates in the background, while `auto` says to.
pub fn start(app: AppHandle, auto: impl Fn(&AppHandle) -> bool + Send + 'static) {
    if this_install().is_none() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        loop {
            if auto(&app) {
                check_and_fetch(&app).await;
            }
            if matches!(current(&app), Status::Ready { .. }) {
                break;
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

#[tauri::command]
pub fn update_status(app: AppHandle) -> Status {
    current(&app)
}

/// "Check for updates" on the Settings page: looks now, whatever the setting.
#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Status {
    check_and_fetch(&app).await;
    current(&app)
}

/// Puts a downloaded version in place, if it isn't yet, and starts it. On Windows the
/// installer closes the app and opens it again when it is done.
#[tauri::command]
pub fn restart_to_update(app: AppHandle) -> Result<(), String> {
    let pending = app.state::<UpdateState>().pending.lock().unwrap().take();
    if let Some((update, bytes)) = pending {
        if let Err(e) = update.install(&bytes) {
            let message = format!("Could not install the update: {e}");
            set(&app, Status::Failed { message: message.clone() });
            return Err(message);
        }
    } else if !matches!(current(&app), Status::Ready { installed: true, .. }) {
        return Err("There is no update to install.".into());
    }
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_each_install_allows() {
        assert_eq!(install_kind(Some(BundleType::App), true), Some(Install::Quietly));
        assert_eq!(install_kind(Some(BundleType::AppImage), true), Some(Install::Quietly));
        // An app only an administrator may replace asks for a password, so not in the background.
        assert_eq!(install_kind(Some(BundleType::App), false), Some(Install::OnRestart));
        assert_eq!(install_kind(Some(BundleType::AppImage), false), Some(Install::OnRestart));
        // The Windows installer closes the app; dpkg needs a password.
        assert_eq!(install_kind(Some(BundleType::Nsis), true), Some(Install::OnRestart));
        assert_eq!(install_kind(Some(BundleType::Deb), true), Some(Install::OnRestart));
        // Not built, or not packaged at all (`bun tauri dev`).
        assert_eq!(install_kind(Some(BundleType::Rpm), true), None);
        assert_eq!(install_kind(None, true), None);
    }

    #[test]
    fn status_as_the_page_reads_it() {
        let json = serde_json::to_value(Status::Ready { version: "0.1.42".into(), installed: true }).unwrap();
        assert_eq!(json, serde_json::json!({ "state": "ready", "version": "0.1.42", "installed": true }));
        let json = serde_json::to_value(Status::Downloading { version: "0.1.42".into(), percent: Some(50) }).unwrap();
        assert_eq!(json, serde_json::json!({ "state": "downloading", "version": "0.1.42", "percent": 50 }));
        assert_eq!(serde_json::to_value(Status::UpToDate).unwrap(), serde_json::json!({ "state": "upToDate" }));
    }
}
