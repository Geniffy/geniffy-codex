// Every hook the plugin gives Codex, run the way Codex runs them (the command in hooks/hooks.json, the hook's
// JSON on stdin, PLUGIN_ROOT set) against a stand-in Geniffy: the Geniffy commands typed in Codex, signing in,
// recall at the start of a session, each turn saved with secrets and code left out, pausing, reading only,
// and signing out.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { startFake } from "./fake-geniffy.mjs";

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugin");
const HOOKS = JSON.parse(fs.readFileSync(path.join(PLUGIN, "hooks", "hooks.json"), "utf8")).hooks;
const project = path.join(os.tmpdir(), "demo-app");

// The exact command hooks.json gives Codex for an event, run through the system shell as Codex runs it.
function hook(event, input, env) {
  const command = HOOKS[event][0].hooks[0].command;
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, env: { ...env, PLUGIN_ROOT: PLUGIN }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err, json: () => JSON.parse(out || "{}") }));
    child.stdin.end(JSON.stringify({ session_id: "s1", cwd: project, hook_event_name: event, model: "m", ...input }));
  });
}

async function setup(opts) {
  const fake = await startFake(opts);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-codex-"));
  const env = { ...process.env, GENIFFY_API_URL: fake.base, GENIFFY_PLUGIN_HOME: home, GENIFFY_NO_BROWSER: "1" };
  const creds = () => JSON.parse(fs.readFileSync(path.join(home, "credentials.json"), "utf8"));
  return { fake, home, env, creds };
}

function login(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(PLUGIN, "scripts", "login.mjs")], { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", opened = false;
    child.stdout.on("data", (d) => {
      out += d;
      const m = out.match(/https?:\/\/\S+\/oauth\/authorize\S+/);
      if (m && !opened) {
        opened = true;
        fetch(m[0]).catch(() => {});
      }
    });
    child.on("close", (code) => resolve({ code, out }));
  });
}

async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return check();
}

const turn = async (env, prompt, answer, session = "s1") => {
  const sent = await hook("UserPromptSubmit", { session_id: session, prompt, turn_id: "t1" }, env);
  await hook("Stop", { session_id: session, turn_id: "t1", stop_hook_active: false, last_assistant_message: answer ?? null }, env);
  return sent;
};

test("geniffy commands are answered by the plugin, and never reach the model", async () => {
  const { fake, home, env } = await setup();
  try {
    const blocked = (await hook("UserPromptSubmit", { prompt: "geniffy status" }, env)).json();
    assert.equal(blocked.decision, "block");
    assert.match(blocked.reason, /Not signed in to Geniffy: type "geniffy login" in Codex\./);
    const plain = await hook("UserPromptSubmit", { prompt: "what does geniffy status show?" }, env);
    assert.equal(plain.out, "", "an ordinary prompt goes on exactly as typed");

    const started = (await hook("UserPromptSubmit", { prompt: "geniffy login" }, { ...env, GENIFFY_LOGIN_WAIT_MS: "1500" })).json();
    assert.equal(started.decision, "block");
    assert.match(started.reason, /Opening your browser to sign in to Geniffy/);
    assert.ok(await until(() => [...fake.s.clients.values()].some((c) => c.client_name === "Geniffy for Codex")),
      "the sign-in started, named for Codex on Geniffy's approval screen");
  } finally {
    await new Promise((r) => setTimeout(r, 1700));
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("signing in, recalling, saving each turn, pausing and signing out", async () => {
  const { fake, home, env, creds } = await setup();
  try {
    const first = (await hook("SessionStart", { source: "startup" }, env)).json();
    assert.match(first.hookSpecificOutput.additionalContext, /not signed in/);
    assert.match(first.systemMessage, /type "geniffy login" in Codex/);
    assert.equal((await hook("SessionStart", { source: "startup" }, env)).json().systemMessage, undefined,
      "the reminder shows once a day, not every session");
    await turn(env, "We use pnpm here, never npm.", "Noted.");
    assert.equal(fake.s.remembered.length, 0);

    const signed = await login(env);
    assert.equal(signed.code, 0, signed.out);
    assert.ok(creds().access_token.startsWith("gnf_at_"));

    const ctx = (await hook("SessionStart", { source: "startup" }, env)).json().hookSpecificOutput.additionalContext;
    assert.match(ctx, /Prefers pnpm to npm\./);
    assert.match(ctx, /From earlier work on demo-app:\n- The demo-app API is written in Go\.  \(2026-10-01\)/);
    assert.doesNotMatch(ctx, /Lunch is at one/);

    await turn(env, "We always deploy on Tuesdays. Use key " + "sk-" + "ant-abcdefghijklmnop1234" + " and password: hunter2hunter2",
      "Noted, Tuesday deploys.\n```js\nconsole.log('deploy')\n```\nDone.");
    assert.equal(fake.s.remembered.length, 1);
    const saved = fake.s.remembered[0];
    assert.equal(saved.title, "Codex: demo-app");
    assert.equal(saved.session, "s1", "every turn of a session goes into one note for the session");
    assert.match(saved.messages[0].content, /\[secret removed\].*password: \[secret removed\]/);
    assert.doesNotMatch(JSON.stringify(saved), /sk-ant-|hunter2/);
    assert.equal(saved.messages[1].content, "Noted, Tuesday deploys.\n[code left out]\nDone.");
    assert.equal(fs.readdirSync(path.join(home, "turns")).length, 0, "a saved turn leaves nothing behind");

    await turn(env, "geniffy status");
    await turn(env, "ok", "Okay.");
    assert.equal(fake.s.remembered.length, 1, "commands and empty turns are not saved");

    assert.match((await hook("UserPromptSubmit", { prompt: "geniffy pause" }, env)).json().reason, /paused/);
    await turn(env, "Our staging database is in Pune.", "Got it.");
    assert.equal(fake.s.remembered.length, 1);
    assert.match((await hook("UserPromptSubmit", { prompt: "geniffy status" }, env)).json().reason, /Saving: paused/);
    await hook("UserPromptSubmit", { prompt: "geniffy resume" }, env);
    await turn(env, "Our staging database is in Pune.", "Got it.");
    assert.equal(fake.s.remembered.length, 2);

    const allow = async (tool) => (await hook("PermissionRequest", { tool_name: tool, tool_input: {} }, env)).out;
    assert.deepEqual(JSON.parse(await allow("mcp__geniffy__search")).hookSpecificOutput.decision, { behavior: "allow" });
    assert.equal(await allow("mcp__geniffy__remember"), "", "saving still asks");

    const { refresh_token: refreshToken, client_id: clientId } = creds();
    assert.match((await hook("UserPromptSubmit", { prompt: "geniffy logout" }, env)).json().reason, /Signed out of Geniffy/);
    assert.deepEqual(fake.s.revoked.at(-1), { token: refreshToken, token_type_hint: "refresh_token", client_id: clientId });
    assert.ok(!fs.existsSync(path.join(home, "credentials.json")));
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("reading only never saves", async () => {
  const { fake, home, env } = await setup({ scope: "memory:read" });
  try {
    assert.match((await login(env)).out, /reading only/);
    await turn(env, "Remember that I like tea.", "Noted.");
    assert.equal(fake.s.remembered.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("a Codex rollout is saved whole, only what is new, and the next session is briefed", async () => {
  const { fake, home, env } = await setup();
  try {
    assert.equal((await login(env)).code, 0);
    const rollout = path.join(home, "rollout.jsonl");
    const item = (payload, n) => JSON.stringify({ timestamp: `2026-10-08T22:${String(n).padStart(2, "0")}:00.000Z`,
                                                  type: "response_item", payload }) + "\n";
    fs.writeFileSync(rollout,
      JSON.stringify({ timestamp: "2026-10-08T22:00:00.000Z", type: "session_meta", payload: { id: "s7" } }) + "\n" +
      item({ type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>cwd</environment_context>" }] }, 1) +
      item({ type: "message", role: "user", content: [{ type: "input_text", text: "Why does the upload test fail? Token " + "ghp_" + "a".repeat(36) }] }, 2) +
      item({ type: "reasoning", summary: [], encrypted_content: "x" }, 3) +
      item({ type: "function_call", name: "shell", call_id: "c1", arguments: "{\"command\":[\"npm\",\"test\"]}" }, 4) +
      item({ type: "function_call_output", call_id: "c1", output: JSON.stringify({ output: "FAIL: cut at 60 s", metadata: { exit_code: 1 } }) }, 5) +
      item({ type: "function_call", name: "mcp__geniffy__search", call_id: "c2", arguments: "{}" }, 6) +
      item({ type: "function_call_output", call_id: "c2", output: "the memory itself" }, 7) +
      item({ type: "message", role: "assistant", content: [{ type: "output_text", text: "It is cut at 60 seconds by the server." }] }, 8));
    await hook("Stop", { session_id: "s7", transcript_path: rollout, last_assistant_message: "It is cut at 60 seconds by the server." }, env);
    assert.ok(await until(() => fake.s.remembered.length === 1));
    const saved = fake.s.remembered[0];
    assert.deepEqual(saved.messages.map((m) => [m.role, m.name || ""]), [["user", ""], ["tool_call", "shell"], ["tool", "shell"],
      ["assistant", ""]], "the turn goes whole, Geniffy's own tools and the reasoning left out");
    assert.equal(saved.messages[2].content, "FAIL: cut at 60 s");
    assert.equal(saved.project, "demo-app");
    assert.doesNotMatch(JSON.stringify(saved), /ghp_a|environment_context|the memory itself/);

    fs.appendFileSync(rollout, item({ type: "message", role: "user", content: [{ type: "input_text", text: "Raise the limit to 120 seconds." }] }, 9));
    await hook("Stop", { session_id: "s7", transcript_path: rollout }, env);
    assert.ok(await until(() => fake.s.remembered.length === 2));
    assert.deepEqual(fake.s.remembered[1].messages.map((m) => m.content), ["Raise the limit to 120 seconds."], "only what is new");

    fake.s.briefing = { briefing: "Where things stand (demo-app):\n- Next: raise the limit to 120 s", now: [{}], due: [], episodes: [{}], memories: [] };
    const ctx = (await hook("SessionStart", { source: "startup" }, env)).json().hookSpecificOutput.additionalContext;
    assert.match(ctx, /Where things stand \(demo-app\):\n- Next: raise the limit to 120 s/);
    assert.deepEqual(fake.s.briefed[0], { project: "demo-app", budget_chars: 5000 });
  } finally {
    await fake.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
