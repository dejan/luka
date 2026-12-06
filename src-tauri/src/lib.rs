mod arduino;
mod serial;

use std::fs;

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Could not open {path}: {e}"))
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    fs::write(&path, contents).map_err(|e| format!("Could not save {path}: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(serial::SerialState::default())
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            write_text_file,
            arduino::list_ports,
            arduino::compile_sketch,
            arduino::upload_firmata,
            arduino::arduino_cli_version,
            serial::serial_open,
            serial::serial_close,
            serial::serial_write,
            serial::serial_write_bytes,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Diagrammatic");
}
