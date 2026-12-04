// Skills in Codex, run the way Codex runs its hooks (a child process, the hook's JSON on stdin, JSON back on stdout)
// against a stand-in Geniffy: a failed shell command gets the fix this project learned for that error beside it
// (secrets removed before the error leaves the computer), a failure hidden behind a pipe too, nothing is said when
// there is nothing to hand over, a fix that was followed by the command passing is counted as helped, and at the
// start of a chat each skill is checked against the code on disk.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { startFake } from "./fake-geniffy.mjs";

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugin", "scripts");

function run(script, { input = {}, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script)], { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err, json: () => JSON.parse(out || "{}") }));
    child.stdin.end(JSON.stringify(input));
  });
}

async function signedIn() {
  const fake = await startFake();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-codex-k-"));
  const env = { ...process.env, GENIFFY_API_URL: fake.base, GENIFFY_PLUGIN_HOME: home, GENIFFY_NO_BROWSER: "1" };
  const access = "gnf_at_test";
  fake.s.access.set(access, { exp: Date.now() + 3600_000, family: "f" });
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({
    access_token: access, refresh_token: "gnf_rt_test", client_id: "c", expires_at: Date.now() + 3600_000,
    scope: "memory:read memory:write" }));
  return { fake, home, env };
}

const CARD = "Skill: Date tests that fail only on CI in the evening: use the project's clock helper\n" +
  "Use it when: date tests pass on a laptop but fail on CI after 18:30 IST\nSteps:\n" +
  "1. Replace new Date() with clock.today() in src/dates.ts\n2. Run TZ=UTC npm test -- dates\n" +
  "How to check: the date tests pass with TZ=UTC";
const DATES = { id: 9, only: "dates.test", card: CARD, review: "live",
                mentions: { files: ["src/dates.ts"], commands: ["TZ=UTC npm test -- dates"], symbols: ["clock.today()"] } };
const ERROR = "FAIL src/dates.test.ts\n  expected 2026-11-30 received 2026-12-01\n" +
              "  at Object.<anonymous> (src/dates.test.ts:12:5)\nkey sk-" + "ant-abcdefghijklmnop1234 in env";

const shop = path.join(os.tmpdir(), "shop");
// What Codex sends a PostToolUse hook for a shell command: the command, and what it printed.
const ran = (fields) => ({ session_id: "s1", turn_id: "u1", cwd: shop, hook_event_name: "PostToolUse", tool_name: "Bash",
                           tool_use_id: "t1", tool_input: { command: "npm test -- dates" }, ...fields });
const failedRun = (extra = {}) => ran({ tool_response: `${ERROR}\nTests: 1 failed, 4 passed, 5 total`, ...extra });

test("a failed shell command gets the fix this project learned for that error, as developer context", async () => {
  const { fake, env } = await signedIn();
  fake.s.skills = [DATES];
  try {
    const r = await run("after-shell.mjs", { input: failedRun(), env });
    assert.equal(r.code, 0, r.err);
    const out = r.json();
    assert.equal(out.hookSpecificOutput.hookEventName, "PostToolUse");
    assert.match(out.hookSpecificOutput.additionalContext, /^Geniffy: this project has a proven fix for an error like this one/);
    assert.match(out.systemMessage, /Geniffy found a proven fix/);
    assert.equal(fake.s.matched[0].project, "shop");
    assert.ok(!fake.s.matched[0].error.includes(`sk-${"ant"}-abcdefghijklmnop1234`), "the secret never leaves the computer");
  } finally { fake.close(); }
});

test("an exit code in the output decides, when there is one", async () => {
  const { fake, env } = await signedIn();
  fake.s.skills = [DATES];
  try {
    const coded = await run("after-shell.mjs", { input: ran({ tool_response: JSON.stringify({ output: "dates.test: expected 2026-11-30", metadata: { exit_code: 1 } }) }), env });
    assert.match(coded.json().hookSpecificOutput.additionalContext, /proven fix/);
    const clean = await run("after-shell.mjs", { input: ran({ tool_use_id: "t2", tool_response: "Tests: 5 passed, 5 total" }), env });
    assert.equal(clean.out, "");
  } finally { fake.close(); }
});

test("nothing is said for passing output, an unrelated error, an older Geniffy or a signed-out Codex", async () => {
  const { fake, home, env } = await signedIn();
  fake.s.skills = [DATES];
  try {
    for (const tool_response of ["Tests: 5 passed, 5 total", "Found 0 errors.", "console.error is used for logs here"]) {
      const r = await run("after-shell.mjs", { input: ran({ tool_response }), env });
      assert.equal(r.out, "", tool_response);
    }
    assert.equal(fake.s.matched.length, 0, "a passing command asks Geniffy nothing");
    const other = await run("after-shell.mjs", { input: ran({ tool_response: "Error: docker: permission denied on the socket" }), env });
    assert.equal(other.out, "");
    fake.s.skills = null;
    assert.equal((await run("after-shell.mjs", { input: failedRun({ tool_use_id: "t3" }), env })).out, "");
    fake.s.skills = [DATES];
    fs.rmSync(path.join(home, "credentials.json"));
    assert.equal((await run("after-shell.mjs", { input: failedRun({ tool_use_id: "t4" }), env })).out, "");
  } finally { fake.close(); }
});

test("the command passing after a fix was handed out is counted as helped", async () => {
  const { fake, env } = await signedIn();
  fake.s.skills = [DATES];
  try {
    await run("after-shell.mjs", { input: failedRun(), env });
    await run("after-shell.mjs", { input: ran({ tool_use_id: "t5", tool_input: { command: "TZ=UTC npm test -- dates" }, tool_response: "Tests: 5 passed" }), env });
    assert.deepEqual(fake.s.outcomes, [{ id: 9, helped: true }]);
  } finally { fake.close(); }
});

test("at the start of a session, a skill whose file is gone is set aside before the briefing", async () => {
  const { fake, env } = await signedIn();
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "shop-"));
  execFileSync("git", ["init", "-q"], { cwd: repo });
  fs.writeFileSync(path.join(repo, "README.md"), "shop\n");
  fake.s.skills = [DATES];
  try {
    const r = await run("session-start.mjs", { input: { session_id: "s1", hook_event_name: "SessionStart", source: "startup", cwd: repo }, env });
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.s.checked.length, 1);
    assert.equal(fake.s.checked[0].ok, false);
    assert.equal(r.json().hookSpecificOutput.hookEventName, "SessionStart");
  } finally { fake.close(); fs.rmSync(repo, { recursive: true, force: true }); }
});
