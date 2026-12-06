/**
 * Generates Arduino sketches for every example project plus a "kitchen sink"
 * program that uses every block in the toolbox, for compile checks.
 */
import { Blockly, arduinoGenerator, examples, toolbox } from '../src/blockly';

type ToolboxItem = { type: string; inputs?: object; fields?: object };

function sketchFor(json: object) {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(json, ws);
  const code = arduinoGenerator.generateSketch(ws);
  ws.dispose();
  return code;
}

/** One program that contains every toolbox block. */
export function kitchenSink(): string {
  const ws = new Blockly.Workspace();
  ws.getVariableMap().createVariable('count', '', 'v1');
  const setup = ws.newBlock('arduino_setup');
  const loop = ws.newBlock('arduino_loop');
  let tail: Blockly.Connection = loop.getInput('DO')!.connection!;
  const add = (b: Blockly.Block) => {
    tail.connect(b.previousConnection!);
    tail = b.nextConnection!;
  };

  const repeat = ws.newBlock('controls_repeat_ext');
  for (const category of toolbox.contents as { contents?: ToolboxItem[] }[]) {
    for (const item of category.contents ?? []) {
      if (item.type.startsWith('arduino_')) continue;
      const block = Blockly.serialization.blocks.append(
        { type: item.type, inputs: item.inputs, fields: item.fields } as Blockly.serialization.blocks.State,
        ws,
      );
      if (block.getField('VAR')) block.setFieldValue('v1', 'VAR');
      if (block.type === 'controls_flow_statements') {
        // break/continue only make sense inside a loop.
        repeat.getInput('DO')!.connection!.connect(block.previousConnection!);
      } else if (block.previousConnection) {
        add(block);
      } else if (block.outputConnection!.getCheck()?.includes('Boolean')) {
        const ifBlock = ws.newBlock('controls_if');
        ifBlock.getInput('IF0')!.connection!.connect(block.outputConnection!);
        add(ifBlock);
      } else {
        const print = ws.newBlock('serial_print');
        print.getInput('TEXT')!.connection!.connect(block.outputConnection!);
        add(print);
      }
    }
  }
  add(repeat);
  const set = ws.newBlock('variables_set');
  set.setFieldValue('v1', 'VAR');
  setup.getInput('DO')!.connection!.connect(set.previousConnection!);
  const code = arduinoGenerator.generateSketch(ws);
  ws.dispose();
  return code;
}

export async function sketchesForVerification(): Promise<Record<string, string>> {
  const out: Record<string, string> = { kitchen_sink: kitchenSink() };
  for (const ex of examples) out[ex.id.replace(/-/g, '_')] = sketchFor(ex.workspace);
  return out;
}
