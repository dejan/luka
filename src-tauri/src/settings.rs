//! The app's own settings: where projects are kept, whether AI agents may
//! drive the app, whether it keeps itself up to date, and which project was open last. They live in `<app data>/settings.json`, are read once at
//! the start and written whenever one changes. The Settings page shows them.

use crate::mcp::McpState;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};

/// What is written to `settings.json`. A missing key means its default.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Saved {
    /// The folder projects are kept in. None for the app's own folder.
    pub projects_dir: Option<String>,
    /// AI agents such as Claude may drive the app over MCP.
    pub mcp_enabled: bool,
    /// The project that was open when the app was last used, so it opens again.
    pub last_project: Option<String>,
    /// Look for a newer version now and then and download it (src/updates.rs).
    pub auto_update: bool,
}

impl Default for Saved {
    fn default() -> Self {
        Saved { projects_dir: None, mcp_enabled: true, last_project: None, auto_update: true }
    }
}

/// The settings in use, shared by every command.
pub struct SettingsState(pub Mutex<Saved>);

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| format!("Could not find the app's folder: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    Ok(dir.join("settings.json"))
}

/// A broken or missing file gives the defaults.
pub fn parse(text: &str) -> Saved {
    serde_json::from_str(text).unwrap_or_default()
}

pub fn load(app: &AppHandle) -> Saved {
    file(app).ok().and_then(|path| fs::read_to_string(path).ok()).map(|text| parse(&text)).unwrap_or_default()
}

fn save(app: &AppHandle, saved: &Saved) -> Result<(), String> {
    let path = file(app)?;
    let text = serde_json::to_string_pretty(saved).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, text).map_err(|e| format!("Could not save the settings: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Could not save the settings: {e}"))
}

/// Changes the settings and writes them. Nothing changes if they can't be written.
fn update(app: &AppHandle, change: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let state = app.state::<SettingsState>();
    let mut current = state.0.lock().unwrap();
    let mut next = current.clone();
    change(&mut next);
    save(app, &next)?;
    *current = next;
    Ok(())
}

/// `<app data>/projects`: where projects are kept unless another folder was chosen.
pub fn default_projects_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not find the app's folder: {e}"))?
        .join("projects"))
}

/// The folder projects are kept in right now.
pub fn projects_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let chosen = app.state::<SettingsState>().0.lock().unwrap().projects_dir.clone();
    match chosen {
        Some(path) if !path.trim().is_empty() => Ok(PathBuf::from(path)),
        _ => default_projects_dir(app),
    }
}

/// A folder projects can be kept in: a full path to a folder that can be written to.
pub fn check_folder(path: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err(format!("\"{}\" is not a full path to a folder.", path.display()));
    }
    fs::create_dir_all(path).map_err(|e| format!("Could not use {}: {e}", path.display()))?;
    let probe = path.join(".luka-check");
    fs::write(&probe, b"").map_err(|e| format!("Could not write to {}: {e}", path.display()))?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

/// Everything the Settings page shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    projects_dir: String,
    default_projects_dir: String,
    /// The projects folder is one the person chose, not the app's own.
    projects_dir_chosen: bool,
    mcp_enabled: bool,
    /// The MCP server has its port. False when another program had it at the start.
    mcp_listening: bool,
    mcp_url: String,
    /// This program's own path: what a stdio MCP client runs with `--mcp`.
    mcp_command: String,
    version: String,
    auto_update: bool,
    /// The project that was open last. None before any was.
    last_project: Option<String>,
}

fn describe(app: &AppHandle) -> Result<Settings, String> {
    let saved = app.state::<SettingsState>().0.lock().unwrap().clone();
    let default = default_projects_dir(app)?;
    let dir = projects_dir(app)?;
    let mcp = app.state::<Arc<McpState>>();
    Ok(Settings {
        projects_dir_chosen: dir != default,
        projects_dir: dir.display().to_string(),
        default_projects_dir: default.display().to_string(),
        mcp_enabled: saved.mcp_enabled,
        mcp_listening: mcp.listening.load(Ordering::SeqCst),
        mcp_url: format!("http://127.0.0.1:{}/mcp", crate::mcp::port()),
        mcp_command: crate::mcp::program_path().map(|p| p.display().to_string()).unwrap_or_default(),
        // tauri.conf.json's, which the release build stamps (scripts/release-version.ts).
        version: app.package_info().version.to_string(),
        auto_update: saved.auto_update,
        last_project: saved.last_project,
    })
}

#[tauri::command(async)]
pub fn get_settings(app: AppHandle) -> Result<Settings, String> {
    describe(&app)
}

/// Keeps projects in another folder from now on, or in the app's own with no path.
/// Projects already saved stay where they are.
#[tauri::command(async)]
pub fn set_projects_dir(app: AppHandle, path: Option<String>) -> Result<Settings, String> {
    let path = path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty());
    let default = default_projects_dir(&app)?;
    let chosen = match path {
        Some(p) if Path::new(&p) != default => {
            check_folder(Path::new(&p))?;
            Some(p)
        }
        _ => None,
    };
    update(&app, |s| s.projects_dir = chosen)?;
    describe(&app)
}

/// Lets AI agents drive the app over MCP, or stops them.
#[tauri::command(async)]
pub fn set_mcp_enabled(app: AppHandle, enabled: bool) -> Result<Settings, String> {
    update(&app, |s| s.mcp_enabled = enabled)?;
    app.state::<Arc<McpState>>().enabled.store(enabled, Ordering::SeqCst);
    describe(&app)
}

/// Lets the app look for updates by itself, or stops it. "Check for updates" still works.
#[tauri::command(async)]
pub fn set_auto_update(app: AppHandle, enabled: bool) -> Result<Settings, String> {
    update(&app, |s| s.auto_update = enabled)?;
    describe(&app)
}

/// Remembers the project on screen, so the next start opens it again.
#[tauri::command(async)]
pub fn set_last_project(app: AppHandle, id: String) -> Result<(), String> {
    let unchanged = app.state::<SettingsState>().0.lock().unwrap().last_project.as_deref() == Some(id.as_str());
    if unchanged {
        return Ok(());
    }
    update(&app, |s| s.last_project = Some(id))
}

/// Opens the projects folder in Finder, Explorer or the desktop's file manager.
#[tauri::command(async)]
pub fn show_projects_folder(app: AppHandle) -> Result<(), String> {
    let dir = projects_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    let program = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(target_os = "windows") {
        "explorer"
    } else {
        "xdg-open"
    };
    std::process::Command::new(program)
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open {}: {e}", dir.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_keys_are_defaults() {
        assert_eq!(parse("{}"), Saved::default());
        assert_eq!(parse("not json"), Saved::default());
        assert_eq!(parse(r#"{"mcpEnabled":false}"#), Saved { mcp_enabled: false, ..Saved::default() });
        assert_eq!(
            parse(r#"{"projectsDir":"/home/kid/Arduino","somethingNewer":1}"#),
            Saved { projects_dir: Some("/home/kid/Arduino".into()), ..Saved::default() }
        );
        assert_eq!(parse(r#"{"lastProject":"blink"}"#), Saved { last_project: Some("blink".into()), ..Saved::default() });
        assert!(Saved::default().auto_update, "updates are on until turned off");
        assert_eq!(parse(r#"{"autoUpdate":false}"#), Saved { auto_update: false, ..Saved::default() });
    }

    #[test]
    fn written_settings_read_back() {
        let saved = Saved {
            projects_dir: Some("/tmp/projects".into()),
            mcp_enabled: false,
            last_project: Some("blink".into()),
            auto_update: false,
        };
        assert_eq!(parse(&serde_json::to_string_pretty(&saved).unwrap()), saved);
    }

    #[test]
    fn a_projects_folder_is_a_full_path_that_can_be_written() {
        assert!(check_folder(Path::new("projects")).is_err());
        let dir = std::env::temp_dir().join(format!("luka-test-{}", std::process::id())).join("nested");
        assert!(check_folder(&dir).is_ok());
        assert!(dir.is_dir());
        assert!(fs::read_dir(&dir).unwrap().next().is_none(), "the check leaves nothing behind");
        let _ = fs::remove_dir_all(dir.parent().unwrap());
    }
}
