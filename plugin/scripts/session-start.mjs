// SessionStart: each Codex session starts where things stand: Geniffy's briefing for this project (or, from an older
// Geniffy, what it remembers about the person and the project). 0.7: from the place this folder saves into, the person's
// own memory or a team's (core/places.mjs), and the person is told once where a folder saves. 0.8: and, in the same
// words as in every agent (core/labels.mjs), what the briefing recalled, or that nothing is there for the project yet, or
// that Geniffy could not be reached; and once, what the last session here saved, with its page.
import {
  aboutPlaces, canSave, hookInput, jobsWaiting, offLine, projectName, reply, setSessionHead, setState, state, sweepTurns,
  where, workIn,
} from "./core/lib.mjs";
import { opening, recall } from "./core/memory.mjs";
import { keepKnown, keepNotes } from "./core/moments.mjs";
import { sendWaiting } from "./core/outbox.mjs";
import { gitInfo } from "./core/record.mjs";
import { checkSkills } from "./core/skills.mjs";

const input = await hookInput();
const session = String(input.session_id || "").slice(0, 200), dir = input.cwd || process.cwd(), project = projectName(dir);
sweepTurns();
workIn(dir, { pin: true });   // the place this folder saves into, kept from its first session on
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
const told = await recall(dir, session), { signedIn, text } = told;
if (told.missed && session) keepNotes(session, { unreachable: true });   // said now, so not again with a prompt
const out = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
// For the person: a team's sign-in that ended, and where a folder saves the first time it is used on a computer signed in
// to more than one place, each said once. Signed out, or off in this folder: a reminder once a day, not every session.
const { once } = aboutPlaces(where());
const today = new Date().toISOString().slice(0, 10);
if (!signedIn && state().reminded_on !== today) {
  setState({ reminded_on: today });
  if (!once.length) once.push(offLine(where()));
}
const lines = [...once, ...opening(told)];
if (lines.length) out.systemMessage = lines.join("\n");
reply(out);
process.exit(0);   // not kept open by the connection to Geniffy
