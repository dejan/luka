import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as En from 'blockly/msg/en';
import { registerBlocks } from './blocks';
import { blockHelp, showBlockHelp } from './help';
import { arduinoGenerator } from './generator';
import { setUpVariables } from './variables';

Blockly.setLocale(En as unknown as Record<string, string>);
registerBlocks();
setUpVariables();
// Right-click menu items we don't want: Blockly's "Help" opens a web page our
// blocks don't have (ours, below, opens a popup), and "Inline / External Inputs"
// only rearranges a block's slots.
for (const id of ['blockHelp', 'blockInline']) {
  if (Blockly.ContextMenuRegistry.registry.getItem(id)) Blockly.ContextMenuRegistry.registry.unregister(id);
}
// "Help" at the bottom of a block's menu: what the block does and how to use it.
if (!Blockly.ContextMenuRegistry.registry.getItem('blockHelpPopup')) {
  Blockly.ContextMenuRegistry.registry.register({
    id: 'blockHelpPopup',
    scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
    weight: 7,
    displayText: 'Help',
    preconditionFn: (scope) => (scope.block && blockHelp(scope.block.type) ? 'enabled' : 'hidden'),
    callback: (scope) => scope.block && showBlockHelp({ type: scope.block.type, colour: scope.block.getColour() }),
  });
}

export { Blockly, arduinoGenerator };
export { toolbox } from './toolbox';
export { blockHelp, onBlockHelp, type BlockHelp, type HelpRequest } from './help';
export { examples, firstProject, defaultWorkspace, emptyWorkspace, type Example } from './examples';
export { lightTheme, darkTheme } from './theme';
