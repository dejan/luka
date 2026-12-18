/**
 * The desktop app's settings (src-tauri/src/settings.rs): where projects are
 * kept and whether AI agents may drive the app. The theme is the window's own
 * and lives in src/hooks.ts.
 */
export type AppSettings = {
  /** The folder projects are kept in right now. */
  projectsDir: string;
  /** The app's own projects folder: what "Use the default folder" goes back to. */
  defaultProjectsDir: string;
  /** The projects folder is one the person chose. */
  projectsDirChosen: boolean;
  /** AI agents such as Claude may drive the app over MCP. */
  mcpEnabled: boolean;
  /** The MCP server has its port. False when another program had it when the app started. */
  mcpListening: boolean;
  mcpUrl: string;
  /** The app's own program: what Claude Desktop runs with `--mcp`. */
  mcpCommand: string;
  version: string;
  /** The app looks for a newer version by itself now and then (src/lib/updates.ts). */
  autoUpdate: boolean;
  /** The project that was open last, so the next start opens it again. */
  lastProject: string | null;
};

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export const getSettings = () => invoke<AppSettings>('get_settings');
/** Keeps projects in another folder from now on; null goes back to the app's own. */
export const setProjectsDir = (path: string | null) => invoke<AppSettings>('set_projects_dir', { path });
export const setMcpEnabled = (enabled: boolean) => invoke<AppSettings>('set_mcp_enabled', { enabled });
export const setAutoUpdate = (enabled: boolean) => invoke<AppSettings>('set_auto_update', { enabled });
/** Remembers the project on screen for the next start. */
export const setLastProject = (id: string) => invoke<void>('set_last_project', { id });
export const showProjectsFolder = () => invoke<void>('show_projects_folder');

/** Asks for a folder with the computer's own dialog. Null when the person backs out. */
export async function pickFolder(startIn?: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({ directory: true, multiple: false, defaultPath: startIn, title: 'Choose a folder for your projects' });
  return typeof picked === 'string' ? picked : null;
}

/** What goes in Claude Desktop's config file to connect it. */
export function claudeDesktopConfig(command: string): string {
  return JSON.stringify({ mcpServers: { luka: { command, args: ['--mcp'] } } }, null, 2);
}

/** The command that connects Claude Code. */
export const claudeCodeCommand = (url: string) => `claude mcp add --transport http luka ${url}`;

/** One AI app and how to connect it: a command to run once, or lines for its config file. */
export type McpClient = {
  id: string;
  name: string;
  /** Where to put the text, in a sentence. */
  how: string;
  text: string;
};

/**
 * How to connect each AI app we know, given where the app listens and its own program.
 * Most talk to the address directly; Claude Desktop starts the app with `--mcp` instead.
 */
export function mcpClients(url: string, command: string): McpClient[] {
  return [
    { id: 'claude-code', name: 'Claude Code', how: 'Run this once in a terminal.', text: claudeCodeCommand(url) },
    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      how: 'In Claude, open Settings, Developer, Edit Config, add this to claude_desktop_config.json, then restart Claude.',
      text: claudeDesktopConfig(command),
    },
    {
      id: 'codex',
      name: 'Codex',
      how: 'Run this once in a terminal. The Codex app and IDE extension share the setting, in ~/.codex/config.toml.',
      text: `codex mcp add luka --url ${url}`,
    },
    {
      id: 'cursor',
      name: 'Cursor',
      how: 'Add this to ~/.cursor/mcp.json in your home folder (make the file if it is not there), then restart Cursor.',
      text: JSON.stringify({ mcpServers: { luka: { url } } }, null, 2),
    },
    {
      id: 'vscode',
      name: 'VS Code (Copilot)',
      how: 'In VS Code, run MCP: Open User Configuration from the Command Palette and add this to mcp.json.',
      text: JSON.stringify({ servers: { luka: { type: 'http', url } } }, null, 2),
    },
    { id: 'gemini', name: 'Gemini CLI', how: 'Run this once in a terminal.', text: `gemini mcp add --transport http luka ${url}` },
    {
      id: 'other',
      name: 'Another MCP app',
      how: 'Give it this address as a Streamable HTTP server. For an app that can only start programs, have it run the app with --mcp, as Claude Desktop does.',
      text: url,
    },
  ];
}
