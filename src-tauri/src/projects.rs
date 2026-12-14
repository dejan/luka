//! Projects live in one folder (the app's own unless another is chosen in
//! Settings), one `.diagram` file each. There is
//! no Save or Open: the app writes the open project as it changes and lists
//! what is in the folder.

use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;
use tauri::AppHandle;

const EXT: &str = "diagram";

#[derive(Serialize)]
pub struct ProjectEntry {
    /// The file's name without `.diagram`.
    id: String,
    /// The project's name, as written inside the file.
    name: String,
    /// When the file last changed, in milliseconds since 1970.
    updated: u64,
    /// How its program is written: "cpp" for a C++ project, otherwise "blocks".
    language: String,
}

/// The projects folder (the app's own, or the one chosen in Settings), made on first use.
fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = crate::settings::projects_dir(app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    Ok(dir)
}

/// Ids are file names, so they stay plain: no separators, no dots.
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
}

fn file(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err(format!("\"{id}\" is not a project id."));
    }
    Ok(dir(app)?.join(format!("{id}.{EXT}")))
}

#[tauri::command(async)]
pub fn list_projects(app: AppHandle) -> Result<Vec<ProjectEntry>, String> {
    let dir = dir(&app)?;
    let mut found = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| format!("Could not read {}: {e}", dir.display()))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some(EXT) {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|s| s.to_str()).map(str::to_string) else {
            continue;
        };
        if !valid_id(&id) {
            continue;
        }
        let json = fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
        let name = json
            .as_ref()
            .and_then(|json| json.get("name").and_then(|n| n.as_str()).map(str::to_string))
            .unwrap_or_else(|| id.clone());
        let cpp = json.as_ref().and_then(|json| json.get("language").and_then(|l| l.as_str())) == Some("cpp");
        let language = if cpp { "cpp" } else { "blocks" }.to_string();
        let updated = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        found.push(ProjectEntry { id, name, updated, language });
    }
    Ok(found)
}

#[tauri::command(async)]
pub fn read_project(app: AppHandle, id: String) -> Result<String, String> {
    let path = file(&app, &id)?;
    fs::read_to_string(&path).map_err(|e| format!("Could not open {}: {e}", path.display()))
}

/// Writes beside the file first and swaps it in, so a crash can't leave half a project.
#[tauri::command(async)]
pub fn write_project(app: AppHandle, id: String, contents: String) -> Result<(), String> {
    let path = file(&app, &id)?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, contents).map_err(|e| format!("Could not save {}: {e}", path.display()))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Could not save {}: {e}", path.display()))
}

#[tauri::command(async)]
pub fn delete_project(app: AppHandle, id: String) -> Result<(), String> {
    let path = file(&app, &id)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {}: {e}", path.display())),
    }
}

#[cfg(test)]
mod tests {
    use super::valid_id;

    #[test]
    fn ids_are_plain_file_names() {
        assert!(valid_id("traffic-light"));
        assert!(valid_id("my_project-2"));
        assert!(!valid_id(""));
        assert!(!valid_id("../secrets"));
        assert!(!valid_id("a/b"));
        assert!(!valid_id("a.b"));
        assert!(!valid_id("Caps"));
        assert!(!valid_id(&"x".repeat(81)));
    }
}
