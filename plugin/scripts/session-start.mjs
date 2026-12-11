// SessionStart: each Codex session starts where things stand: Geniffy's briefing for this project (or, from an older
// Geniffy, what it remembers about the person and the project).
import {
  canSave, hookInput, jobsWaiting, projectName, reply, setSessionHead, setState, state, sweepTurns,
} from "./core/lib.mjs";
import { recall } from "./core/memory.mjs";
import { keepKnown } from "./core/moments.mjs";
import { sendWaiting } from "./core/outbox.mjs";
import { gitInfo } from "./core/record.mjs";
import { checkSkills } from "./core/skills.mjs";
import { SIGN_IN } from "./core/tool.mjs";

const input = await hookInput();
const session = String(input.session_id || "").slice(0, 200), dir = input.cwd || process.cwd(), project = projectName(dir);
sweepTurns();
if (canSave()) {
  sendWaiting();   // what could not be sent when an earlier turn ended
  // the commit the folder is on, so the first save can say which ones the session made (one still being saved from
  // before the session was closed says its own first)
  try {
    const head = session && input.source !== "compact" && !jobsWaiting(session) ? gitInfo(dir)?.head : null;
    if (head) setSessionHead(session, head);
  } catch {}
}
// 0.4: before the briefing, this project's skills are checked against the code on disk, so a skill for code that has
// gone is never handed out (core/skills.mjs). 0.5: what the list held is kept as counts and the files its attempts and
// rules name, so a prompt and an edit can be met with what applies without asking Geniffy each time (core/moments.mjs).
// Nothing here holds the briefing up for more than a few seconds.
const looked = await checkSkills(project, dir, { session }).catch(() => null);
if (looked?.listed) {
  try {
    keepKnown(project, looked.listed, looked.gone || []);
  } catch {}
}
const { signedIn, text } = await recall(dir, session);
const out = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
// Signed out: a reminder for the person too, once a day, not every session.
const today = new Date().toISOString().slice(0, 10);
if (!signedIn && state().reminded_on !== today) {
  out.systemMessage = `Geniffy memory is not signed in yet: ${SIGN_IN} to connect it.`;
  setState({ reminded_on: today });
}
reply(out);
process.exit(0);   // not kept open by the connection to Geniffy
