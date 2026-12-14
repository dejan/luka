import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as En from 'blockly/msg/en';
import { registerBlocks } from './blocks';
import { arduinoGenerator } from './generator';
import { addNewVariableOption } from './variables';

Blockly.setLocale(En as unknown as Record<string, string>);
registerBlocks();
addNewVariableOption();

export { Blockly, arduinoGenerator };
export { toolbox } from './toolbox';
export { examples, defaultWorkspace, emptyWorkspace } from './examples';
export { lightTheme, darkTheme } from './theme';
