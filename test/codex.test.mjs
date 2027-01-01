// The Geniffy commands typed in Codex, and the sign-in behind them, run the way Codex runs its hooks against a stand-in
// Geniffy: signing in with the browser, pausing, reading only, saying no, and signing out. And hooks.json itself: every
// version of Codex must be able to read it, and each event runs its own script.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { HOOKS, PLUGIN, fire, pause, script, setup, signedIn, tidy, until } from "./world.mjs";

// Signs in as a person would: login prints the address, the "browser" follows it, Geniffy answers the listener on
// 127.0.0.1, and login exchanges the code.
async function login(env) {
  let opened = false;
  return script("login.mjs", {
    env,
    onStdout: (out) => {
      const m = out.match(/https?:\/\/\S+\/oauth\/authorize\S+/);
      if (m && !opened) {
        opened = true;
        fetch(m[0]).catch(() => {});
      }
    },
  });
}
const type = (env, prompt) => fire(env, "UserPromptSubmit", { prompt });
const turn = async (env, prompt, answer) => {
  await type(env, prompt);
  await fire(env, "Stop", { last_assistant_message: answer });
};

test("geniffy commands are answered by the plugin, and never reach the model", async () => {
  const world = await setup();
  const { fake, env } = world;
  try {
    for (const typed of ["geniffy status", "/geniffy-status", "Geniffy: status", "# Context from my IDE setup:\n\n## My request for Codex:\ngeniffy status\n"]) {
      const blocked = await type(env, typed);
      assert.equal(blocked.decision, "block", typed);
      assert.match(blocked.reason, /Not signed in to Geniffy: type "geniffy login" in Codex\./);
    }
    assert.deepEqual(await type(env, "what does geniffy status show?"), {}, "an ordinary prompt goes on exactly as typed");

    const started = await type({ ...env, GENIFFY_LOGIN_WAIT_MS: "1500" }, "geniffy login");
    assert.equal(started.decision, "block");
    assert.match(started.reason, /Opening your browser to sign in to Geniffy/);
    assert.ok(await until(() => [...fake.s.clients.values()].some((c) => c.client_name === "Geniffy for Codex")),
      "the sign-in started, named for Codex on Geniffy's approval screen");
  } finally {
    await pause(1700); // the sign-in gives up waiting for a browser
    await tidy(world);
  }
});

test("signing in, what a session starts with, pausing and signing out", async () => {
  const world = await setup();
  const { fake, home, env } = world;
  const creds = () => JSON.parse(fs.readFileSync(path.join(home, "credentials.json"), "utf8"));
  try {
    const first = await fire(env, "SessionStart");
    assert.match(first.hookSpecificOutput.additionalContext, /not signed in/);
    assert.match(first.systemMessage, /type "geniffy login" in Codex/);
    assert.equal((await fire(env, "SessionStart")).systemMessage, undefined, "the reminder shows once a day, not every session");
    await turn(env, "We use pnpm here, never npm.", "Noted.");
    assert.equal(fake.s.remembered.length, 0);

    const signed = await login(env);
    assert.equal(signed.code, 0, signed.out);
    assert.ok(creds().access_token.startsWith("gnf_at_"));
    if (process.platform !== "win32") assert.equal(fs.statSync(path.join(home, "credentials.json")).mode & 0o777, 0o600);

    // from a Geniffy without the briefing: the person and this project, and nothing from elsewhere
    const { additionalContext: start } = (await fire(env, "SessionStart")).hookSpecificOutput;
    assert.match(start, /Prefers pnpm to npm\./);
    assert.match(start, /From earlier work on demo-app:\n- The demo-app API is written in Go\.  \(2026-10-01\)/);
    assert.doesNotMatch(start, /Lunch is at one/);

    await turn(env, "We always deploy on Tuesdays.", "Noted, Tuesday deploys.");
    assert.equal(fake.s.remembered.length, 1);
    assert.match((await type(env, "geniffy pause")).reason, /paused/);
    await turn(env, "Our staging database is in Pune.", "Got it.");
    assert.equal(fake.s.remembered.length, 1);
    const status = (await type(env, "geniffy status")).reason;
    assert.match(status, /Signed in to Geniffy since \d{4}-\d{2}-\d{2}, reading and saving\.\nSaving: paused/);
    assert.match(status, /Last saved: .* from demo-app\./);
    await type(env, "geniffy resume");
    await turn(env, "The release goes out on Friday.", "Got it.");
    assert.equal(fake.s.remembered.length, 2);

    const { refresh_token: refreshToken, client_id: clientId } = creds();
    assert.match((await type(env, "geniffy logout")).reason, /Signed out of Geniffy/);
    assert.deepEqual(fake.s.revoked.at(-1), { token: refreshToken, token_type_hint: "refresh_token", client_id: clientId });
    assert.ok(!fs.existsSync(path.join(home, "credentials.json")));
  } finally {
    await tidy(world);
  }
});

test("geniffy feedback goes to the Geniffy team as it was typed, and never to the model or the memory", async () => {
  const world = await setup();
  const { fake, env } = world;
  try {
    const signedOut = await type(env, "geniffy feedback Recall is fast now.");
    assert.equal(signedOut.decision, "block");
    assert.match(signedOut.reason, /Not signed in to Geniffy: type "geniffy login" in Codex\./);
    assert.equal(fake.s.feedback.length, 0);

    assert.equal((await login(env)).code, 0);
    const sent = await type(env, "# Context from my IDE setup:\n\n## My request for Codex:\ngeniffy feedback problem: the briefing named the wrong branch\n");
    assert.equal(sent.decision, "block", "it never reaches the model");
    assert.match(sent.reason, /The Geniffy team reads every message/);
    assert.deepEqual(fake.s.feedback.at(-1), { text: "the briefing named the wrong branch", kind: "problem" });
    assert.equal(fake.s.remembered.length, 0, "nor is it saved as a memory");
  } finally {
    await tidy(world);
  }
});

test("reading only, and saying no", async () => {
  const world = await setup({ scope: "memory:read" });
  const { fake, home, env } = world;
  try {
    assert.match((await login(env)).out, /reading only/);
    await turn(env, "Remember that I like tea.", "Noted.");
    assert.equal(fake.s.remembered.length, 0, "a read-only sign-in never saves");
    assert.ok(!fs.existsSync(path.join(home, "turns")), "nor keeps what was typed");
    fs.rmSync(path.join(home, "credentials.json"));
    fake.s.deny = true;
    const denied = await login(env);
    assert.equal(denied.code, 1);
    assert.match(denied.out, /You chose not to connect/);
  } finally {
    await tidy(world);
  }
});

test("reading memory runs without asking; saving, and another server's tools, still ask", async () => {
  const world = await signedIn();
  const allowed = async (tool_name) => (await fire(world.env, "PermissionRequest", { tool_name, tool_input: {} })).hookSpecificOutput?.decision?.behavior === "allow";
  try {
    for (const tool of ["briefing", "search", "fetch", "ask", "profile", "list_memories", "skills", "sessions", "findings"]) assert.ok(await allowed(`mcp__geniffy__${tool}`), tool);
    for (const tool of ["mcp__geniffy__remember", "mcp__geniffy__forget", "mcp__other__search", "Bash"]) assert.ok(!await allowed(tool), tool);
  } finally {
    await tidy(world);
  }
});

test("hooks.json runs each event's own script, in a form every version of Codex reads", () => {
  const runs = { SessionStart: "session-start", UserPromptSubmit: "prompt", PreToolUse: "pretool", PostToolUse: "after-shell", PermissionRequest: "allow-reads",
                 Stop: "capture", Interrupt: "capture", SessionEnd: "capture" };
  assert.deepEqual(Object.keys(HOOKS), Object.keys(runs));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(PLUGIN, "hooks", "hooks.json"), "utf8"))), ["hooks"], "nothing beside the hooks");
  for (const [event, groups] of Object.entries(HOOKS)) {
    for (const { matcher, hooks: [one, ...more] } of groups) {
      assert.equal(more.length, 0, event);
      assert.equal(one.type, "command");
      assert.ok(!("async" in one), "a hook in the background is cut off when the session ends");
      const name = /'scripts','([\w-]+)\.mjs'\)/.exec(one.command)?.[1];
      assert.equal(name, runs[event]);
      assert.ok(fs.existsSync(path.join(PLUGIN, "scripts", `${name}.mjs`)), event);
      if (matcher) assert.doesNotThrow(() => new RegExp(matcher), event);
    }
  }
  const matches = (event, name) => new RegExp(HOOKS[event][0].matcher).test(name);
  for (const source of ["startup", "resume", "clear", "compact", "fork"]) assert.ok(matches("SessionStart", source), source);
  assert.ok(matches("PreToolUse", "Bash") && matches("PreToolUse", "apply_patch") && !matches("PreToolUse", "mcp__geniffy__search"));
  // Codex gives these two no more than three seconds
  for (const event of ["Interrupt", "SessionEnd"]) assert.ok(HOOKS[event][0].hooks[0].timeout <= 3, event);
});
