/** The .diagram project file: Blockly workspace JSON plus a little metadata. */
export type ProjectFile = {
  app: 'diagrammatic';
  version: 1;
  name: string;
  board: string;
  workspace: object;
};

export function serializeProject(name: string, board: string, workspace: object): string {
  const file: ProjectFile = { app: 'diagrammatic', version: 1, name, board, workspace };
  return JSON.stringify(file, null, 2);
}

export function parseProject(text: string): ProjectFile {
  const data = JSON.parse(text);
  if (data?.app !== 'diagrammatic' || typeof data.workspace !== 'object') {
    throw new Error('This file is not a Diagrammatic project.');
  }
  return {
    app: 'diagrammatic',
    version: 1,
    name: String(data.name ?? 'My project'),
    board: String(data.board ?? 'arduino:avr:uno'),
    workspace: data.workspace,
  };
}

export const fileNameFor = (name: string) =>
  `${name.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'my-project'}.diagram`;

export const nameFromPath = (path: string) =>
  path.split(/[\\/]/).pop()!.replace(/\.(diagram|json)$/i, '');
