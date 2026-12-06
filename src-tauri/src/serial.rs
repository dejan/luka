//! Serial monitor: reads text the Arduino sends and forwards it to the window.

use std::io::{ErrorKind, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

struct Connection {
    port_name: String,
    writer: Box<dyn serialport::SerialPort>,
    stop: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct SerialState(Mutex<Option<Connection>>);

impl SerialState {
    fn close(&self) {
        if let Some(conn) = self.0.lock().unwrap().take() {
            conn.stop.store(true, Ordering::SeqCst);
        }
    }

    /// Closes the monitor if it is using `port`.
    pub fn close_if(&self, port: &str) {
        let using = matches!(&*self.0.lock().unwrap(), Some(c) if c.port_name == port);
        if using {
            self.close();
            // Let the reader thread let go of the port before arduino-cli opens it.
            std::thread::sleep(Duration::from_millis(250));
        }
    }
}

#[tauri::command]
pub fn serial_open(
    app: AppHandle,
    state: State<'_, SerialState>,
    port: String,
    baud: u32,
    binary: Option<bool>,
) -> Result<(), String> {
    let binary = binary.unwrap_or(false);
    state.close();
    let writer = serialport::new(&port, baud)
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| format!("Could not open {port}: {e}"))?;
    let mut reader = writer.try_clone().map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));

    let thread_stop = stop.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; 1024];
        while !thread_stop.load(Ordering::SeqCst) {
            match reader.read(&mut buf) {
                Ok(0) => {}
                Ok(n) if binary => {
                    // Live mode speaks Firmata, a binary protocol.
                    let _ = app.emit("serial-bytes", buf[..n].to_vec());
                }
                Ok(n) => {
                    let _ = app.emit("serial-data", String::from_utf8_lossy(&buf[..n]).to_string());
                }
                Err(e) if e.kind() == ErrorKind::TimedOut || e.kind() == ErrorKind::Interrupted => {}
                Err(e) => {
                    if !thread_stop.load(Ordering::SeqCst) {
                        let _ = app.emit("serial-closed", format!("The connection was lost: {e}"));
                    }
                    break;
                }
            }
        }
    });

    *state.0.lock().unwrap() = Some(Connection { port_name: port, writer, stop });
    Ok(())
}

#[tauri::command]
pub fn serial_close(state: State<'_, SerialState>) {
    state.close();
}

#[tauri::command]
pub fn serial_write(state: State<'_, SerialState>, data: String) -> Result<(), String> {
    match &mut *state.0.lock().unwrap() {
        Some(conn) => conn
            .writer
            .write_all(data.as_bytes())
            .map_err(|e| e.to_string()),
        None => Err("The Serial Monitor is not connected.".into()),
    }
}

#[tauri::command]
pub fn serial_write_bytes(state: State<'_, SerialState>, data: Vec<u8>) -> Result<(), String> {
    match &mut *state.0.lock().unwrap() {
        Some(conn) => conn.writer.write_all(&data).map_err(|e| e.to_string()),
        None => Err("The board is not connected.".into()),
    }
}
