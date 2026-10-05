// Stop, run in the background (async): when Codex finishes a turn, save what was said in it, who said what
// kept, secrets and code left out. Prints nothing: on Stop, a "block" would make Codex carry on.
import { hookInput, readJson, removeFile, turnFile } from "./core/lib.mjs";
import { save } from "./core/memory.mjs";

const input = await hookInput();
const file = turnFile(input.session_id);
const turn = readJson(file);
removeFile(file);
if (turn) await save(turn.prompts, input.last_assistant_message, turn.cwd || input.cwd);
