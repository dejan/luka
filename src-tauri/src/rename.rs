//! The app's identifier was `com.dejan.diagrammatic` before the app was named Luka. Every
//! folder the system keeps for the app is named after the identifier: settings, the projects
//! folder (unless another was chosen), where the window was left, and the web view's own data
//! with its saved theme and autosave. At the start, before any of them is used, each old folder
//! is moved to the new name, so nothing is lost. A folder that already has the new name is left
//! as it is, and so is the old one beside it.

use std::fs;
use std::path::{Path, PathBuf};

const OLD_IDENTIFIER: &str = "com.dejan.diagrammatic";

/// The folders the app's own folders are kept in, each once.
fn bases() -> Vec<PathBuf> {
    let mut bases: Vec<PathBuf> =
        [dirs::data_dir(), dirs::data_local_dir(), dirs::config_dir(), dirs::cache_dir()].into_iter().flatten().collect();
    // macOS keeps the web view's data, localStorage among it, apart from the rest.
    #[cfg(target_os = "macos")]
    if let Some(home) = dirs::home_dir() {
        bases.push(home.join("Library").join("WebKit"));
    }
    bases.sort();
    bases.dedup();
    bases
}

/// Moves `<base>/<old>` to `<base>/<new>` in each base where only the old one is there.
/// Returns the folders that were moved, by their new path.
pub fn move_folders(bases: &[PathBuf], old: &str, new: &str) -> Vec<PathBuf> {
    let mut moved = Vec::new();
    if old == new {
        return moved;
    }
    for base in bases {
        let from = base.join(old);
        let to = base.join(new);
        if is_dir(&from) && !to.exists() && fs::rename(&from, &to).is_ok() {
            moved.push(to);
        }
    }
    moved
}

fn is_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).map(|m| m.is_dir()).unwrap_or(false)
}

/// Run before the app starts, with the identifier in tauri.conf.json.
pub fn migrate(identifier: &str) {
    move_folders(&bases(), OLD_IDENTIFIER, identifier);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("luka-rename-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn moves_the_old_folder_with_what_is_in_it() {
        let base = temp("moves");
        fs::create_dir_all(base.join("old/projects")).unwrap();
        fs::write(base.join("old/settings.json"), "{}").unwrap();
        let moved = move_folders(&[base.clone()], "old", "new");
        assert_eq!(moved, vec![base.join("new")]);
        assert!(!base.join("old").exists());
        assert!(base.join("new/projects").is_dir());
        assert_eq!(fs::read_to_string(base.join("new/settings.json")).unwrap(), "{}");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn leaves_both_when_the_new_folder_is_there() {
        let base = temp("both");
        fs::create_dir_all(base.join("old")).unwrap();
        fs::create_dir_all(base.join("new")).unwrap();
        fs::write(base.join("new/settings.json"), "new").unwrap();
        assert!(move_folders(&[base.clone()], "old", "new").is_empty());
        assert!(base.join("old").is_dir());
        assert_eq!(fs::read_to_string(base.join("new/settings.json")).unwrap(), "new");
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn does_nothing_without_an_old_folder() {
        let base = temp("none");
        assert!(move_folders(&[base.clone()], "old", "new").is_empty());
        assert!(!base.join("new").exists());
        fs::remove_dir_all(&base).unwrap();
    }
}
