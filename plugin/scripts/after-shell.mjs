// PostToolUse on Bash: the moment a command fails, the skills this project learned for that error (fixes that worked
// in an earlier session, each with its steps and how to check it) are handed to Codex beside the error, so a problem
// solved once is not solved again from zero. After a command passes, Geniffy is told whether a fix it handed out
// helped. Quick, and quiet when there is nothing to say: no sign-in, no skill that fits, or a Geniffy from before
// skills. Codex tells this hook what a command printed. How it ended is in the session's file by then (newer versions) or
// in the output itself (older ones); where neither says it, an output that reads like a failure (a traceback, an error
// line, failed tests) counts as one.
import { hookInput, inFolder, projectName, reply } from "./core/lib.mjs";
import { onFailure, onSuccess, readsFailed } from "./core/skills.mjs";
import { commandEnd } from "./core/transcript.mjs";

const input = await hookInput();
inFolder(input.cwd || process.cwd());   // asked with the sign-in of the place this folder saves into

function commandOf(ti) {
  const c = ti?.command ?? ti?.cmd;
  return Array.isArray(c) ? c.join(" ") : String(c ?? "");
}

// tool_response is the command's output: text, or for some shells JSON with the output and its exit code.
function shellResult(raw) {
  let v = raw;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (t.startsWith("{")) {
      try {
        v = JSON.parse(t);
      } catch {
        v = raw;
      }
    }
  }
  if (v && typeof v === "object") {
    const code = [v.exit_code, v.exitCode, v.metadata?.exit_code, v.metadata?.exitCode].find((c) => Number.isInteger(c));
    const text = [v.output, v.stdout, v.stderr, v.aggregated_output, v.formatted_output]
      .filter((t) => typeof t === "string" && t.trim()).join("\n");
    return { code: code ?? null, text };
  }
  const text = String(raw ?? "");
  const m = text.match(/(?:Process exited with code|Exit code:?|exited with code)\s+(-?\d+)/i);
  return { code: m ? Number(m[1]) : null, text };
}

if (input.tool_name === "Bash") {
  const session = input.session_id;
  const command = commandOf(input.tool_input);
  const said = shellResult(input.tool_response);
  const end = input.transcript_path ? commandEnd(String(input.transcript_path), input.tool_use_id) : null;
  const code = end ? end.code : said.code, text = end?.text || said.text;
  // a command that ended above zero failed; one piped through tail ends at zero, so its output is read too; one that ended
  // below zero was stopped, which says nothing about what it ran
  if (code < 0) process.exit(0);
  if (code > 0 || readsFailed(text)) {
    const hand = await onFailure({ session, project: projectName(input.cwd), command, output: text || `exit code ${code}`,
                                   call: input.tool_use_id, cwd: input.cwd });
    if (hand) {
      reply({ systemMessage: hand.notice,
              hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: hand.text } });
    }
  } else {
    await onSuccess({ session, command });
  }
}
process.exit(0);   // not kept open by the connection to Geniffy
