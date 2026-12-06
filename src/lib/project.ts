import { type Circuit, parseCircuit } from '@/sim/circuit';

/** The .diagram project file: Blockly workspace JSON, the simulator circuit and a little metadata. */
export type ProjectFile = {
  app: 'diagrammatic';
  version: 1;
  name: string;
  board: string;
  workspace: object;
  /** The circuit built in the Simulator, if any. */
  circuit?: Circuit;
};

export function serializeProject(name: string, board: string, workspace: object, circuit?: Circuit): string {
  const file: ProjectFile = { app: 'diagrammatic', version: 1, name, board, workspace, circuit };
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
    circuit: parseCircuit(data.circuit),
  };
}

export const fileNameFor = (name: string) =>
  `${name.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'my-project'}.diagram`;

export const nameFromPath = (path: string) =>
  path.split(/[\\/]/).pop()!.replace(/\.(diagram|json)$/i, '');
