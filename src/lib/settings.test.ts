import { expect, test } from 'bun:test';
import { claudeCodeCommand, claudeDesktopConfig } from './settings';

test('the Claude Desktop config runs the app itself with --mcp', () => {
  const config = JSON.parse(claudeDesktopConfig('C:\\Users\\kid\\AppData\\Local\\Diagrammatic\\diagrammatic.exe'));
  expect(config).toEqual({
    mcpServers: { diagrammatic: { command: 'C:\\Users\\kid\\AppData\\Local\\Diagrammatic\\diagrammatic.exe', args: ['--mcp'] } },
  });
});

test('the Claude Code command points at the address the app listens on', () => {
  expect(claudeCodeCommand('http://127.0.0.1:7457/mcp')).toBe('claude mcp add --transport http diagrammatic http://127.0.0.1:7457/mcp');
});
