//! Linux AppImage: give the running app a menu entry, so the desktop shows Luka's icon.
//!
//! GNOME on Wayland has no window icons: the top bar and the dock show the icon of the
//! `.desktop` file whose `StartupWMClass` matches the window (`Luka`), and a gear when none
//! does. An AppImage that is simply run has no such file. So when Luka runs from an AppImage,
//! it writes one to ~/.local/share/applications, with the icon beside it, pointing at the
//! AppImage. It also puts Luka in the app grid. `TryExec` hides the entry if the AppImage is
//! deleted, and the entry is rewritten on the next launch if the AppImage moves.
//!
//! Gear Lever and AppImageLauncher write their own entry; when one already starts this
//! AppImage, Luka leaves it at that, so the app doesn't show up twice.

use std::fs;
use std::path::{Path, PathBuf};

/// The entry's file name: not `Luka.desktop`, which the .deb installs, so neither hides the other.
const ENTRY_NAME: &str = "io.github.dejan.luka.appimage.desktop";
const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

pub fn install() {
    let Some(appimage) = std::env::var_os("APPIMAGE").map(PathBuf::from) else { return };
    let Some(data_home) = data_home() else { return };
    if let Err(e) = write_entry(&appimage, &data_home) {
        eprintln!("Luka: couldn't add the menu entry: {e}");
    }
}

fn data_home() -> Option<PathBuf> {
    match std::env::var_os("XDG_DATA_HOME") {
        Some(dir) if Path::new(&dir).is_absolute() => Some(PathBuf::from(dir)),
        _ => std::env::var_os("HOME").map(|home| Path::new(&home).join(".local/share")),
    }
}

fn write_entry(appimage: &Path, data_home: &Path) -> std::io::Result<()> {
    let apps = data_home.join("applications");
    let entry_path = apps.join(ENTRY_NAME);
    if started_by_other_entry(&apps, appimage) {
        // An installer's entry took over; ours would only show Luka twice.
        let _ = fs::remove_file(&entry_path);
        return Ok(());
    }

    let icon_path = data_home.join("icons/hicolor/256x256/apps/io.github.dejan.luka.appimage.png");
    if fs::read(&icon_path).ok().as_deref() != Some(ICON) {
        fs::create_dir_all(icon_path.parent().unwrap())?;
        fs::write(&icon_path, ICON)?;
    }

    let entry = entry_text(appimage, &icon_path);
    if fs::read_to_string(&entry_path).ok().as_deref() != Some(entry.as_str()) {
        fs::create_dir_all(&apps)?;
        // Written whole, then renamed, so the desktop never reads half a file.
        let tmp = apps.join(format!(".{ENTRY_NAME}.tmp"));
        fs::write(&tmp, entry)?;
        fs::rename(&tmp, &entry_path)?;
    }
    Ok(())
}

/// Does another entry in `apps` start this AppImage (as Gear Lever's and AppImageLauncher's do)?
fn started_by_other_entry(apps: &Path, appimage: &Path) -> bool {
    let Some(appimage) = appimage.to_str() else { return false };
    let Ok(dir) = fs::read_dir(apps) else { return false };
    dir.flatten().any(|f| {
        let name = f.file_name();
        let name = name.to_string_lossy();
        name.ends_with(".desktop")
            && name != ENTRY_NAME
            && fs::read_to_string(f.path()).is_ok_and(|text| {
                text.lines().any(|l| l.starts_with("Exec=") && l.contains(appimage))
            })
    })
}

fn entry_text(appimage: &Path, icon: &Path) -> String {
    let exec = appimage.to_string_lossy();
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=Luka\n\
         Comment=Program your Arduino with blocks\n\
         Exec={}\n\
         TryExec={}\n\
         Icon={}\n\
         StartupWMClass=Luka\n\
         Categories=Education;\n\
         Terminal=false\n",
        quote_exec(&exec),
        escape_value(&exec),
        escape_value(&icon.to_string_lossy()),
    )
}

/// A path as one argument of `Exec`, quoted as the Desktop Entry spec asks.
fn quote_exec(path: &str) -> String {
    let mut quoted = String::from("\"");
    for c in path.chars() {
        match c {
            '"' | '`' | '$' | '\\' => {
                quoted.push('\\');
                quoted.push(c);
            }
            '%' => quoted.push_str("%%"),
            _ => quoted.push(c),
        }
    }
    quoted.push('"');
    // The whole value is also a string value, whose own escapes come on top.
    escape_value(&quoted)
}

fn escape_value(s: &str) -> String {
    s.replace('\\', "\\\\").replace('\n', "\\n").replace('\t', "\\t").replace('\r', "\\r")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_paths_for_exec() {
        assert_eq!(quote_exec("/home/a/Luka.AppImage"), "\"/home/a/Luka.AppImage\"");
        assert_eq!(quote_exec("/home/a b/100%/$x"), "\"/home/a b/100%%/\\\\$x\"");
    }

    #[test]
    fn writes_and_keeps_the_entry_up_to_date() {
        let home = std::env::temp_dir().join(format!("luka-entry-{}", std::process::id()));
        let _ = fs::remove_dir_all(&home);
        let apps = home.join("applications");

        write_entry(Path::new("/opt/Luka.AppImage"), &home).unwrap();
        let entry = fs::read_to_string(apps.join(ENTRY_NAME)).unwrap();
        assert!(entry.contains("Exec=\"/opt/Luka.AppImage\"\n"));
        assert!(entry.contains("StartupWMClass=Luka\n"));
        let icon = home.join("icons/hicolor/256x256/apps/io.github.dejan.luka.appimage.png");
        assert!(entry.contains(&format!("Icon={}\n", icon.display())));
        assert_eq!(fs::read(&icon).unwrap(), ICON);

        // Moved: the entry follows.
        write_entry(Path::new("/home/a/Apps/Luka.AppImage"), &home).unwrap();
        let entry = fs::read_to_string(apps.join(ENTRY_NAME)).unwrap();
        assert!(entry.contains("TryExec=/home/a/Apps/Luka.AppImage\n"));

        // An installer's entry starts it: ours goes away.
        fs::write(
            apps.join("appimagekit_123-Luka.desktop"),
            "[Desktop Entry]\nExec=/home/a/Apps/Luka.AppImage %U\n",
        )
        .unwrap();
        write_entry(Path::new("/home/a/Apps/Luka.AppImage"), &home).unwrap();
        assert!(!apps.join(ENTRY_NAME).exists());

        fs::remove_dir_all(&home).unwrap();
    }
}
