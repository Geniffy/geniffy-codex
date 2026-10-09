// Stop, run in the background (async): when Codex finishes a turn, save it whole. Everything the session's
// rollout gained since the last save goes: what the person and Codex said, and every tool Codex ran with what came
// back, secrets removed and long output cut short. Without a rollout, the turn's prompts and Codex's last reply
// go, as before. Prints nothing: on Stop, a "block" would make Codex carry on.
import { canSave, hookInput, markSaved, readJson, removeFile, sessionMessages, turnFile, unsaved, worthSaving } from "./core/lib.mjs";
import { save, saveMessages } from "./core/memory.mjs";

const input = await hookInput();
const file = turnFile(input.session_id);
const turn = readJson(file);
removeFile(file);
const session = input.session_id ? String(input.session_id).slice(0, 200) : null;
const fresh = session && input.transcript_path ? unsaved(session, input.transcript_path) : null;
if (fresh) {
  const messages = sessionMessages(fresh.lines);
  if (!canSave() || !worthSaving(messages)) {
    markSaved(session, fresh.upTo); // paused, signed out or nothing to keep: never sent, not even later
  } else {
    await saveMessages(messages, input.cwd || turn?.cwd, session, (i, parts) =>
      markSaved(session, fresh.from + (i + 1 < parts.length ? parts[i + 1][0].line : fresh.lines.length)));
  }
} else if (turn) {
  await save(turn.prompts, input.last_assistant_message, turn.cwd || input.cwd, input.session_id);
}
