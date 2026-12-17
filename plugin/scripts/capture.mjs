// When Codex finishes a turn (Stop), when the person stops one (Interrupt) and when the session ends (SessionEnd): what
// the session gained since its last save is saved to Geniffy whole, read from the file Codex keeps of it
// (core/transcript.mjs). What the person and Codex said and every tool Codex ran with what came back, secrets removed and
// long code and output cut short; beside them, for the person's Sessions page, the lines each edit changed and the tokens
// used. Geniffy learns facts only from what was said; the tool turns tell it what happened, so the next session can pick
// up where this one stands.
//
// The save itself is a process of its own (core/save.mjs): the hook hands it over and is done, so Codex never waits, and
// closing it does not cut the save off. Prints nothing: on Stop, a "block" would make Codex carry on.
import {
  apiKey, canSave, cursorOf, hookInput, keepCursor, placeName, readJson, removeFile, turnFile, workIn,
} from "./core/lib.mjs";
import { sizeOf } from "./core/lines.mjs";
import { handOver, underWay } from "./core/outbox.mjs";
import { metaOf } from "./core/transcript.mjs";

const input = await hookInput();
const event = String(input.hook_event_name || "Stop"), session = String(input.session_id || "").slice(0, 200);
const transcript = input.transcript_path ? String(input.transcript_path) : null;
// A sub-agent's own turn, which older versions tell of too: what it found comes back to the session that asked for it
if (!session || (transcript && metaOf(transcript)?.source?.subagent)) process.exit(0);

// A session Codex keeps no file of (codex exec --ephemeral): its prompts were kept as they came (prompt.mjs)
const turn = transcript ? null : readJson(turnFile(session));
if (turn) removeFile(turnFile(session));
if (!transcript && !turn) process.exit(0);

const dir = input.cwd || turn?.cwd || process.cwd();
const at = workIn(dir, { pin: true });
if (!canSave()) {
  // paused, signed out or allowed to read only: what happened meanwhile is never sent, not even later
  const size = transcript ? sizeOf(transcript) : -1, now = new Date().toISOString();
  if (size >= 0) keepCursor(session, { bytes: Math.max(size, cursorOf(session)?.bytes || 0), after: now, subs: now });
  process.exit(0);
}

// place: where the session saves now, so a save sent later, from wherever, goes there too
const job = await handOver({ session, transcript, dir, cwd: dir, event, last: input.last_assistant_message, prompts: turn?.prompts,
                             ...(apiKey() ? {} : { place: { id: at.id || null, name: placeName(at) } }) });

// A server or CI may switch the machine off as soon as Codex is done, the save with it, so there the end of a turn waits
// for the save, and the end of the session for as long as Codex lets it: three seconds
const most = !apiKey() ? 0 : event === "Stop" ? 8000 : event === "SessionEnd" ? 2600 : 0;
while (performance.now() < most && underWay(job)) await new Promise((ok) => setTimeout(ok, 40));
process.exit(0);
