// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `luka --mcp`: an MCP stdio server for agents like Claude Desktop.
    if std::env::args().any(|a| a == "--mcp") {
        return luka_lib::mcp::run_stdio_bridge();
    }
    luka_lib::run()
}
