//! Windows 11 Snap Layouts for our own maximise button.
//!
//! The window has no title bar on Windows (see `lib.rs`), and its minimise, maximise and close
//! buttons are drawn by the page (`WindowControls.tsx`). Windows only shows the Snap Layouts
//! flyout when the window under the pointer answers `WM_NCHITTEST` with `HTMAXBUTTON`, and the
//! page can't: WebView2 is a child window over the whole client area that answers for itself.
//!
//! So a small native child window sits over the page's maximise button, never paints (the
//! button shows through), and answers as a maximise button. Windows then shows the flyout on
//! hover, and a click maximises or restores. The page can't see the pointer there any more, so
//! the hover is sent to it as the `window-maximize-hover` event (true on enter, false on leave).
//!
//! The overlay is placed by arithmetic, not by measuring the page: the buttons are BUTTON_WIDTH
//! wide, BAR_HEIGHT tall, at the window's top right, with close right of maximise. Keep these in
//! step with WindowControls.tsx and the top bars' h-10.
//!
//! Same technique as tauri-plugin-frame (MIT), whose overlay is verified to work. The window
//! style matters: WS_CLIPSIBLINGS is what keeps WebView2 from winning the hit test.

use std::cell::RefCell;

use tauri::{Emitter, Runtime, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    Graphics::Gdi::{GetStockObject, HBRUSH, NULL_BRUSH},
    System::LibraryLoader::GetModuleHandleW,
    UI::{
        HiDpi::GetDpiForWindow,
        Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT},
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, GetClientRect, IsZoomed, LoadCursorW, PostMessageW,
            RegisterClassExW, SetWindowPos, HTMAXBUTTON, HWND_TOP, IDC_ARROW, SC_MAXIMIZE,
            SC_RESTORE, SWP_NOACTIVATE, SWP_SHOWWINDOW, WM_DPICHANGED, WM_NCHITTEST,
            WM_NCLBUTTONDBLCLK, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP, WM_NCMOUSELEAVE,
            WM_NCMOUSEMOVE, WM_SIZE, WM_SYSCOMMAND, WM_WINDOWPOSCHANGED, WNDCLASSEXW, WS_CHILD, WS_CLIPSIBLINGS,
            WS_VISIBLE,
        },
    },
};

/// Width of each window button, in CSS pixels (w-[46px] in WindowControls.tsx).
const BUTTON_WIDTH: i32 = 46;
/// Height of the top bars the buttons sit in (h-10).
const BAR_HEIGHT: i32 = 40;
/// Buttons to the right of maximise: close.
const RIGHT_OF_MAXIMIZE: i32 = 1;

const SUBCLASS_ID: usize = 0x6c75_6b61_736e;
const HOVER_EVENT: &str = "window-maximize-hover";

/// "LukaSnapOverlay", NUL-terminated.
const CLASS: &[u16] = &[
    b'L' as u16, b'u' as u16, b'k' as u16, b'a' as u16, b'S' as u16, b'n' as u16, b'a' as u16,
    b'p' as u16, b'O' as u16, b'v' as u16, b'e' as u16, b'r' as u16, b'l' as u16, b'a' as u16,
    b'y' as u16, 0,
];

struct Overlay {
    parent: HWND,
    hwnd: HWND,
    hovering: bool,
    pressing: bool,
    emit: Box<dyn Fn(bool)>,
}

// Every window message for these windows arrives on the main thread, where install runs too.
thread_local! {
    static OVERLAY: RefCell<Option<Overlay>> = const { RefCell::new(None) };
}

/// Puts the overlay over the main window's maximise button. Call on the main thread (setup).
pub fn install<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
    let parent = window.hwnd()?.0 as HWND;
    let target = window.clone();
    let emit: Box<dyn Fn(bool)> = Box::new(move |on| {
        let _ = target.emit_to(target.label(), HOVER_EVENT, on);
    });
    unsafe {
        let instance = GetModuleHandleW(std::ptr::null());
        let class = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: 0,
            lpfnWndProc: Some(overlay_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: instance,
            hIcon: std::ptr::null_mut(),
            hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW),
            // Never paints: the page's button shows through.
            hbrBackground: GetStockObject(NULL_BRUSH) as HBRUSH,
            lpszMenuName: std::ptr::null(),
            lpszClassName: CLASS.as_ptr(),
            hIconSm: std::ptr::null_mut(),
        };
        RegisterClassExW(&class);
        let hwnd = CreateWindowExW(
            0,
            CLASS.as_ptr(),
            CLASS.as_ptr(),
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
            0,
            0,
            0,
            0,
            parent,
            std::ptr::null_mut(),
            instance,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            return Ok(());
        }
        OVERLAY.with(|o| {
            *o.borrow_mut() = Some(Overlay { parent, hwnd, hovering: false, pressing: false, emit })
        });
        SetWindowSubclass(parent, Some(parent_proc), SUBCLASS_ID, 0);
        place();
    }
    Ok(())
}

/// Moves the overlay over the maximise button, on top of the webview.
unsafe fn place() {
    let Some((parent, hwnd)) = OVERLAY.with(|o| o.borrow().as_ref().map(|o| (o.parent, o.hwnd)))
    else {
        return;
    };
    let mut rect = std::mem::zeroed();
    if GetClientRect(parent, &mut rect) == 0 {
        return;
    }
    let dpi = GetDpiForWindow(parent) as i32;
    let scale = |v: i32| (v * dpi + 48) / 96;
    let width = scale(BUTTON_WIDTH).max(1);
    let x = rect.right - width * (RIGHT_OF_MAXIMIZE + 1);
    SetWindowPos(hwnd, HWND_TOP, x, 0, width, scale(BAR_HEIGHT).max(1), SWP_NOACTIVATE | SWP_SHOWWINDOW);
}

fn set_hover(on: bool) {
    OVERLAY.with(|o| {
        if let Some(o) = o.borrow_mut().as_mut() {
            if o.hovering != on {
                o.hovering = on;
                if !on {
                    o.pressing = false;
                }
                (o.emit)(on);
            }
        }
    });
}

unsafe extern "system" fn parent_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    let result = DefSubclassProc(hwnd, msg, wparam, lparam);
    // Also on every move, show and z-order change: WebView2 makes its window as it loads, on top
    // of ours, and the window is shown only later, once the page has settled.
    if msg == WM_SIZE || msg == WM_DPICHANGED || msg == WM_WINDOWPOSCHANGED {
        place();
    }
    result
}

unsafe extern "system" fn overlay_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_NCHITTEST => return HTMAXBUTTON as LRESULT,
        WM_NCMOUSEMOVE => {
            set_hover(true);
            let mut track = TRACKMOUSEEVENT {
                cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                dwFlags: TME_LEAVE | TME_NONCLIENT,
                hwndTrack: hwnd,
                dwHoverTime: 0,
            };
            TrackMouseEvent(&mut track);
            return 0;
        }
        WM_NCMOUSELEAVE => {
            set_hover(false);
            return 0;
        }
        WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK => {
            OVERLAY.with(|o| {
                if let Some(o) = o.borrow_mut().as_mut() {
                    o.pressing = true;
                }
            });
            return 0;
        }
        WM_NCLBUTTONUP => {
            let parent = OVERLAY.with(|o| {
                o.borrow_mut().as_mut().and_then(|o| std::mem::take(&mut o.pressing).then_some(o.parent))
            });
            if let Some(parent) = parent {
                let command = if IsZoomed(parent) != 0 { SC_RESTORE } else { SC_MAXIMIZE };
                PostMessageW(parent, WM_SYSCOMMAND, command as WPARAM, 0);
            }
            return 0;
        }
        _ => {}
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}
