//! Talks to the bundled arduino-cli: finding boards, compiling and uploading.
//!
//! arduino-cli ships as a Tauri sidecar. Its data directory (the AVR core and
//! toolchain) and user directory (Servo, LiquidCrystal, IRremote, Adafruit
//! NeoPixel) are bundled as app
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
    /// The USB ids name this very board. False for a clone's USB chip, where
    /// `fqbn` is only the likeliest guess and the app finds out by uploading.
    exact: bool,
}

#[derive(Serialize)]
pub struct CompileResult {
    success: bool,
    output: String,
}

fn arduino_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    // On Windows the resource dir comes back as a verbatim path (\\?\C:\...).
    // arduino-cli builds tool paths from it with forward slashes
    // (".../7.3.0-atmel3.6.1-arduino7/bin/avr-g++"), and Windows does not
    // turn those into separators inside a verbatim path, so the compiler is
    // never found. Hand arduino-cli the plain C:\... form instead.
    let dir = dunce::simplified(&app.path().resource_dir().map_err(|e| e.to_string())?)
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
    let dir = dunce::simplified(&app.path().app_cache_dir().map_err(|e| e.to_string())?).to_path_buf();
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

/// What the USB ids say about a board: its name, its fqbn, and whether the
/// ids are the board's own. A genuine board has ids of its own. A clone has a
/// stock USB-to-serial chip, the same on an Uno clone, an old Nano and some
/// Megas: for those the fqbn is the likeliest one, tried first at upload
/// (see src/lib/detect.ts).
fn identify(vid: u16, pid: u16) -> Option<(&'static str, &'static str, bool)> {
    match (vid, pid) {
        (0x2341 | 0x2A03, 0x0043 | 0x0001 | 0x0243) => Some(("Arduino Uno", "arduino:avr:uno", true)),
        (0x2341 | 0x2A03, 0x0010 | 0x0042 | 0x0242) => {
            Some(("Arduino Mega 2560", "arduino:avr:mega:cpu=atmega2560", true))
        }
        (0x2341 | 0x2A03, 0x0036 | 0x8036 | 0x0037 | 0x8037) => {
            Some(("Arduino Leonardo", "arduino:avr:leonardo", true))
        }
        // WCH's CH340 / CH341 and CH9102: most Uno, Nano and Mega clones.
        (0x1A86, 0x7523 | 0x5523 | 0x55D4) => Some(("Arduino (CH340)", "arduino:avr:uno", false)),
        // FTDI: the original Nano and older boards, which have the old bootloader.
        (0x0403, 0x6001) => Some(("Arduino (FTDI)", "arduino:avr:nano:cpu=atmega328old", false)),
        // Silicon Labs' CP210x: some clones.
        (0x10C4, 0xEA60) => Some(("Arduino (CP210x)", "arduino:avr:uno", false)),
        _ => None,
    }
}

/// Lists USB serial ports. This uses the OS directly instead of
/// `arduino-cli board list`, so it is fast enough to poll every few seconds.
#[tauri::command(async)]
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
                        exact: known.is_some_and(|k| k.2),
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
    // A serial monitor holding the port would make the upload fail.
    if let Some(port) = &port {
        serial.close_if(port);
    }
    run_compile(&app, "sketch", &code, fqbn, port, true).await
}

/// Compiles the sketch only to learn how much of the board's memory it takes: nothing is
/// uploaded and nothing is sent to the window. It builds in a folder of its own, so it
/// never touches the files of an upload.
#[tauri::command]
pub async fn measure_sketch(app: AppHandle, code: String, fqbn: String) -> Result<CompileResult, String> {
    run_compile(&app, "measure", &code, fqbn, None, false).await
}

#[derive(Serialize)]
pub struct BuildResult {
    success: bool,
    output: String,
    /// The compiled program in Intel HEX, for the virtual Arduino to run.
    hex: Option<String>,
}

/// Compiles the sketch for the virtual Arduino and hands back the machine code (a .hex file)
/// instead of uploading it. Builds in a folder of its own, like `measure_sketch`.
#[tauri::command]
pub async fn build_sketch(app: AppHandle, code: String, fqbn: String) -> Result<BuildResult, String> {
    let out_dir = cache_dir(&app)?.join("sim-out");
    let _ = std::fs::remove_dir_all(&out_dir);
    let result = run_compile_with(&app, "sim", &code, fqbn, None, false, Some(&out_dir)).await?;
    let hex = if result.success {
        std::fs::read_to_string(out_dir.join("sim.ino.hex")).ok()
    } else {
        None
    };
    Ok(BuildResult { success: result.success && hex.is_some(), output: result.output, hex })
}

/// `name` is the sketch's folder in the cache; arduino-cli wants the file inside named the same.
async fn run_compile(
    app: &AppHandle,
    name: &str,
    code: &str,
    fqbn: String,
    port: Option<String>,
    announce: bool,
) -> Result<CompileResult, String> {
    run_compile_with(app, name, code, fqbn, port, announce, None).await
}

/// `run_compile`, also writing the compiled files (the .hex among them) to `output_dir`.
async fn run_compile_with(
    app: &AppHandle,
    name: &str,
    code: &str,
    fqbn: String,
    port: Option<String>,
    announce: bool,
    output_dir: Option<&std::path::Path>,
) -> Result<CompileResult, String> {
    let sketch_dir = cache_dir(app)?.join(name);
    std::fs::create_dir_all(&sketch_dir).map_err(|e| e.to_string())?;
    std::fs::write(sketch_dir.join(format!("{name}.ino")), code).map_err(|e| e.to_string())?;

    let mut args: Vec<String> = vec!["compile".into(), "--fqbn".into(), fqbn, "--no-color".into()];
    if let Some(port) = port {
        args.extend(["--upload".into(), "--port".into(), port]);
    }
    if let Some(dir) = output_dir {
        args.extend(["--output-dir".into(), dir.to_string_lossy().into_owned()]);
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
                if announce {
                    let _ = app.emit("cli-output", line);
                }
            }
            CommandEvent::Error(err) => {
                output.push_str(&err);
                output.push('\n');
                if announce {
                    let _ = app.emit("cli-output", err);
                }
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

#[cfg(test)]
mod tests {
    use super::identify;

    #[test]
    fn genuine_boards_are_known_exactly_and_clone_chips_are_a_guess() {
        assert_eq!(identify(0x2341, 0x0043), Some(("Arduino Uno", "arduino:avr:uno", true)));
        assert_eq!(identify(0x2A03, 0x0042), Some(("Arduino Mega 2560", "arduino:avr:mega:cpu=atmega2560", true)));
        assert_eq!(identify(0x2341, 0x8036), Some(("Arduino Leonardo", "arduino:avr:leonardo", true)));
        assert_eq!(identify(0x1A86, 0x7523), Some(("Arduino (CH340)", "arduino:avr:uno", false)));
        assert_eq!(identify(0x0403, 0x6001), Some(("Arduino (FTDI)", "arduino:avr:nano:cpu=atmega328old", false)));
        assert_eq!(identify(0x10C4, 0xEA60).map(|k| k.2), Some(false));
        assert_eq!(identify(0x05AC, 0x1234), None);
    }
}
