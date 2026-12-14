import * as Blockly from 'blockly/core';

const NEW_VARIABLE_ID = 'NEW_VARIABLE_ID';

/**
 * Adds "New variable…" to the name dropdown on the variable blocks ("set", "change"
 * and the variable itself), above "Rename" and "Delete". It is the one way to make a
 * variable: the sidebar has no separate button for it. The name is asked for with
 * Blockly.dialog.prompt, which the app shows as its own dialog (see AskDialog).
 */
export function addNewVariableOption() {
  const FieldVariable = Blockly.FieldVariable;
  const dropdownCreate = FieldVariable.dropdownCreate;
  FieldVariable.dropdownCreate = function (this: Blockly.FieldVariable) {
    const options = dropdownCreate.call(this);
    const at = options.findIndex((o) => Array.isArray(o) && o[1] === 'RENAME_VARIABLE_ID');
    options.splice(at < 0 ? options.length : at, 0, ['New variable…', NEW_VARIABLE_ID]);
    return options;
  };

  const proto = FieldVariable.prototype as unknown as {
    onItemSelected_(menu: Blockly.Menu, item: Blockly.MenuItem): void;
  };
  const onItemSelected = proto.onItemSelected_;
  proto.onItemSelected_ = function (this: Blockly.FieldVariable, menu, item) {
    const block = this.getSourceBlock();
    if (item.getValue() !== NEW_VARIABLE_ID || !block || block.isDeadOrDying()) return onItemSelected.call(this, menu, item);
    const workspace = block.workspace as Blockly.WorkspaceSvg;
    Blockly.Variables.createVariableButtonHandler(workspace, (name) => {
      const variable = name && workspace.getVariableMap().getVariable(name, '');
      if (variable && !block.isDeadOrDying()) this.setValue(variable.getId());
    });
  };
}
