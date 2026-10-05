// UserPromptSubmit: "geniffy login" and the other Geniffy commands are answered here and never reach the
// model; any other prompt is kept until Codex finishes the turn, so the two sides can be saved together.
// Nothing is printed for an ordinary prompt, so it goes on exactly as typed.
import { canSave, hookInput, readJson, reply, turnFile, writeJson } from "./core/lib.mjs";
import { command, run } from "./core/commands.mjs";

const input = await hookInput();
const prompt = String(input.prompt || "").trim();
const name = command(prompt);
if (name) {
  reply({ decision: "block", reason: await run(name) });
} else if (prompt && canSave()) {
  const file = turnFile(input.session_id);
  const turn = readJson(file) || { prompts: [] };
  turn.prompts.push(prompt);
  turn.cwd = input.cwd || turn.cwd;
  writeJson(file, turn);
}
