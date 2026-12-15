//! Linux: may this user open the board's USB port?
//!
//! Linux gives USB serial ports (/dev/ttyACM*, /dev/ttyUSB*) to one group: `dialout` on Ubuntu,
//! Debian and Fedora, `uucp` on Arch and Manjaro. A user outside it can't upload or use the
//! Serial Monitor, and only finds out from avrdude's "Permission denied". So Luka checks
//! before it tries, says which group it is, and can add the user to it after a password
//! prompt (pkexec). Joining a group only counts for programs started after the next login,
//! so a user who has joined but not logged in again is told to restart, not to join again.
//!
//! Elsewhere every port counts as usable: Windows and macOS don't keep users from them.

use serde::Serialize;

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PortAccess {
    /// Luka can open the port.
    pub ok: bool,
    /// The group that may open it, when Luka can't, e.g. "dialout".
    pub group: Option<String>,
    /// The user is in that group already, but this login started before they joined.
    pub needs_restart: bool,
}

impl PortAccess {
    fn granted() -> Self {
        PortAccess { ok: true, group: None, needs_restart: false }
    }
}

/// From a line of /etc/group (`name:x:gid:alice,bob`): its name and members.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_group_line(line: &str) -> Option<(String, u32, Vec<String>)> {
    let mut f = line.trim().split(':');
    let name = f.next().filter(|n| !n.is_empty())?.to_string();
    let _password = f.next()?;
    let gid = f.next()?.parse().ok()?;
    let members = f
        .next()
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .map(String::from)
        .collect();
    Some((name, gid, members))
}

/// A group name usermod accepts and that is safe to pass to it: no options, no spaces.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn valid_group(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('-')
        && name.len() <= 32
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
}

#[cfg(target_os = "linux")]
mod linux {
    use super::*;
    use std::ffi::{CStr, CString};
    use std::os::unix::fs::MetadataExt;
    use std::process::Command;

    /// The group with this id, from the system's user database (which may be more than
    /// /etc/group, e.g. LDAP), else from /etc/group.
    fn group_by_gid(gid: u32) -> Option<(String, u32, Vec<String>)> {
        if let Ok(out) = Command::new("getent").args(["group", &gid.to_string()]).output() {
            if out.status.success() {
                if let Some(g) = String::from_utf8_lossy(&out.stdout).lines().find_map(parse_group_line) {
                    return Some(g);
                }
            }
        }
        std::fs::read_to_string("/etc/group")
            .ok()?
            .lines()
            .filter_map(parse_group_line)
            .find(|g| g.1 == gid)
    }

    /// The user's login name and their primary group id.
    pub fn user() -> Option<(String, u32)> {
        // SAFETY: getpwuid returns a pointer into static storage, or null; the name is copied
        // out at once. Luka calls it from no other thread at the same time.
        unsafe {
            let pw = libc::getpwuid(libc::getuid());
            if pw.is_null() {
                return None;
            }
            let name = CStr::from_ptr((*pw).pw_name).to_str().ok()?.to_string();
            Some((name, (*pw).pw_gid))
        }
    }

    pub fn check(port: &str) -> PortAccess {
        let Ok(path) = CString::new(port) else { return PortAccess::granted() };
        // access() asks the kernel, so it also counts ACLs and udev rules that open the port to all.
        // SAFETY: path is a valid C string for the length of the call.
        if unsafe { libc::access(path.as_ptr(), libc::R_OK | libc::W_OK) } == 0 {
            return PortAccess::granted();
        }
        // A port that is gone or can't be looked at: not a question of permission, so the upload
        // goes ahead and says what is wrong.
        let Ok(meta) = std::fs::metadata(port) else { return PortAccess::granted() };
        let Some((group, gid, members)) = group_by_gid(meta.gid()) else {
            return PortAccess::granted();
        };
        let needs_restart = user().is_some_and(|(name, primary)| primary == gid || members.contains(&name));
        PortAccess { ok: false, group: Some(group), needs_restart }
    }

    pub fn grant(group: &str) -> Result<(), String> {
        let (name, _) = user().ok_or("Luka couldn't tell who is logged in.")?;
        if !valid_group(group) {
            return Err(format!("\"{group}\" doesn't look like a group name."));
        }
        // pkexec asks for the password in a window of its own. The AppImage's libraries
        // must not leak into it.
        let out = Command::new("pkexec")
            .args(["usermod", "-aG", group, &name])
            .env_remove("LD_LIBRARY_PATH")
            .env_remove("LD_PRELOAD")
            .output()
            .map_err(|_| "This computer has no pkexec to ask for the password.".to_string())?;
        match out.status.code() {
            Some(0) => Ok(()),
            // 126: the password window was closed. 127: the password was wrong or not allowed.
            Some(126) | Some(127) => Err("The password wasn't given, so nothing was changed.".into()),
            _ => Err(String::from_utf8_lossy(&out.stderr).trim().to_string()),
        }
    }
}

/// Whether Luka may open `port`, and if not, which group it takes.
#[tauri::command(async)]
pub fn port_access(port: String) -> PortAccess {
    #[cfg(target_os = "linux")]
    return linux::check(&port);
    #[cfg(not(target_os = "linux"))]
    {
        let _ = port;
        PortAccess::granted()
    }
}

/// Adds the user to `group` after asking for the password. It counts from their next login.
#[tauri::command(async)]
pub fn grant_port_access(group: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    return linux::grant(&group);
    #[cfg(not(target_os = "linux"))]
    {
        let _ = group;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_group_lines() {
        assert_eq!(
            parse_group_line("dialout:x:20:alice,bob\n"),
            Some(("dialout".into(), 20, vec!["alice".into(), "bob".into()]))
        );
        assert_eq!(parse_group_line("uucp:x:14:"), Some(("uucp".into(), 14, vec![])));
        assert_eq!(parse_group_line("uucp:x:14"), Some(("uucp".into(), 14, vec![])));
        assert_eq!(parse_group_line("broken"), None);
        assert_eq!(parse_group_line(":x:1:"), None);
    }

    #[test]
    fn only_plain_group_names_reach_usermod() {
        assert!(valid_group("dialout"));
        assert!(valid_group("uucp"));
        assert!(!valid_group(""));
        assert!(!valid_group("-R"));
        assert!(!valid_group("dialout wheel"));
        assert!(!valid_group("a;b"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_port_that_is_not_there_is_not_a_permission_problem() {
        assert_eq!(port_access("/dev/ttyACM-not-here".into()), PortAccess::granted());
    }
}
