//! Talks to the bundled arduino-cli: finding boards, compiling and uploading.
//!
//! arduino-cli ships as a Tauri sidecar. Its data directory (the AVR core and
//! toolchain) and user directory (Servo, LiquidCrystal) are bundled as app
//! resources, so nothing is downloaded at run time and the app works offline.

use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_shell::{
    process::{Command, CommandEvent},
    ShellExt,
};

use crate::serial::SerialState;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Port {
    address: String,
    label: String,
    board_name: Option<String>,
    fqbn: Option<String>,
}

#[derive(Serialize)]
pub struct CompileResult {
    success: bool,
    output: String,
}

fn arduino_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("arduino-data");
    if !dir.join("data").exists() {
        return Err(format!(
            "The Arduino tools are missing from {}. Run `bun run setup:arduino` and rebuild.",
            dir.display()
        ));
    }
    Ok(dir)
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// The bundled arduino-cli, pointed at the bundled data so it never goes online.
fn arduino_cli(app: &AppHandle) -> Result<Command, String> {
    let data = arduino_data_dir(app)?;
    let cache = cache_dir(app)?;
    let cmd = app
        .shell()
        .sidecar("arduino-cli")
        .map_err(|e| format!("Could not find arduino-cli: {e}"))?
        .env("ARDUINO_DIRECTORIES_DATA", data.join("data"))
        .env("ARDUINO_DIRECTORIES_USER", data.join("user"))
        .env("ARDUINO_DIRECTORIES_DOWNLOADS", cache.join("downloads"))
        .env("ARDUINO_BUILD_CACHE_PATH", cache.join("build-cache"))
        .env("ARDUINO_UPDATER_ENABLE_NOTIFICATION", "false")
        .env("ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL", "false");
    Ok(cmd)
}

/// Known USB IDs of Uno-kit boards and common clones.
fn identify(vid: u16, pid: u16) -> Option<(&'static str, &'static str)> {
    match (vid, pid) {
        (0x2341 | 0x2A03, 0x0043 | 0x0001 | 0x0243) => Some(("Arduino Uno", "arduino:avr:uno")),
        (0x2341 | 0x2A03, 0x0010 | 0x0042 | 0x0242) => {
            Some(("Arduino Mega 2560", "arduino:avr:mega:cpu=atmega2560"))
        }
        (0x2341 | 0x2A03, 0x0036 | 0x8036 | 0x0037 | 0x8037) => {
            Some(("Arduino Leonardo", "arduino:avr:leonardo"))
        }
        (0x1A86, 0x7523) => Some(("Arduino (CH340)", "arduino:avr:uno")),
        (0x0403, 0x6001) => Some(("Arduino (FTDI)", "arduino:avr:nano:cpu=atmega328old")),
        _ => None,
    }
}

/// Lists USB serial ports. This uses the OS directly instead of
/// `arduino-cli board list`, so it is fast enough to poll every few seconds.
#[tauri::command]
pub fn list_ports() -> Result<Vec<Port>, String> {
    let ports = serialport::available_ports().map_err(|e| e.to_string())?;
    let mut out: Vec<Port> = ports
        .into_iter()
        .filter_map(|p| {
            // On macOS every device shows up twice; /dev/cu.* is the one to use.
            if cfg!(target_os = "macos") && p.port_name.starts_with("/dev/tty.") {
                return None;
            }
            match p.port_type {
                serialport::SerialPortType::UsbPort(usb) => {
                    let known = identify(usb.vid, usb.pid);
                    let label = usb
                        .product
                        .clone()
                        .map(|prod| format!("{prod} ({})", p.port_name))
                        .unwrap_or_else(|| p.port_name.clone());
                    Some(Port {
                        address: p.port_name,
                        label,
                        board_name: known.map(|k| k.0.to_string()),
                        fqbn: known.map(|k| k.1.to_string()),
                    })
                }
                _ => None,
            }
        })
        .collect();
    // Recognised boards first.
    out.sort_by_key(|p| p.board_name.is_none());
    Ok(out)
}

#[tauri::command]
pub async fn arduino_cli_version(app: AppHandle) -> Result<String, String> {
    let out = arduino_cli(&app)?
        .args(["version"])
        .output()
        .await
        .map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Compiles the sketch and, when `port` is given, uploads it.
/// Each line of arduino-cli output is sent to the window as a `cli-output` event.
#[tauri::command]
pub async fn compile_sketch(
    app: AppHandle,
    serial: State<'_, SerialState>,
    code: String,
    fqbn: String,
    port: Option<String>,
) -> Result<CompileResult, String> {
    let sketch_dir = cache_dir(&app)?.join("sketch");
    std::fs::create_dir_all(&sketch_dir).map_err(|e| e.to_string())?;
    std::fs::write(sketch_dir.join("sketch.ino"), &code).map_err(|e| e.to_string())?;
    run_compile(&app, &serial, sketch_dir, fqbn, port).await
}

/// Uploads StandardFirmata (bundled with the Firmata library), which lets
/// Live mode drive the board's pins from the computer.
#[tauri::command]
pub async fn upload_firmata(
    app: AppHandle,
    serial: State<'_, SerialState>,
    fqbn: String,
    port: String,
) -> Result<CompileResult, String> {
    let sketch_dir = arduino_data_dir(&app)?
        .join("user")
        .join("libraries")
        .join("Firmata")
        .join("examples")
        .join("StandardFirmata");
    if !sketch_dir.exists() {
        return Err("StandardFirmata is missing. Run `bun run setup:arduino` and rebuild.".into());
    }
    run_compile(&app, &serial, sketch_dir, fqbn, Some(port)).await
}

async fn run_compile(
    app: &AppHandle,
    serial: &SerialState,
    sketch_dir: PathBuf,
    fqbn: String,
    port: Option<String>,
) -> Result<CompileResult, String> {
    // A serial monitor holding the port would make the upload fail.
    if let Some(port) = &port {
        serial.close_if(port);
    }

    let mut args: Vec<String> = vec!["compile".into(), "--fqbn".into(), fqbn, "--no-color".into()];
    if let Some(port) = port {
        args.extend(["--upload".into(), "--port".into(), port]);
    }
    args.push(sketch_dir.to_string_lossy().into_owned());

    let (mut rx, _child) = arduino_cli(app)?
        .args(args)
        .spawn()
        .map_err(|e| format!("Could not start arduino-cli: {e}"))?;

    let mut output = String::new();
    let mut success = false;
    while let Some(event) = rx.recv().await {
        match event {
            CommandEvent::Stdout(bytes) | CommandEvent::Stderr(bytes) => {
                let line = String::from_utf8_lossy(&bytes).trim_end().to_string();
                output.push_str(&line);
                output.push('\n');
                let _ = app.emit("cli-output", line);
            }
            CommandEvent::Error(err) => {
                output.push_str(&err);
                output.push('\n');
                let _ = app.emit("cli-output", err);
            }
            CommandEvent::Terminated(status) => {
                success = status.code == Some(0);
                break;
            }
            _ => {}
        }
    }
    Ok(CompileResult { success, output })
}
