// Compile a saved project (Blockly JSON; a Tiles project is saved as Blockly JSON too) without
// an editor on the screen: for "My remote" buttons that run a program.
import { Blockly, compile, setBlockPorts, applyBlocklyLocale } from './blocks.js';
import { compilePython } from './python.js';
import { locale } from '@/i18n/index.js';

let headless = null;

/**
 * Same output as the editor: { code, python } (python only when `pythonOptions` is given,
 * for models that run programs on the hub). Throws if the project can't be loaded.
 */
export async function compileProject(json, { brick, pythonOptions = null } = {}) {
  // block texts are needed to create blocks; the Programs tab may not have been opened yet
  // (if it was, its messages stay: they may be the emoji ones)
  if (!Blockly.Msg.NXT_START) await applyBlocklyLocale(locale());
  if (brick) setBlockPorts(brick);
  headless ??= new Blockly.Workspace();
  headless.clear();
  Blockly.serialization.workspaces.load(json, headless);
  return {
    code: compile(headless),
    python: pythonOptions ? compilePython(headless, pythonOptions) : undefined,
  };
}
