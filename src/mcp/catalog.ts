/**
 * Describes every block in the sidebar for an AI agent: what it says, its
 * shape, its fields and inputs, and a ready-to-use JSON example. Built by
 * making each block off-screen, so it always matches what the app really has.
 */
import { Blockly, blockHelp, toolbox, type BlockHelp } from '@/blockly';

type ToolboxItem = { kind: string; type?: string; inputs?: object; fields?: object; extraState?: object };
type Category = { kind: string; name: string; contents?: ToolboxItem[]; custom?: string };

export type BlockInfo = {
  type: string;
  category: string;
  /** What the block says, with its default field values. */
  text: string;
  tooltip?: string;
  /** What the block is for and how to use it: the same text as its Help popup. */
  help?: BlockHelp;
  /** statement: stacks with others; value: plugs into an input; hat: a top-level program block. */
  shape: 'hat' | 'statement' | 'value';
  /** For value blocks: what they give (Number, Boolean, String), if the block says. */
  output?: string[] | null;
  fields: Record<string, { kind: string; options?: [string, string][]; default?: unknown }>;
  inputs: Record<string, { kind: 'value' | 'statement'; check?: string[] | null }>;
  /** Blockly JSON for this block as it appears in the sidebar. */
  example: object;
};

let cache: BlockInfo[] | null = null;

const VARIABLE_BLOCKS: Category = {
  kind: 'category',
  name: 'Variables',
  contents: [
    { kind: 'block', type: 'variables_set', fields: { VAR: { name: 'count' } }, inputs: { VALUE: { shadow: { type: 'math_number', fields: { NUM: 0 } } } } },
    { kind: 'block', type: 'variables_get', fields: { VAR: { name: 'count' } } },
    { kind: 'block', type: 'math_change', fields: { VAR: { name: 'count' } }, inputs: { DELTA: { shadow: { type: 'math_number', fields: { NUM: 1 } } } } },
  ],
};

export function blockCatalog(): BlockInfo[] {
  if (cache) return cache;
  const categories = (toolbox.contents as Category[])
    .filter((c) => c.kind === 'category')
    .map((c) => (c.custom === 'VARIABLE' ? VARIABLE_BLOCKS : c));
  const scratch = new Blockly.Workspace();
  const seen = new Set<string>();
  const out: BlockInfo[] = [];
  try {
    for (const category of categories) {
      for (const item of category.contents ?? []) {
        if (item.kind !== 'block' || !item.type || seen.has(item.type)) continue;
        seen.add(item.type);
        const { kind: _kind, ...example } = item;
        let block: Blockly.Block;
        try {
          block = Blockly.serialization.blocks.append(example as Blockly.serialization.blocks.State, scratch);
        } catch {
          continue;
        }
        const fields: BlockInfo['fields'] = {};
        const inputs: BlockInfo['inputs'] = {};
        for (const input of block.inputList) {
          for (const field of input.fieldRow) {
            if (!field.name) continue;
            if (field instanceof Blockly.FieldDropdown) {
              // Picture options (the LED stick's color swatches) are named by their alt text.
              const options = field
                .getOptions(false)
                .map((o) => [typeof o[0] === 'object' && o[0] && 'alt' in o[0] ? o[0].alt : o[0], o[1]])
                .filter((o): o is [string, string] => typeof o[0] === 'string' && typeof o[1] === 'string');
              fields[field.name] = { kind: 'dropdown', options, default: field.getValue() };
            } else if (field instanceof Blockly.FieldVariable) {
              fields[field.name] = { kind: 'variable' };
            } else if (field instanceof Blockly.FieldNumber) {
              fields[field.name] = { kind: 'number', default: field.getValue() };
            } else if (field instanceof Blockly.FieldCheckbox) {
              fields[field.name] = { kind: 'checkbox', default: field.getValue() };
            } else {
              fields[field.name] = { kind: 'text', default: field.getValue() };
            }
          }
          if (!input.name || !input.connection) continue;
          const statement = input.connection.type === Blockly.ConnectionType.NEXT_STATEMENT;
          inputs[input.name] = { kind: statement ? 'statement' : 'value', check: input.connection.getCheck() };
        }
        const tooltip = block.getTooltip();
        out.push({
          type: item.type,
          category: category.name,
          text: block.toString().replace(/\s+/g, ' ').trim(),
          ...(typeof tooltip === 'string' && tooltip ? { tooltip } : {}),
          ...(blockHelp(block.type) ? { help: blockHelp(block.type) } : {}),
          shape: block.outputConnection ? 'value' : block.previousConnection ? 'statement' : 'hat',
          ...(block.outputConnection ? { output: block.outputConnection.getCheck() } : {}),
          fields,
          inputs,
          example,
        });
      }
    }
  } finally {
    scratch.dispose();
  }
  cache = out;
  return out;
}

/** How to write a program as Blockly JSON, for the list_blocks tool. */
export const BLOCK_FORMAT_NOTES = `Programs are Blockly JSON ("workspace" for set_blocks):
{"blocks": {"languageVersion": 0, "blocks": [ <top-level blocks> ]}}
- A program has one "arduino_setup" (runs once) and one "arduino_loop" (runs forever). Blocks outside them are ignored.
- A block: {"type": "...", "fields": {...}, "inputs": {...}, "next": {"block": {...}}}.
- Statement inputs (like DO) hold the first block of a stack: "inputs": {"DO": {"block": {...}}}; chain the rest with "next".
- Value inputs take a block, usually a shadow for plain numbers or text:
  "inputs": {"AMOUNT": {"shadow": {"type": "math_number", "fields": {"NUM": 1}}}}.
- Dropdown fields take the option's value (the second item of each option pair), e.g. "PIN": "13", "STATE": "HIGH".
- Variables: "fields": {"VAR": {"name": "count"}}. The variable is made if it doesn't exist.
- "controls_if" with else / else if: add "extraState": {"hasElse": true, "elseIfCount": 1} and inputs IF0, DO0, IF1, DO1, ELSE.
- "tone_melody" plays a whole tune from its NOTES text field, e.g. "E E E2 E E E2 E G C D E4". Each note is a letter
  C D E F G A B (R is a rest), then, optional and in this order: # or b (sharp, flat), + or - (an octave up or down,
  repeatable: C++ is two up), and its length in beats (1 if left out): 2, 0.5, /2, 3/2. Plain letters are C4 to B4.
  A number is always the length, never the octave: "C5" is a C for five beats; the C an octave up is "C+".
  Notes are set apart by spaces, commas or |. TEMPO is in beats a minute. "tone_melody_each" is the same block with
  a DO slot that runs as each note starts (rests don't count); inside it "melody_note" gives the note's NUMBER
  (1 for the first) or PITCH in Hz. The program waits until the tune is over.
- Top-level blocks without "x"/"y" are laid out for you.`;
