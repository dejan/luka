#[cfg(target_os = "linux")]
mod appimage_entry;
mod arduino;
pub mod mcp;
mod port_access;
mod projects;
mod serial;
mod settings;
#[cfg(target_os = "windows")]
mod snap;
mod updates;
mod window_drag;

use std::sync::Arc;
use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Run as an AppImage: a menu entry, so GNOME shows Luka's icon rather than a gear.
    #[cfg(target_os = "linux")]
    appimage_entry::install();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        // The window opens where it was left, at the size it was left. Only those: the
        // title bar's look stays as tauri.conf.json has it. The window starts hidden, is
        // moved here, and is shown once the page is ready, so it never jumps or shows blank.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(serial::SerialState::default())
        .manage(updates::UpdateState::default())
        .manage(Arc::new(mcp::McpState::default()))
        .setup(|app| {
            // Windows and Linux: no title bar. The app draws minimise, maximise and close at the
            // right end of its own top bar (WindowControls.tsx); the window keeps its resize edges.
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            if let Some(window) = app.get_webview_window("main") {
                window.set_decorations(false)?;
                // Hovering our maximise button opens Windows 11's Snap Layouts (see snap.rs).
                #[cfg(target_os = "windows")]
                snap::install(&window)?;
            }
            let saved = settings::load(app.handle());
            let state = app.state::<Arc<mcp::McpState>>().inner().clone();
            state.enabled.store(saved.mcp_enabled, std::sync::atomic::Ordering::SeqCst);
            app.manage(settings::SettingsState(std::sync::Mutex::new(saved)));
            mcp::start(app.handle().clone(), state);
            updates::start(app.handle().clone(), |app| {
                app.state::<settings::SettingsState>().0.lock().unwrap().auto_update
            });
            // The window plugin has put it back where it was left by now. The page shows it once
            // it has laid itself out (src/lib/appWindow.ts); should it never say so, it is shown anyway.
            if let Some(window) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    if !window.is_visible().unwrap_or(true) {
                        let _ = window.show();
                    }
                });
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
            port_access::port_access,
            port_access::grant_port_access,
            serial::serial_open,
            serial::serial_close,
            serial::serial_write,
            mcp::mcp_ready,
            mcp::mcp_respond,
            settings::get_settings,
            settings::set_projects_dir,
            settings::set_mcp_enabled,
            settings::set_auto_update,
            settings::set_last_project,
            settings::show_projects_folder,
            updates::update_status,
            updates::check_for_update,
            updates::restart_to_update,
            window_drag::drag_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Luka");
}
