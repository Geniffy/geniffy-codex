// UserPromptSubmit: "geniffy login" and the other Geniffy commands are answered here and never reach the model. Any other
// prompt goes on exactly as typed; when what was asked bears on a fix this project proved, or on one it tried that did
// not work, Codex gets it with the prompt, once a session (core/moments.mjs). A project that has learned neither asks
// Geniffy nothing, so nearly every prompt is one small file read.
import { command, run } from "./core/commands.mjs";
import { canSave, credentials, hookInput, projectName, readJson, reply, turnFile, writeJson } from "./core/lib.mjs";
import { recallForPrompt } from "./core/moments.mjs";
import { asTyped } from "./core/transcript.mjs";

const input = await hookInput();
const prompt = asTyped(String(input.prompt || "")).trim(), name = command(prompt);
if (name) {
  reply({ decision: "block", reason: await run(name) });
} else if (prompt) {
  if (!input.transcript_path && canSave()) {   // a session Codex keeps no file of: kept until its turn ends (capture.mjs)
    const file = turnFile(input.session_id), turn = readJson(file) || { prompts: [] };
    turn.prompts.push(prompt);
    turn.cwd = input.cwd || turn.cwd;
    writeJson(file, turn);
  }
  const said = credentials() &&
    await recallForPrompt({ session: input.session_id, project: projectName(input.cwd), prompt }).catch(() => null);
  if (said) reply({ systemMessage: said.notice, hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: said.text } });
}
process.exit(0);
