mod arduino;
pub mod mcp;
mod projects;
mod serial;
mod settings;

use std::sync::Arc;
use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        // Windows 11: hovering our own maximise button (id window-maximize, WindowControls.tsx)
        // opens the Snap Layouts flyout, as on a real title bar. It lays an invisible native
        // window over the button that answers Windows as a maximise button would, and maximises
        // or restores on a click. Does nothing on other systems.
        .plugin(tauri_plugin_snap_layout::SnapLayoutArea::new().button_id("window-maximize").build())
        // The window opens where it was left, at the size it was left. Only those: the
        // title bar's look stays as tauri.conf.json has it. The window starts hidden and is
        // shown in setup, once it has been moved, so it doesn't appear elsewhere and jump.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
                .build(),
        )
        .manage(serial::SerialState::default())
        .manage(Arc::new(mcp::McpState::default()))
        .setup(|app| {
            // Windows: no title bar. The app draws minimise, maximise and close at the right end
            // of its own top bar (WindowControls.tsx); the window keeps its shadow and resize edges.
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                window.set_decorations(false)?;
            }
            let saved = settings::load(app.handle());
            let state = app.state::<Arc<mcp::McpState>>().inner().clone();
            state.enabled.store(saved.mcp_enabled, std::sync::atomic::Ordering::SeqCst);
            app.manage(settings::SettingsState(std::sync::Mutex::new(saved)));
            mcp::start(app.handle().clone(), state);
            // The window plugin has put it back where it was left by now: show it there.
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
            }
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
            arduino::build_sketch,
            arduino::arduino_cli_version,
            serial::serial_open,
            serial::serial_close,
            serial::serial_write,
            mcp::mcp_ready,
            mcp::mcp_respond,
            settings::get_settings,
            settings::set_projects_dir,
            settings::set_mcp_enabled,
            settings::set_last_project,
            settings::show_projects_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Luka");
}
