//! Dragging the window by the app's own top bars, which stand in for the title bar on Windows
//! and Linux (WindowControls.tsx).
//!
//! On Linux the window manager takes the mouse as soon as a drag starts, so the page never
//! hears the button come up again. WebKit then takes the button for still held: the next
//! press on the page counts as a second button, sends no `pointerdown`, and a menu that opens
//! on `pointerdown` (the project and device pickers) needs a second click. So before the
//! drag starts, the web view is told the button came up. The window manager still has the
//! real button and goes on moving the window.
//!
//! The page asks for the drag here instead of through Tauri's own drag-region script on Linux
//! (src/lib/windowDrag.ts). Elsewhere this is Tauri's own `start_dragging`.

#[tauri::command]
pub fn drag_window(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let dragged = window.clone();
        return window
            .with_webview(move |webview| {
                release_button(&webview.inner());
                let _ = dragged.start_dragging();
            })
            .map_err(|e| e.to_string());
    }
    #[cfg(not(target_os = "linux"))]
    window.start_dragging().map_err(|e| e.to_string())
}

/// Hands the web view a release of the left button where the pointer is.
#[cfg(target_os = "linux")]
fn release_button(view: &webkit2gtk::WebView) {
    use gtk::gdk;
    use gtk::glib::translate::ToGlibPtr;
    use gtk::prelude::*;

    let Some(window) = view.window() else { return };
    let Some(pointer) = window.display().default_seat().and_then(|seat| seat.pointer()) else { return };
    let (_, x, y, _) = window.device_position_double(&pointer);

    let mut event = gdk::Event::new(gdk::EventType::ButtonRelease);
    event.set_device(Some(&pointer));
    // SAFETY: a ButtonRelease event is a GdkEventButton. The event owns the window reference
    // it is given (freeing the event drops it), and `event` is not touched elsewhere meanwhile.
    unsafe {
        let button = ToGlibPtr::<*mut gdk::ffi::GdkEvent>::to_glib_none(&event).0 as *mut gdk::ffi::GdkEventButton;
        (*button).window = ToGlibPtr::<*mut gdk::ffi::GdkWindow>::to_glib_full(&window);
        (*button).send_event = 1;
        (*button).time = gdk::ffi::GDK_CURRENT_TIME as u32;
        (*button).x = x;
        (*button).y = y;
        (*button).state = gdk::ffi::GDK_BUTTON1_MASK;
        (*button).button = 1;
    }
    gtk::main_do_event(&mut event);
}
