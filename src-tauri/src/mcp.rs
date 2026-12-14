//! An MCP server inside the app, so an AI agent such as Claude can drive it:
//! read and change the blocks, pick a board, upload, talk over serial and
//! work the virtual Arduino.
//!
//! It speaks MCP's Streamable HTTP transport on `http://127.0.0.1:7457/mcp`
//! (another port with `LUKA_MCP_PORT`), answering every request with
//! plain JSON. The tools themselves live in the web view (src/mcp/tools.ts):
//! this side answers `initialize` and `ping`, and hands `tools/list` and
//! `tools/call` to the web view as an `mcp-request` event, then waits for its
//! `mcp_respond` reply.
//!
//! The Settings page has a switch for all of this. While it is off the server
//! still answers, with an error that says so, so that an agent can pass the
//! reason on (and the stdio bridge below doesn't open a second copy of the app).
//!
//! Clients that only start stdio servers (Claude Desktop) run the app's own
//! binary with `--mcp`: see [`run_stdio_bridge`].

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const DEFAULT_PORT: u16 = 7457;
const PROTOCOL_VERSION: &str = "2025-06-18";
/// Uploading to a real board can take a while; nothing else comes close.
const CALL_TIMEOUT: Duration = Duration::from_secs(180);

const INSTRUCTIONS: &str = "Luka is a block-based Arduino editor for kids. \
The program is made of Blockly blocks; the Arduino C++ is generated from them. \
Typical flow: get_project to see what is there, list_blocks to learn the block types, \
set_blocks to write a program, then upload. Pick the virtual Arduino (select_device) to \
run it in the simulator without hardware: build the breadboard circuit with wire_for_me or \
set_circuit, then use get_board_state, press_button, set_sensor, press_remote and \
read_serial to watch and test it. Changes show up live in the app the person is looking at, \
so keep programs simple and kid-friendly.";

/// What an agent is told while the switch in Settings is off.
const TURNED_OFF: &str = "Luka is not taking requests from AI agents: \
\"Let AI agents control Luka\" is turned off in the app's Settings.";

pub fn port() -> u16 {
    // DIAGRAMMATIC_MCP_PORT is the app's old name for the same setting.
    std::env::var("LUKA_MCP_PORT")
        .or_else(|_| std::env::var("DIAGRAMMATIC_MCP_PORT"))
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(DEFAULT_PORT)
}

#[derive(Default)]
pub struct McpState {
    pending: Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>,
    next_id: AtomicU64,
    /// The web view has its tool handler listening.
    ready: AtomicBool,
    /// Agents may drive the app: the switch in Settings. Off until the settings are read.
    pub enabled: AtomicBool,
    /// The server has its port. False when another program had it at the start.
    pub listening: AtomicBool,
}

/// The web view says its tool handler is listening.
#[tauri::command]
pub fn mcp_ready(state: tauri::State<'_, Arc<McpState>>) {
    state.ready.store(true, Ordering::SeqCst);
}

/// The web view's answer to an `mcp-request`.
#[tauri::command]
pub fn mcp_respond(state: tauri::State<'_, Arc<McpState>>, id: u64, result: Option<Value>, error: Option<String>) {
    if let Some(tx) = state.pending.lock().unwrap().remove(&id) {
        let _ = tx.send(match error {
            Some(e) => Err(e),
            None => Ok(result.unwrap_or(Value::Null)),
        });
    }
}

/// Starts the HTTP server on its own thread. If the port is taken (another
/// copy of the app is open), the server is left off and the app works as usual.
pub fn start(app: AppHandle, state: Arc<McpState>) {
    let addr = format!("127.0.0.1:{}", port());
    let server = match tiny_http::Server::http(&addr) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("MCP server not started on {addr}: {e}");
            return;
        }
    };
    state.listening.store(true, Ordering::SeqCst);
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let app = app.clone();
            let state = state.clone();
            // A tool call can wait on an upload; don't hold up the others.
            std::thread::spawn(move || handle_http(request, &app, &state));
        }
    });
}

fn header<'a>(request: &'a tiny_http::Request, name: &str) -> Option<&'a str> {
    request
        .headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str())
}

/// Only pages on this computer may call in: stops a web site from using the
/// browser to reach the server (DNS rebinding).
fn local_origin(origin: &str) -> bool {
    let rest = origin.split_once("://").map(|(_, r)| r).unwrap_or(origin);
    let host = rest.split('/').next().unwrap_or("");
    let host = if host.starts_with('[') {
        host.split(']').next().map(|h| format!("{h}]")).unwrap_or_default()
    } else {
        host.split(':').next().unwrap_or("").to_string()
    };
    matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]" | "tauri.localhost")
}

fn handle_http(mut request: tiny_http::Request, app: &AppHandle, state: &McpState) {
    let json_header = tiny_http::Header::from_bytes("Content-Type", "application/json").unwrap();
    let reply = |request: tiny_http::Request, code: u16, body: String| {
        let mut response = tiny_http::Response::from_string(body).with_status_code(code);
        if code == 200 {
            response = response.with_header(json_header.clone());
        }
        let _ = request.respond(response);
    };

    if let Some(origin) = header(&request, "Origin") {
        if !local_origin(origin) {
            return reply(request, 403, "Forbidden origin".into());
        }
    }
    let path = request.url().split('?').next().unwrap_or("").to_string();
    if path != "/mcp" && path != "/" {
        return reply(request, 404, "Not found. The MCP endpoint is /mcp".into());
    }
    match request.method() {
        tiny_http::Method::Post => {}
        // No server-to-client stream: every answer comes back on its POST.
        tiny_http::Method::Get | tiny_http::Method::Delete => return reply(request, 405, String::new()),
        _ => return reply(request, 405, String::new()),
    }

    let mut body = String::new();
    if request.as_reader().read_to_string(&mut body).is_err() {
        return reply(request, 400, "Could not read the request".into());
    }
    match serde_json::from_str::<Value>(&body) {
        Err(e) => reply(request, 400, rpc_error(Value::Null, -32700, &format!("Parse error: {e}")).to_string()),
        Ok(message) => match handle_message(message, app, state) {
            Some(answer) => reply(request, 200, answer.to_string()),
            None => reply(request, 202, String::new()),
        },
    }
}

/// Answers one JSON-RPC message, or a batch. None for notifications.
pub fn handle_message(message: Value, app: &AppHandle, state: &McpState) -> Option<Value> {
    if let Value::Array(items) = message {
        let answers: Vec<Value> = items.into_iter().filter_map(|m| handle_message(m, app, state)).collect();
        return if answers.is_empty() { None } else { Some(Value::Array(answers)) };
    }
    let id = message.get("id").cloned();
    let method = message.get("method").and_then(Value::as_str).unwrap_or("").to_string();
    let params = message.get("params").cloned().unwrap_or(json!({}));
    let Some(id) = id else {
        return None; // a notification, such as notifications/initialized
    };
    if method.is_empty() {
        return None; // a response to something we never send
    }
    if !state.enabled.load(Ordering::SeqCst) {
        return Some(rpc_error(id, -32000, TURNED_OFF));
    }
    Some(match method.as_str() {
        "initialize" => {
            let version = params
                .get("protocolVersion")
                .and_then(Value::as_str)
                .unwrap_or(PROTOCOL_VERSION)
                .to_string();
            rpc_result(
                id,
                json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": { "name": "luka", "title": "Luka", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": INSTRUCTIONS,
                }),
            )
        }
        "ping" => rpc_result(id, json!({})),
        "tools/list" | "tools/call" => match ask_webview(app, state, &method, params) {
            Ok(result) => rpc_result(id, result),
            Err(e) => {
                if method == "tools/call" {
                    // Tool failures go back as results, so the agent can read them and try again.
                    rpc_result(id, json!({ "content": [{ "type": "text", "text": e }], "isError": true }))
                } else {
                    rpc_error(id, -32603, &e)
                }
            }
        },
        "resources/list" => rpc_result(id, json!({ "resources": [] })),
        "prompts/list" => rpc_result(id, json!({ "prompts": [] })),
        _ => rpc_error(id, -32601, &format!("Method not found: {method}")),
    })
}

fn ask_webview(app: &AppHandle, state: &McpState, method: &str, params: Value) -> Result<Value, String> {
    if !state.ready.load(Ordering::SeqCst) {
        return Err("Luka is still starting. Try again in a moment.".into());
    }
    let id = state.next_id.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = mpsc::channel();
    state.pending.lock().unwrap().insert(id, tx);
    if let Err(e) = app.emit("mcp-request", json!({ "id": id, "method": method, "params": params })) {
        state.pending.lock().unwrap().remove(&id);
        return Err(format!("Could not reach the app window: {e}"));
    }
    let answer = rx.recv_timeout(CALL_TIMEOUT);
    state.pending.lock().unwrap().remove(&id);
    answer.unwrap_or_else(|_| Err("The app did not answer in time.".into()))
}

fn rpc_result(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

// ── stdio bridge ──────────────────────────────────────────────────────

/// `luka --mcp`: an MCP stdio server that passes each message on to
/// the running app's HTTP server, opening the app first if it isn't running.
/// This is what goes in Claude Desktop's config.
pub fn run_stdio_bridge() {
    let port = port();
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    let mut launched = false;
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let message: Value = match serde_json::from_str(&line) {
            Ok(m) => m,
            Err(e) => {
                write_line(&mut stdout, &rpc_error(Value::Null, -32700, &format!("Parse error: {e}")));
                continue;
            }
        };
        let id = message.get("id").cloned();
        let mut answer = post(port, &line);
        if answer.is_err() && !launched {
            launched = true;
            launch_app();
            for _ in 0..60 {
                std::thread::sleep(Duration::from_millis(500));
                answer = post(port, &line);
                if answer.is_ok() {
                    break;
                }
            }
        }
        match answer {
            Ok(Some(body)) => write_line(&mut stdout, &body),
            Ok(None) => {}
            Err(e) => {
                if let Some(id) = id {
                    write_line(
                        &mut stdout,
                        &rpc_error(id, -32000, &format!("Could not reach the Luka app on port {port}. Is it open? ({e})")),
                    );
                }
            }
        }
    }
}

fn write_line(out: &mut std::io::Stdout, value: &Value) {
    let _ = writeln!(out, "{value}");
    let _ = out.flush();
}

/// The path that starts this program. An AppImage runs from a folder it mounts
/// anew on each start, so its own file is the one to name and launch.
pub fn program_path() -> Option<std::path::PathBuf> {
    std::env::var_os("APPIMAGE")
        .filter(|p| !p.is_empty())
        .map(Into::into)
        .or_else(|| std::env::current_exe().ok())
}

/// Opens the app itself: this same program, without `--mcp`.
fn launch_app() {
    if let Some(exe) = program_path() {
        let _ = std::process::Command::new(exe)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
    }
}

/// POSTs one message to the app. Ok(None) when the app accepted a notification.
fn post(port: u16, body: &str) -> Result<Option<Value>, String> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).map_err(|e| e.to_string())?;
    stream.set_read_timeout(Some(CALL_TIMEOUT + Duration::from_secs(10))).ok();
    let request = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(request.as_bytes()).map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&raw);
    let (head, rest) = text.split_once("\r\n\r\n").ok_or("Bad answer from the app")?;
    let status: u16 = head.split_whitespace().nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    let chunked = head.lines().any(|l| {
        let l = l.to_ascii_lowercase();
        l.starts_with("transfer-encoding:") && l.contains("chunked")
    });
    let body = if chunked { dechunk(rest) } else { rest.to_string() };
    match status {
        202 => Ok(None),
        200 => serde_json::from_str(&body).map(Some).map_err(|e| e.to_string()),
        _ => Err(format!("HTTP {status}: {}", body.trim())),
    }
}

fn dechunk(mut rest: &str) -> String {
    let mut out = String::new();
    while let Some((size, after)) = rest.split_once("\r\n") {
        let Ok(n) = usize::from_str_radix(size.trim(), 16) else { break };
        if n == 0 || after.len() < n {
            break;
        }
        out.push_str(&after[..n]);
        rest = after[n..].trim_start_matches("\r\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origins() {
        assert!(local_origin("http://localhost:1420"));
        assert!(local_origin("http://127.0.0.1"));
        assert!(local_origin("tauri://localhost"));
        assert!(local_origin("http://[::1]:7457"));
        assert!(!local_origin("http://evil.example"));
        assert!(!local_origin("http://localhost.evil.example"));
    }

    #[test]
    fn chunks() {
        assert_eq!(dechunk("5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"), "hello world");
    }
}
