// UserPromptSubmit: "geniffy login" and the other Geniffy commands are answered here and never reach the model. Any other
// prompt goes on exactly as typed. 0.6: what the project's memory holds that clearly bears on what was asked comes with
// it, each thing once a session, and nothing when nothing does (core/moments.mjs). 0.7: from the place this folder saves
// into, and a team's sign-in that ended (its person left the team) is said the moment it is found. 0.8: the person sees
// the same lines as in every agent (core/labels.mjs): what was recalled, what the session's saves taught so far, and once
// a session that Geniffy could not be reached.
import { command, run } from "./core/commands.mjs";
import {
  aboutPlaces, canSave, credentials, hookInput, projectName, readJson, reply, turnFile, where, workIn, writeJson,
} from "./core/lib.mjs";
import { recallForPrompt } from "./core/moments.mjs";
import { asTyped } from "./core/transcript.mjs";

const input = await hookInput();
const prompt = asTyped(String(input.prompt || "")).trim(), name = command(prompt), dir = input.cwd || process.cwd();
if (name) {
  reply({ decision: "block", reason: await run(name, { dir, prompt }) });
} else if (prompt) {
  workIn(dir, { pin: true });
  if (!input.transcript_path && canSave()) {   // a session Codex keeps no file of: kept until its turn ends (capture.mjs)
    const file = turnFile(input.session_id), turn = readJson(file) || { prompts: [] };
    turn.prompts.push(prompt);
    turn.cwd = input.cwd || turn.cwd;
    writeJson(file, turn);
  }
  const said = credentials() &&
    await recallForPrompt({ session: input.session_id, project: projectName(dir), prompt }).catch(() => null);
  const notice = [...aboutPlaces(where()).once, said?.notice].filter(Boolean).join("\n");
  if (said?.text || notice) {
    reply({ ...(notice ? { systemMessage: notice } : {}),
            ...(said?.text ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: said.text } } : {}) });
  }
}
process.exit(0);
