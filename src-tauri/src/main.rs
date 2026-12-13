// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `diagrammatic --mcp`: an MCP stdio server for agents like Claude Desktop.
    if std::env::args().any(|a| a == "--mcp") {
        return diagrammatic_lib::mcp::run_stdio_bridge();
    }
    diagrammatic_lib::run()
}
