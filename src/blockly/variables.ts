import * as Blockly from 'blockly/core';

const NEW_VARIABLE_ID = 'NEW_VARIABLE_ID';
const RENAME_VARIABLE_ID = 'RENAME_VARIABLE_ID';

/** The name a variable gets before anyone names it: "count", then "count2", "count3"… */
export const DEFAULT_VARIABLE_NAME = 'count';

function freeName(workspace: Blockly.Workspace, base = DEFAULT_VARIABLE_NAME) {
  const taken = (n: string) => Blockly.Variables.nameUsedWithAnyType(n, workspace);
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base}${i}`)) return `${base}${i}`;
}

/**
 * Variables are made and named on the block itself, with no dialog.
 *
 * "New variable…" in the name dropdown (on "set", "change" and the variable block)
 * makes a variable straight away, called "count" (or "count2"…), puts it on the
 * block and opens a text box over the name so it can be typed. Enter or clicking
 * away keeps it; Escape keeps the made-up name. "Rename" opens the same box.
 */
export function setUpVariables() {
  // Blockly's default is "item"; "change" reads its own copy of it.
  Blockly.Msg.VARIABLES_DEFAULT_NAME = DEFAULT_VARIABLE_NAME;
  Blockly.Msg.MATH_CHANGE_TITLE_ITEM = DEFAULT_VARIABLE_NAME;

  const FieldVariable = Blockly.FieldVariable;
  const dropdownCreate = FieldVariable.dropdownCreate;
  FieldVariable.dropdownCreate = function (this: Blockly.FieldVariable) {
    const options = dropdownCreate.call(this);
    const at = options.findIndex((o) => Array.isArray(o) && o[1] === RENAME_VARIABLE_ID);
    options.splice(at < 0 ? options.length : at, 0, ['New variable…', NEW_VARIABLE_ID]);
    // "Rename the 'count' variable" → "Rename…": the name is right there on the block.
    if (at >= 0) options[at + 1] = ['Rename…', RENAME_VARIABLE_ID];
    return options;
  };

  const proto = FieldVariable.prototype as unknown as {
    onItemSelected_(menu: Blockly.Menu, item: Blockly.MenuItem): void;
  };
  const onItemSelected = proto.onItemSelected_;
  proto.onItemSelected_ = function (this: Blockly.FieldVariable, menu, item) {
    const id = item.getValue();
    const block = this.getSourceBlock();
    if ((id !== NEW_VARIABLE_ID && id !== RENAME_VARIABLE_ID) || !block || block.isDeadOrDying())
      return onItemSelected.call(this, menu, item);
    const workspace = block.workspace;
    if (id === NEW_VARIABLE_ID) {
      Blockly.Events.setGroup(true);
      const variable = workspace.getVariableMap().createVariable(freeName(workspace), '');
      this.setValue(variable.getId());
      Blockly.Events.setGroup(false);
    }
    // Wait for the dropdown to close and the block to redraw with the new name.
    setTimeout(() => editName(this), 0);
  };
}

/** A text box over a variable field's name. Typing renames the variable everywhere it is used. */
function editName(field: Blockly.FieldVariable) {
  const block = field.getSourceBlock();
  const variable = field.getVariable();
  const anchor = field.getSvgRoot();
  if (!block || block.isDeadOrDying() || !variable || !anchor) return;
  const workspace = block.workspace as Blockly.WorkspaceSvg;
  const map = workspace.getVariableMap();
  const original = variable.getName();

  const box = anchor.getBoundingClientRect();
  const input = document.createElement('input');
  input.className = 'variableNameEditor';
  input.value = original;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Variable name');
  const fontSize = Math.max(11, Math.round(box.height * 0.5));
  Object.assign(input.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    height: `${box.height}px`,
    minWidth: `${Math.max(box.width, 60)}px`,
    fontSize: `${fontSize}px`,
  });
  const fit = () => (input.style.width = `${Math.max(box.width, (input.value.length + 2) * fontSize * 0.62)}px`);
  fit();
  document.body.appendChild(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (keep: boolean) => {
    if (done) return;
    done = true;
    workspace.removeChangeListener(onWorkspace);
    input.remove();
    const name = input.value.trim();
    if (keep && name && name !== original && !block.isDeadOrDying()) map.renameVariable(variable, name);
  };
  const clash = () => {
    const name = input.value.trim();
    const other = name && Blockly.Variables.nameUsedWithAnyType(name, workspace);
    return !name || (other && other !== variable) ? true : false;
  };
  // Scrolling or zooming moves the block out from under the box: keep what's typed.
  const onWorkspace = (e: Blockly.Events.Abstract) => {
    if (e.type === Blockly.Events.VIEWPORT_CHANGE) finish(!clash());
  };
  workspace.addChangeListener(onWorkspace);

  input.addEventListener('input', () => {
    fit();
    input.classList.toggle('variableNameTaken', clash());
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Blockly's shortcuts (Delete, Backspace) stay off while typing
    if (e.key === 'Enter' && !clash()) finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(!clash()));
}
