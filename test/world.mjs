// What the tests share: every hook run the way Codex runs it (the command hooks.json gives for it, through the system
// shell, PLUGIN_ROOT set, the hook's JSON on stdin), a signed-in plugin against a stand-in Geniffy, a small repository,
// and a session's own file as Codex writes it: today, and before it wrote how each call came out as an item.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startFake } from "./fake-geniffy.mjs";

export const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugin");
export const { hooks: HOOKS } = JSON.parse(fs.readFileSync(path.join(PLUGIN, "hooks", "hooks.json"), "utf8"));
export const project = path.join(os.tmpdir(), "demo-app");
export const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The saves this computer still has to do, one that failed among them.
export function jobs(home) {
  const turns = path.join(home, "turns");
  return (fs.existsSync(turns) ? fs.readdirSync(turns) : []).filter((f) => f.endsWith(".job.json")).flatMap((name) => {
    try {
      return [{ name, job: JSON.parse(fs.readFileSync(path.join(turns, name), "utf8")) }];
    } catch {
      return [];     // done, or being written, this very moment
    }
  });
}

// The save goes on after its hook is done: wait until every job of this computer's is finished, or has failed.
export async function settled(home, ms = 20_000) {
  for (const until = Date.now() + ms; Date.now() < until; await pause(25)) {
    if (jobs(home).every((j) => j.job.failed)) return;
  }
  throw new Error("a save did not finish");
}

export async function until(check, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) if (check()) return true;
  return check();
}

function ran(child, input, onStdout) {
  return new Promise((resolve) => {
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; onStdout?.(out); });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err, json: () => JSON.parse(out || "{}") }));
    child.stdin.end(JSON.stringify(input));
  });
}

// One of the plugin's scripts by its name, as a person runs login.mjs.
export const script = (name, { input = {}, env, onStdout, args = [] } = {}) =>
  ran(spawn(process.execPath, [path.join(PLUGIN, "scripts", name), ...args], { env, stdio: ["pipe", "pipe", "pipe"] }), input, onStdout);

// An event, with what Codex sends every hook and the event's own fields, to the hooks whose matcher takes it. wait: false
// leaves the save running behind the hook, as Codex sees it.
export async function fire(env, event, fields = {}, { wait = true } = {}) {
  const input = { session_id: "s1", transcript_path: null, cwd: project, hook_event_name: event, model: "gpt-5.5", permission_mode: "default",
                  ...(event === "SessionStart" ? { source: "startup" } : {}), ...fields };
  const about = String(event === "SessionStart" ? input.source : input.tool_name || "");
  let out = {};
  for (const group of HOOKS[event]) {
    if (group.matcher && !new RegExp(group.matcher).test(about)) continue;
    for (const { command } of group.hooks) {
      const r = await ran(spawn(command, { shell: true, env: { ...env, PLUGIN_ROOT: PLUGIN }, stdio: ["pipe", "pipe", "pipe"] }), input);
      if (r.code || r.err) throw new Error(`${event}: exit ${r.code} ${r.err}`);
      out = r.json();
    }
  }
  if (wait && /^(?:Stop|Interrupt|SessionEnd)$/.test(event)) await settled(env.GENIFFY_PLUGIN_HOME);
  return out;
}

export async function setup(opts) {
  const fake = await startFake(opts);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-codex-"));
  const env = { ...process.env, GENIFFY_API_URL: fake.base, GENIFFY_PLUGIN_HOME: home, GENIFFY_NO_BROWSER: "1", GENIFFY_API_KEY: "",
                GENIFFY_EDIT_LINES: "", CLAUDE_PLUGIN_ROOT: "" };
  return { fake, home, env };
}

// Signed in without the browser: the fake's tokens are issued as its sign-in would.
export function signIn(fake, home) {
  fake.s.access.set("gnf_at_test", { exp: Date.now() + 3600_000, family: "f" });
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({
    access_token: "gnf_at_test", refresh_token: "gnf_rt_test", client_id: "c", expires_at: Date.now() + 3600_000,
    scope: "memory:read memory:write" }));
}
export async function signedIn(opts) {
  const world = await setup(opts);
  signIn(world.fake, world.home);
  return world;
}

export async function tidy({ fake, home }, ...dirs) {
  await fake.close();
  for (const d of [home, ...dirs]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
}

export function repo(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shipments-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q", "-b", "fix/fixture");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("remote", "add", "origin", "https://x-access-token:s3cr3t@github.com/acme/shipments.git");
  for (const [f, text] of Object.entries({ "src/db.py": "SCHEMA = 3\n", ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return { dir, git };
}

export const said = (save) => save.messages.map((m) => m.content);

// ── a session's own file ────────────────────────────────────────────────────────────────────────────────
// Its lines are timed from now on, a second apart, as they are when Codex writes them.
let clock = 0;
const moment = () => new Date(Date.now() + 1000 + 1000 * clock++).toISOString();
export const line = (type, payload, timestamp = moment()) => ({ timestamp, type, payload });
export const event = (type, payload, at) => line("event_msg", { type, ...payload }, at);
export const reply = (payload, at) => line("response_item", payload, at);       // what the model saw
export const item = (it, from) => event("item_completed", { turn_id: "t", item: it, started_at_ms: from ?? Date.now(), completed_at_ms: Date.now() });
export const calls = (id, name, args) => reply({ type: "function_call", name, arguments: JSON.stringify(args), call_id: id });
export const answers = (id, output) => reply({ type: "function_call_output", call_id: id, output });
const words = (role, text) => reply({ type: "message", role, content: [{ type: role === "assistant" ? "output_text" : "input_text", text }] });

// ids as Codex makes them, in order of time
export const v7 = (at = Date.now()) => {
  const t = at.toString(16).padStart(12, "0"), r = randomBytes(9).toString("hex");
  return `${t.slice(0, 8)}-${t.slice(8)}-7${r.slice(0, 3)}-8${r.slice(3, 6)}-${r.slice(6)}`;
};

const SHELL = ["C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-Command"];
let total = 0;
const tokens = (input, cached, output) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output,
                                             total_tokens: input + output });
const counted = (used) => event("token_count", { info: { total_token_usage: { total_tokens: total }, last_token_usage: used } });

// Codex today
export const now = {
  begins: (id, { cwd = project, ...more } = {}) => line("session_meta", { session_id: id, id, cwd, cli_version: "0.174.0", source: "cli", ...more }),
  turn: (model = "gpt-5.5", turn_id = v7()) => [event("task_started", { turn_id }), line("turn_context", { turn_id, model })],
  typed: (text) => [words("user", text), item({ type: "UserMessage", id: "u", content: [{ type: "text", text, text_elements: [] }] })],
  says: (text) => [item({ type: "AgentMessage", id: "a", content: [{ type: "Text", text }] }), words("assistant", text)],
  used: (input, cached, output, model = "gpt-5.5") => {
    const used = tokens(input, cached, output);
    total += used.total_tokens;
    return [line("token_usage_record", { response_id: `r${total}`, model, usage: used, thread_token_usage: { total_tokens: total } }), counted(used)];
  },
  // output: what the command printed. code: how it ended
  ran: (id, command, { output, code = 0, cwd = project, status = code ? "failed" : "completed", args = {} }) => [
    calls(id, "exec_command", { cmd: command, ...args }),
    item({ type: "CommandExecution", id, command: [...SHELL, command], cwd: pathToFileURL(cwd).href, source: "unified_exec_startup", status,
           aggregated_output: output, exit_code: code }),
    answers(id, `Chunk ID: 4cd5a8\nWall time: 0.7070 seconds\nProcess exited with code ${code}\nOriginal token count: 16\nOutput:\n${output}`)],
  patched: (id, patch, changes, { output, failed = false }) => [
    reply({ type: "custom_tool_call", call_id: id, name: "apply_patch", input: patch }),
    item({ type: "FileChange", id, changes, status: failed ? "failed" : "completed", stdout: failed ? "" : output, stderr: failed ? output : "" }),
    reply({ type: "custom_tool_call_output", call_id: id, output: `Exit code: ${failed ? 1 : 0}\nWall time: 0 seconds\nOutput:\n${output}` })],
  used_tool: (id, server, tool, args, { text, failed = false }) => [
    reply({ type: "function_call", name: tool, namespace: `mcp__${server}__`, arguments: JSON.stringify(args), call_id: id }),
    item({ type: "McpToolCall", id, server, tool, arguments: args, status: failed ? "failed" : "completed", result: { content: [{ type: "text", text }], isError: failed }, error: null }),
    answers(id, `Wall time: 0.0130 seconds\nOutput:\n${text}`)],
};

// Codex before: events of their own, and of a command only its answer
export const before = {
  begins: (id, { cwd = project, ...more } = {}) => line("session_meta", { id, cwd, cli_version: "0.101.0", source: "cli", ...more }),
  turn: (model = "gpt-5.5", turn_id = v7()) => [event("task_started", { turn_id }), line("turn_context", { turn_id, model })],
  typed: (text) => [words("user", text), event("user_message", { message: text, images: [], local_images: [] })],
  says: (text) => [event("agent_message", { message: text }), words("assistant", text)],
  used: (input, cached, output) => {
    const used = tokens(input, cached, output);
    total += used.total_tokens;
    return [counted(used), counted(used)];                                       // sometimes told twice
  },
  ran: (id, command, { output, code = 0, cwd = project }) => [
    calls(id, "shell", { command: ["bash", "-lc", command], workdir: cwd, timeout_ms: 120_000 }),
    answers(id, JSON.stringify({ output, metadata: { exit_code: code, duration_seconds: 0.7 } }))],
  patched: (id, patch, changes, { output, failed = false }) => [
    reply({ type: "custom_tool_call", call_id: id, name: "apply_patch", input: patch }),
    event("patch_apply_end", { call_id: id, changes, success: !failed, stdout: failed ? "" : output, stderr: failed ? output : "" }),
    reply({ type: "custom_tool_call_output", call_id: id, output: JSON.stringify({ output, metadata: { exit_code: failed ? 1 : 0 } }) })],
  used_tool: (id, server, tool, args, { text, failed = false }) => [
    calls(id, `mcp__${server}__${tool}`, args),
    event("mcp_tool_call_end", { call_id: id, invocation: { server, tool, arguments: args }, result: failed ? { Err: text } : { Ok: { content: [{ type: "text", text }] } } }),
    answers(id, failed ? `tool call error: ${text}` : `Wall time: 0.0130 seconds\nOutput:\n${JSON.stringify([{ type: "text", text }])}`)],
};

export const write = (file, ...lines) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, lines.flat(9).map((l) => JSON.stringify(l) + "\n").join(""));
  return file;
};
// a session's file where Codex keeps it: a folder a day
export const rollout = (home, id, day = "2026/12/11") => path.join(home, "codex", "sessions", day, `rollout-${id}.jsonl`);
