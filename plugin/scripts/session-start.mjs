// SessionStart: each Codex session starts where things stand: Geniffy's briefing for this project (or, from an
// older Geniffy, what it remembers about the person and the project).
import { hookInput, reply, setState, state, sweepTurns } from "./core/lib.mjs";
import { recall } from "./core/memory.mjs";
import { SIGN_IN } from "./core/tool.mjs";

const input = await hookInput();
sweepTurns();
const { signedIn, text } = await recall(input.cwd || process.cwd());
const out = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
// Signed out: a reminder for the person too, once a day, not every session.
const today = new Date().toISOString().slice(0, 10);
if (!signedIn && state().reminded_on !== today) {
  out.systemMessage = `Geniffy memory is not signed in yet: ${SIGN_IN} to connect it.`;
  setState({ reminded_on: today });
}
reply(out);
