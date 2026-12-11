// What Codex wrote to a session's own file: who said what, every tool call with what came back, the lines each edit
// changed, and the tokens each answer used. Every Geniffy add-on has its own transcript.mjs, with the same five things in
// it for save.mjs: COUNTS, entryOf, reader, says and subagentUse.
//
// A line is { timestamp, type, payload }. A "response_item" is what the model saw: its words, its calls, what came back.
// Beside them are events: what the person typed, and how a call came out, by the call's id. Newer versions write that as
// an "item", a command's too; older ones as an event of its own, and of a command only what its answer begins with.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { linesFrom, sizeOf } from "./lines.mjs";
import { addUse, changeOf, changesInPatch, editDetail, placeOf, saidText, toolCall, toolResult } from "./record.mjs";
import { scrub } from "./scrub.mjs";

// the tokens used are in the file, so a save says how many
export const COUNTS = true;

const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

// ── a line of it ────────────────────────────────────────────────────────────────────────────────────────
const KINDS = /"type":"(?:session_meta|turn_context|token_usage_record|response_item|event_msg)"/;

export function entryOf(text) {
  const e = text && KINDS.test(text.slice(0, 400)) ? parsed(text) : null;
  return e?.payload && typeof e.payload === "object" ? e : null;
}

// What a session's file begins with: its id, where it was started from, Codex's version.
export function metaOf(file) {
  try {
    for (const line of linesFrom(file)) {
      const e = entryOf(line.text);
      return e?.type === "session_meta" ? e.payload : null;
    }
  } catch {}
  return null;
}

// A session branched off another one began, in older versions, with a copy of that one, which is saved as itself. An id
// begins with the moment it was made, so a turn older than the session it stands in is a copied one.
const madeAt = (id) => /^([0-9a-f]{8}-[0-9a-f]{4})-7/.exec(id)?.[1];
const older = (id, than) => Boolean(madeAt(id) && madeAt(than) && madeAt(id) < madeAt(than));

function ownLines() {
  let self = "", own = true;
  return ({ type, payload: p }) => {
    if (type === "session_meta") {
      if (self && p.id !== self) own = false;
      self ||= String(p.id || "");
    } else if (self && typeof p.turn_id === "string" && (type === "turn_context" || /^(?:task|turn)_started$/.test(p.type))) {
      own = !older(p.turn_id, self);
    }
    return own;
  };
}

// ── what was said ───────────────────────────────────────────────────────────────────────────────────────
// words, or a list of pieces: { type: "text" | "input_text" | "output_text", text }, an image, a skill
function textOf(content) {
  if (typeof content === "string") return content;
  return (Array.isArray(content) ? content : [content?.content ?? ""].flat())
    .map((c) => (typeof c === "string" ? c : c?.text ?? (/image/.test(c?.type) ? "[image]" : ""))).filter(Boolean).join("\n");
}

// The editor puts what is open in it before what the person typed, under this heading.
const REQUEST = "## My request for Codex:";
export function asTyped(words) {
  const at = words.indexOf(REQUEST);
  return at < 0 ? words : words.slice(at + REQUEST.length);
}

// the agent's words, without the marks Codex reads out of them
const spoken = (p) => textOf(p.content).replace(/<oai-mem-citation>[\s\S]*?<\/oai-mem-citation>/g, "").replace(/<\/?proposed_plan>/g, "").trim();

// whether a line is the agent saying these words (spaces made single, as both sides are)
export const says = (e, words) => e.type === "response_item" && e.payload.type === "message" && e.payload.role === "assistant" &&
  spoken(e.payload).replace(/\s+/g, " ").includes(words);

// What the person chose when Codex asked them something: each question with their answer, as their own words
function chosen(input, text) {
  const answers = parsed(text)?.answers;
  if (!answers) return "";
  return (Array.isArray(input?.questions) ? input.questions : []).map((q) => {
    const a = [answers[q?.id]?.answers ?? answers[q?.id]].flat().filter((x) => typeof x === "string").map((x) => x.replace(/^user_note:\s*/, ""));
    return a.length ? `${String(q.question || "").trim()} ${a.join(", ")}` : "";
  }).filter(Boolean).join("\n");
}

// ── what a call was ─────────────────────────────────────────────────────────────────────────────────────
// Geniffy's own memory tools: what they bring back is the memory itself, so it is never saved back into it.
const OWN = /^mcp__geniffy(?:_memory)?__/;
// what only waits for something told of elsewhere
const WAITS = new Set(["wait", "wait_agent", "list_agents"]);
// what gives a sub-agent work: its answer comes later
const GIVES_WORK = new Set(["spawn_agent", "send_input", "followup_task"]);

const nameOf = (p) => (/^mcp__/.test(p.namespace || "") && !p.name.startsWith("mcp__")
  ? `${p.namespace.replace(/_+$/, "")}__${p.name.replace(/^_+/, "")}` : String(p.name || "tool"));

const COMMANDS = new Set(["exec_command", "shell_command", "shell", "local_shell", "container.exec", "unified_exec"]);
const SHELL = /(?:^|[\\/])(?:(?:ba|z|da|k|fi)?sh|powershell|pwsh|cmd)(?:\.exe)?$/i, RUN = /^(?:-\w*c|-command|\/c)$/i;

// a command as one line: older versions, and every item, have it as a list that begins with the shell
function lineOf(command) {
  if (!Array.isArray(command)) return String(command ?? "");
  const words = command.map(String), at = SHELL.test(words[0]) ? words.findIndex((w) => RUN.test(w)) : -1;
  return (at > 0 ? words.slice(at + 1) : words).join(" ");
}

function folderOf(at) {
  try {
    return /^file:/.test(at) ? fileURLToPath(at) : String(at || "");
  } catch {
    return "";
  }
}

const PATCHING = /^\s*(?:cd [^\n;&]+(?:&&|;)\s*)?apply_?patch\b[\s\S]*?(\*\*\* Begin Patch[\s\S]*?\*\*\* End Patch)/;
const named = (patch, dir) => String(patch ?? "").replace(/^(\*\*\* (?:(?:Update|Add|Delete) File|Move to): )(.+)$/gm,
  (_, what, file) => what + placeOf(file.trim(), dir));

// A call's input as it is sent. A command: its one line, and the folder it ran in when that is not the project's, without
// how long to wait for it and how much to show. A patch: with its files as the project names them, one run as a command
// too. A task for a sub-agent the model sealed is left out, for nobody can read it.
function asked(name, input, dir) {
  if (name === "apply_patch") return { name, input: named(typeof input === "string" ? input : input?.input ?? input?.patch, dir) };
  if (COMMANDS.has(name)) {
    const command = lineOf(input?.cmd ?? input?.command), patch = PATCHING.exec(command)?.[1];
    if (patch) return { name: "apply_patch", input: named(patch, dir) };
    const at = folderOf(input?.workdir ?? input?.working_directory ?? input?.cwd);
    const where = at && placeOf(`${at}/.`, dir).slice(0, -2);
    return { name, input: { command, ...(where ? { workdir: where } : {}) } };
  }
  if (/^\S{60,}$/.test(input?.message || "")) {
    const { message, ...rest } = input;
    return { name, input: rest };
  }
  return { name, input };
}

// What an item says a patch changed, by file: { type: "update", unified_diff, move_path } or { type: "add" | "delete", content }
const changesMade = (changes) => Object.entries(changes || {}).flatMap(([file, c]) =>
  c?.type === "add" ? [changeOf(file, [["", c.content]])]
    : c?.type === "delete" ? [changeOf(file, [[c.content, ""]])]
      : changesInPatch(`*** Update File: ${c?.move_path || file}\n${c?.unified_diff || ""}`));

const asPatch = (changes) => ["*** Begin Patch", ...Object.entries(changes || {}).flatMap(([file, c]) => {
  const what = c?.type === "add" ? "Add" : c?.type === "delete" ? "Delete" : "Update";
  return [`*** ${what} File: ${c?.move_path || file}`, what === "Add" ? `+${String(c.content || "").trimEnd().replace(/\n/g, "\n+")}` : c?.unified_diff?.trimEnd()];
}), "*** End Patch"].filter(Boolean).join("\n");

// ── what came back ──────────────────────────────────────────────────────────────────────────────────────
// A command that goes on after its call answers at once, before it has come to anything; how it ended comes later.
const BEHIND = "Started in the background.", STOPPED = "Stopped before it ended.", DECLINED = "The user declined it.";

const HEAD = /^(?:(?:Chunk ID|Wall time|Exit code|Process exited with code|Process running with session ID|Original token count|Total output lines)\b[^\n]*(?:\n|$))+/;
// how Codex's tools say that they could not do it
const NOT_DONE = /^(?:[\w.]+(?: \w+)? failed(?: for `[^`\n]*`)?: |apply_patch verification failed|unsupported (?:custom tool )?call|failed to parse function arguments|tool call error)/i;

// An answer, without the lines Codex puts before it: { text, code, session, stopped, refused }
function cameBack(output) {
  const said = textOf(output);
  const old = /^\{"output":/.test(said) ? parsed(said) : null;
  if (typeof old?.output === "string") return { text: old.output, code: old.metadata?.exit_code };
  const head = HEAD.exec(said)?.[0] || "", after = said.slice(head.length).replace(/^Output:\n?/, "");
  const number = (label) => {
    const m = new RegExp(`^${label} (-?\\d+)`, "m").exec(head);
    return m ? Number(m[1]) : undefined;
  };
  const short = after.length < 500;
  return {
    text: (/^\[\{"type":"/.test(after) && textOf(parsed(after))) || after,
    code: number("Exit code:") ?? number("Process exited with code"), session: number("Process running with session ID"),
    stopped: short && /(?:^|\n)aborted(?: by user(?: after [\d.]+s)?)?\s*$/.test(after),
    refused: short && /\brejected by (?:the )?user\b/i.test(after),
  };
}

// ── the tokens an answer used ───────────────────────────────────────────────────────────────────────────
// Newer versions write a record of each answer and an event of the same, older ones the event alone, sometimes twice.
// All of them say what the session had used by then, and by that the caller counts an answer once.
function useOf({ type, payload: p }, model) {
  const record = type === "token_usage_record", told = record ? p : p.type === "token_count" ? p.info : null;
  const u = record ? p.usage : told?.last_token_usage, total = record ? p.thread_token_usage : told?.total_token_usage;
  const name = (record && p.model) || model;
  if (!u || !name) return null;
  const cached = Number(u.cached_input_tokens) || 0, written = Number(u.cache_write_input_tokens) || 0;
  return { id: total?.total_tokens ? `used-${total.total_tokens}` : String(p.response_id || ""), model: name,
           used: { input: Math.max(0, (Number(u.input_tokens) || 0) - cached - written), cache_read: cached, cache_write: written, output: u.output_tokens } };
}

// ── the lines, in order, as messages ────────────────────────────────────────────────────────────────────
// dir: the session's project folder. open: the calls an earlier save sent whose results had not come back yet, by id.
export function reader({ dir, open = {} } = {}) {
  const calls = new Map(Object.entries(open)), info = {}, mine = ownLines();
  const find = (test) => [...calls].reverse().find(([, c]) => test(c)) || [];

  // a result as it is sent. One whose call went with an earlier save says which command it answers.
  function result(id, call, output, failed = false) {
    const one = toolResult({ id, name: call.name, input: call.input, output, failed });
    return { ...one, ...(call.quiet && !failed ? { content: call.quiet } : {}),
             ...(call.command ? { detail: { command: call.command } } : {}) };
  }
  const ran = (id, call, text, code) => result(id, call, code > 0 ? `Exit code ${code}\n${text}` : text, code > 0);

  function* called(id, name, input, time) {
    if (OWN.test(name)) return void calls.set(id, { name, hidden: true });
    if (name === "write_stdin") {                       // more of a command that goes on: listed when something is typed into it
      const typedIn = typeof input?.chars === "string" && input.chars;
      calls.set(id, { name, polls: input?.session_id, ...(typedIn ? { typedIn: true } : {}) });
      if (typedIn) yield toolCall({ id, name, input: { chars: typedIn }, dir });
      return;
    }
    if (WAITS.has(name)) return void calls.set(id, { name, hidden: true, ...(input?.cell_id !== undefined ? { cell: String(input.cell_id) } : {}) });
    const given = asked(name, input, dir), message = toolCall({ id, ...given, dir });
    if (name === "exec" && typeof input === "string") {   // a script of the model's own: see scriptEnded
      calls.set(id, { ...given, script: { ...message, time }, runs: 0 });
      return;
    }
    calls.set(id, { ...given, message });
    yield message;
  }

  // What a script ran has items of its own, so the script is listed too only when it ran nothing, or failed.
  function* scriptEnded(id, said) {
    const call = calls.get(id), cell = /^Script running with cell ID (\S+)/.exec(said)?.[1];
    if (!call) return;
    if (cell) return void (call.cell = cell);
    calls.delete(id);
    const stopped = cameBack(said).stopped, failed = !stopped && !/^Script completed/.test(said);
    if (call.runs && !failed && !stopped) return;
    yield call.script;
    yield result(id, call, stopped ? STOPPED : said.replace(/^Script [^\n]*\n(?:Wall time[^\n]*\n)?(?:Output:\n?)?/, ""), failed);
  }

  // A sub-agent's answer is the result of the last call that gave it work.
  function* agentSaid(agent, text, failed = false) {
    const last = (s) => String(s || "").split("/").pop(), [id, call] = find((c) => c.agent && last(c.agent) === last(agent));
    if (!id) return;
    calls.delete(id);
    yield result(id, call, text, failed);
  }
  function* agentIs(agent, status) {
    if (status && typeof status === "object") {
      if ("completed" in status) yield* agentSaid(agent, status.completed || "");
      else if ("errored" in status) yield* agentSaid(agent, status.errored || "", true);
    } else if (status === "interrupted" || status === "shutdown") yield* agentSaid(agent, STOPPED);
  }

  function* answered(id, output) {
    const call = calls.get(id);
    if (!call) return;                                  // its item said all of it
    if (call.script) return void (yield* scriptEnded(id, textOf(output)));
    const came = cameBack(output), failed = call.failed || came.code > 0 || NOT_DONE.test(came.text);
    const given = GIVES_WORK.has(call.name) && !failed && (parsed(came.text) || (call.name !== "spawn_agent" && {}));
    if (call.polls !== undefined) {
      const [first, going] = came.code === undefined ? [] : find((c) => c.session === call.polls);
      calls.delete(id);
      if (call.typedIn) yield result(id, call, came.text, NOT_DONE.test(came.text));
      if (!first) return;
      calls.delete(first);
      yield ran(first, going, came.text, came.code);
    } else if (call.hidden) {
      calls.delete(id);
      if (call.cell !== undefined) yield* scriptEnded(find((c) => c.script && c.cell === call.cell)[0], textOf(output));
      const told = WAITS.has(call.name) && parsed(came.text)?.status;
      for (const [agent, status] of Object.entries(told || {})) yield* agentIs(agent, status);
    } else if (came.session !== undefined) {
      Object.assign(call, { session: came.session, behind: true });
      yield result(id, call, `${BEHIND}\n${came.text}`);
    } else if (came.stopped) {
      if (COMMANDS.has(call.name)) call.behind = true;   // the person stopped Codex, and the command may still go on
      else calls.delete(id);
      yield result(id, call, STOPPED);
    } else if (given) {
      call.agent = String(given.task_name ?? given.agent_id ?? call.input?.target ?? call.input?.id ?? "");
      yield result(id, call, BEHIND);
    } else {
      calls.delete(id);
      yield came.refused ? result(id, call, DECLINED) : came.code > 0 ? ran(id, call, came.text, came.code) : result(id, call, came.text, failed);
      const chose = call.name === "request_user_input" ? saidText(chosen(call.input, came.text)) : "";
      if (chose) yield { role: "user", content: chose };
    }
  }

  // How a call came out. One with no call in the file is what a script ran, or an older version's event of the same.
  function* item(it, from) {
    const call = calls.get(it.id), time = Number.isFinite(from) ? new Date(from).toISOString() : undefined;
    const declined = it.status === "declined";
    const listed = function* (name, input, changes) {
      const [, script] = find((c) => c.script);
      if (script) script.runs += 1;
      if (OWN.test(name)) return null;
      const given = asked(name, input, dir);
      yield { ...toolCall({ id: it.id, ...given, dir, changes }), ...(time ? { time } : {}) };
      return given;
    };
    if (it.type === "UserMessage") {
      const said = saidText(asTyped(textOf(it.content)));
      if (said) yield { role: "user", content: said };
    } else if (it.type === "CommandExecution") {
      if (it.source === "user_shell" || call?.polls !== undefined) return;   // typed by the person after a "!", or more of one
      const ended = it.exit_code >= 0, text = String(it.aggregated_output ?? "");
      if (call && !call.behind && !ended) return;        // its answer comes next, and says why
      const given = call || (yield* listed("exec_command", { command: it.command, cwd: it.cwd }));
      calls.delete(it.id);
      yield declined ? result(it.id, given, DECLINED) : ended ? ran(it.id, given, text, it.exit_code) : result(it.id, given, STOPPED);
    } else if (it.type === "FileChange") {
      const failed = it.status === "failed", changes = failed || declined ? null : changesMade(it.changes);
      if (call) {
        if (changes?.length && call.message?.detail) call.message.detail = editDetail(changes, dir);
        call.failed = failed;
      } else {
        const given = yield* listed("apply_patch", asPatch(it.changes), changes);
        yield result(it.id, given, declined ? DECLINED : String((failed && it.stderr) || it.stdout || ""), failed);
      }
    } else if (it.type === "McpToolCall") {
      const failed = it.status === "failed" || Boolean(it.error) || it.result?.isError === true;
      if (call) return void (call.failed = failed);
      const given = yield* listed(`mcp__${it.server}__${it.tool}`, it.arguments);
      if (given) yield result(it.id, given, it.error?.message || textOf(it.result?.content), failed);
    }
  }

  function* event(p) {
    if (p.type === "item_completed" && p.item) yield* item(p.item, p.started_at_ms);
    else if (p.type === "user_message") {
      const images = [p.images, p.local_images].flat().filter(Boolean).map(() => "[image]");
      const said = saidText(asTyped([p.message, ...images].filter(Boolean).join("\n")));
      if (said) yield { role: "user", content: said };
    } else if (p.type === "exec_command_end") yield* item({ ...p, type: "CommandExecution", id: p.call_id });
    else if (p.type === "patch_apply_end") yield* item({ ...p, type: "FileChange", id: p.call_id, status: p.success === false ? "failed" : "completed" });
    else if (p.type === "mcp_tool_call_end") {
      yield* item({ type: "McpToolCall", id: p.call_id, ...p.invocation, result: p.result?.Ok, ...(p.result?.Err ? { error: { message: p.result.Err } } : {}) });
    } else if (p.type === "turn_aborted" && p.reason === "interrupted") yield { role: "user", content: "[Request interrupted by user]" };
  }

  function* response(p, time) {
    if (p.type === "message" && p.role === "assistant") {
      const said = saidText(spoken(p));
      if (said) yield { role: "assistant", content: said };
    } else if (p.type === "message" && p.role === "user") {
      for (const [, told] of textOf(p.content).matchAll(/<subagent_notification>([\s\S]*?)<\/subagent_notification>/g)) {
        const n = parsed(told);
        if (n) yield* agentIs(n.agent_path ?? n.agent_id, n.status);
      }
    } else if (p.type === "agent_message") {
      const [, says] = /^Message Type: FINAL_ANSWER\n[\s\S]*?\nPayload:\n([\s\S]*)$/.exec(textOf(p.content)) || [];
      if (says?.trim()) yield* agentSaid(p.author, says.trim());
    } else if (p.type === "function_call") yield* called(p.call_id, nameOf(p), parsed(p.arguments) ?? p.arguments, time);
    else if (p.type === "custom_tool_call") yield* called(p.call_id, nameOf(p), p.input, time);
    else if (p.type === "local_shell_call") yield* called(p.call_id || p.id, "local_shell", p.action, time);
    else if (p.type === "function_call_output" || p.type === "custom_tool_call_output") yield* answered(p.call_id, p.output);
    else if (p.type === "web_search_call" && p.action) {
      const { type, ...what } = p.action;                // what it found goes to the model alone
      yield toolCall({ id: p.id, name: "web_search", input: what, dir });
    } else if (p.type === "image_generation_call") yield toolCall({ id: p.id, name: "image_generation", input: { prompt: p.revised_prompt || "" }, dir });
  }

  return {
    info,
    read(e) {
      const p = e.payload;
      if (!mine(e)) return { messages: [], use: null };
      if (e.type === "session_meta" && p.cli_version) info.version = String(p.cli_version);
      if (e.type === "turn_context" && typeof p.model === "string") info.model = p.model;
      const use = useOf(e, info.model);
      if (use) info.model = use.model;
      const messages = e.type === "response_item" ? [...response(p, e.timestamp)] : e.type === "event_msg" ? [...event(p)] : [];
      for (const m of messages) m.time ||= e.timestamp;
      return { messages, use };
    },
    // kept with the place this save stopped at: a result that comes back later still says whose it is, and one that may
    // not be sent is still not sent
    open() {
      return Object.fromEntries([...calls].slice(-50).map(([id, { message, input, ...c }]) => {
        const quiet = c.quiet || (input === undefined ? null : toolResult({ name: c.name, input, output: "x" }).content);
        const command = c.command || (typeof input?.command === "string" && scrub(input.command).slice(0, 400));
        return [id, { ...c, ...(quiet && quiet !== "x" ? { quiet } : {}), ...(command ? { command } : {}) }];
      }));
    },
  };
}

// ── the sub-agents' tokens ──────────────────────────────────────────────────────────────────────────────
// Each sub-agent writes a file of its own, beside its session's or in a later day's folder: sessions/2026/12/11/. What it
// found is in the session's own file, as the result of the call that gave it work.
export function subagentUse(transcript, since = "", until = "") {
  const total = {}, self = metaOf(transcript)?.id, day = path.dirname(path.resolve(transcript)), root = path.resolve(day, "..", "..", "..");
  const list = (dir) => {
    try {
      return fs.readdirSync(dir).sort();
    } catch {
      return [];
    }
  };
  if (!self) return total;
  const family = new Set([self]);
  const days = list(root).flatMap((y) => list(path.join(root, y)).flatMap((m) => list(path.join(root, y, m)).map((d) => path.join(root, y, m, d))));
  for (const file of days.filter((d) => d >= day).flatMap((d) => list(d).map((f) => path.join(d, f)))) {
    try {
      if (!file.endsWith(".jsonl") || file === path.resolve(transcript) || (since && fs.statSync(file).mtimeMs < Date.parse(since))) continue;
    } catch {
      continue;
    }
    const meta = metaOf(file), from = meta?.parent_thread_id ?? meta?.source?.subagent?.thread_spawn?.parent_thread_id;
    if (!meta || meta.id === self || !(meta.session_id === self || family.has(from))) continue;
    family.add(meta.id);
    const mine = ownLines(), seen = new Set();
    let model = "";
    for (const line of linesFrom(file)) {
      const e = entryOf(line.text);
      if (!e || !mine(e)) continue;
      if (e.type === "turn_context") model = e.payload.model || model;
      const use = useOf(e, model), at = String(e.timestamp || "");
      if (!use || seen.has(use.id)) continue;
      seen.add(use.id);
      if ((!since || at > since) && (!until || at <= until)) addUse(total, use.model, use.used);
    }
  }
  return total;
}

// ── for the hook that runs after a command ──────────────────────────────────────────────────────────────
// Newer versions tell a hook what a command printed and not how it ended, but have written that to the session's file by
// then: { code, text }, or null when the file does not say.
const LAST = 2 * 1024 * 1024;

export function commandEnd(transcript, id) {
  let found = null;
  try {
    for (const line of id ? linesFrom(transcript, Math.max(0, sizeOf(transcript) - LAST)) : []) {
      if (!line.text?.includes(id) || !/"CommandExecution"|"exec_command_end"/.test(line.text)) continue;
      const p = entryOf(line.text)?.payload, it = p?.item ?? p;
      if ((it?.id ?? it?.call_id) === id && Number.isInteger(it.exit_code)) found = { code: it.exit_code, text: String(it.aggregated_output ?? "") };
    }
  } catch {}
  return found;
}
