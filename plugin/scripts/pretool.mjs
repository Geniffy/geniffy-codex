// PreToolUse, before Codex runs a command or changes a file. It never stops anything and never answers for the person:
// Codex's own approvals go on exactly as before.
//   a command   when an earlier session on this project tried the same one and it did not fix what it was run for, Codex
//               is told so, with why and what worked instead (core/skills.mjs beforeCommand). A test run or a look around
//               is never warned about.
//   a patch     when a file in it was changed by an attempt that did not work, or one of the project's rules names it,
//               Codex is told before it changes it (core/moments.mjs beforeEdit).
// Each is said once a session, and nearly always this is one small file read and nothing is said.
import path from "node:path";
import { credentials, hookInput, inFolder, projectName, reply } from "./core/lib.mjs";
import { beforeEdit, known } from "./core/moments.mjs";
import { changesInPatch } from "./core/record.mjs";
import { beforeCommand, keptAttempts } from "./core/skills.mjs";

const input = await hookInput();
const session = input.session_id, dir = input.cwd || process.cwd(), project = projectName(dir);
inFolder(dir);   // asked with the sign-in of the place this folder saves into, if anything needs asking
const asked = input.tool_input?.command ?? input.tool_input?.cmd ?? "";
const command = Array.isArray(asked) ? asked.join(" ") : String(asked);
let said = null;

if (input.tool_name === "Bash" && command.trim() && keptAttempts(project).length && credentials()) {
  said = await beforeCommand({ session, project, command }).catch(() => null);
} else if (input.tool_name === "apply_patch") {
  const names = new Set(Object.keys(known(project)?.files || {}).map((f) => path.posix.basename(f)));
  const named = (f) => names.has(path.posix.basename(f.replace(/\\/g, "/")).toLowerCase());
  for (const { path: file } of names.size && credentials() ? changesInPatch(command).filter((c) => named(c.path)) : []) {
    said = await beforeEdit({ session, project, file, cwd: dir }).catch(() => null);
    if (said) break;
  }
}
if (said) reply({ systemMessage: said.notice, hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: said.text } });
process.exit(0);
