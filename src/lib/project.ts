import { type Circuit, parseCircuit } from '@/sim/circuit';

/** How a project's program is written: with blocks, or as Arduino C++ typed by hand. */
export type Language = 'blocks' | 'cpp';

/** The .diagram project file: the program (Blockly workspace JSON, or C++ text), the virtual Arduino's circuit, and a little metadata. */
export type ProjectFile = {
  app: 'diagrammatic';
  version: 1;
  name: string;
  board: string;
  /** Left out of the file for a blocks project, as before there were C++ projects. */
  language: Language;
  /** A blocks project's blocks. Empty for a C++ project. */
  workspace: object;
  /** A C++ project's sketch. */
  code?: string;
  /** The breadboard circuit built for the virtual Arduino, if any. */
  circuit?: Circuit;
};

/** What a project's program is, in either language. */
export type Program = { language: 'blocks'; workspace: object } | { language: 'cpp'; code: string };

export function serializeProject(name: string, board: string, p: Program, circuit?: Circuit): string {
  const file: Omit<ProjectFile, 'language'> & { language?: Language } =
    p.language === 'cpp'
      ? { app: 'diagrammatic', version: 1, name, board, language: 'cpp', workspace: {}, code: p.code }
      : { app: 'diagrammatic', version: 1, name, board, workspace: p.workspace };
  if (circuit && circuit.parts.length + circuit.wires.length > 0) file.circuit = circuit;
  return JSON.stringify(file, null, 2);
}

export function parseProject(text: string): ProjectFile {
  const data = JSON.parse(text);
  const cpp = data?.language === 'cpp' && typeof data.code === 'string';
  if (data?.app !== 'diagrammatic' || (!cpp && typeof data.workspace !== 'object')) {
    throw new Error('This file is not a Diagrammatic project.');
  }
  return {
    app: 'diagrammatic',
    version: 1,
    name: String(data.name ?? 'My project'),
    board: String(data.board ?? 'arduino:avr:uno'),
    language: cpp ? 'cpp' : 'blocks',
    workspace: cpp ? {} : data.workspace,
    ...(cpp ? { code: data.code as string } : {}),
    circuit: parseCircuit(data.circuit),
  };
}

/** The program of a parsed project file. */
export const programOf = (file: ProjectFile): Program =>
  file.language === 'cpp' ? { language: 'cpp', code: file.code ?? '' } : { language: 'blocks', workspace: file.workspace };
