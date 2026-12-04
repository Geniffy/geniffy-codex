// PostToolUse on Bash: the moment a command fails, the skills this project learned for that error (fixes that worked
// in an earlier session, each with its steps and how to check it) are handed to Codex beside the error, so a problem
// solved once is not solved again from zero. After a command passes, Geniffy is told whether a fix it handed out
// helped. Quick, and quiet when there is nothing to say: no sign-in, no skill that fits, or a Geniffy from before
// skills. Codex reports what a command printed; when it does not say how the command ended, an output that reads like
// a failure (a traceback, an error line, failed tests, an exit code above zero) counts as one.
import { hookInput, projectName, reply } from "./core/lib.mjs";
import { onFailure, onSuccess, readsFailed } from "./core/skills.mjs";

const input = await hookInput();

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
  const { code, text } = shellResult(input.tool_response);
  // a command that ended above zero failed; one piped through tail ends at zero, so its output is read too
  if ((code !== null && code !== 0) || readsFailed(text)) {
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
