import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as En from 'blockly/msg/en';
import { registerBlocks } from './blocks';
import { arduinoGenerator } from './generator';
import { addNewVariableOption } from './variables';

Blockly.setLocale(En as unknown as Record<string, string>);
registerBlocks();
addNewVariableOption();
// Right-click menu items we don't want: "Help" opens a help page our blocks don't
// have, and "Inline / External Inputs" only rearranges a block's slots.
for (const id of ['blockHelp', 'blockInline']) {
  if (Blockly.ContextMenuRegistry.registry.getItem(id)) Blockly.ContextMenuRegistry.registry.unregister(id);
}

export { Blockly, arduinoGenerator };
export { toolbox } from './toolbox';
export { examples, defaultWorkspace, emptyWorkspace } from './examples';
export { lightTheme, darkTheme } from './theme';
