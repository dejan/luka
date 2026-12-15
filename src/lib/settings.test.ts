import { expect, test } from 'bun:test';
import { claudeCodeCommand, claudeDesktopConfig, mcpClients } from './settings';

test('the Claude Desktop config runs the app itself with --mcp', () => {
  const config = JSON.parse(claudeDesktopConfig('C:\\Users\\kid\\AppData\\Local\\Luka\\Luka.exe'));
  expect(config).toEqual({
    mcpServers: { luka: { command: 'C:\\Users\\kid\\AppData\\Local\\Luka\\Luka.exe', args: ['--mcp'] } },
  });
});

test('the Claude Code command points at the address the app listens on', () => {
  expect(claudeCodeCommand('http://127.0.0.1:7457/mcp')).toBe('claude mcp add --transport http luka http://127.0.0.1:7457/mcp');
});

test('every other AI app is pointed at the same address', () => {
  const url = 'http://127.0.0.1:7457/mcp';
  const clients = Object.fromEntries(mcpClients(url, '/Applications/Luka.app/Contents/MacOS/Luka').map((c) => [c.id, c.text]));
  expect(clients.codex).toBe(`codex mcp add luka --url ${url}`);
  expect(clients.gemini).toBe(`gemini mcp add --transport http luka ${url}`);
  expect(JSON.parse(clients.cursor)).toEqual({ mcpServers: { luka: { url } } });
  expect(JSON.parse(clients.vscode)).toEqual({ servers: { luka: { type: 'http', url } } });
  expect(clients.other).toBe(url);
});
