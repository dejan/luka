mod arduino;
pub mod mcp;
mod projects;
mod serial;

use std::sync::Arc;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(serial::SerialState::default())
        .manage(Arc::new(mcp::McpState::default()))
        .setup(|app| {
            let state = app.state::<Arc<mcp::McpState>>().inner().clone();
            mcp::start(app.handle().clone(), state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            projects::list_projects,
            projects::read_project,
            projects::write_project,
            projects::delete_project,
            arduino::list_ports,
            arduino::compile_sketch,
            arduino::measure_sketch,
            arduino::arduino_cli_version,
            serial::serial_open,
            serial::serial_close,
            serial::serial_write,
            mcp::mcp_ready,
            mcp::mcp_respond,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Diagrammatic");
}
