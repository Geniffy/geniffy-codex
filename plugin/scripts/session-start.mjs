// SessionStart: each Codex session starts where things stand: Geniffy's briefing for this project (or, from an
// older Geniffy, what it remembers about the person and the project).
import { hookInput, projectName, reply, setState, state, sweepTurns } from "./core/lib.mjs";
import { recall } from "./core/memory.mjs";
import { checkSkills } from "./core/skills.mjs";
import { SIGN_IN } from "./core/tool.mjs";

const input = await hookInput();
sweepTurns();
const cwd = input.cwd || process.cwd();
// 0.4: before the briefing, this project's skills are checked against the code on disk, so a skill for code that
// has gone is never handed out (core/skills.mjs). Nothing here holds the briefing up for more than a few seconds.
await checkSkills(projectName(cwd), cwd).catch(() => null);
const { signedIn, text } = await recall(cwd);
const out = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
// Signed out: a reminder for the person too, once a day, not every session.
const today = new Date().toISOString().slice(0, 10);
if (!signedIn && state().reminded_on !== today) {
  out.systemMessage = `Geniffy memory is not signed in yet: ${SIGN_IN} to connect it.`;
  setState({ reminded_on: today });
}
reply(out);
