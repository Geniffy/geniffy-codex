// What the project learned, handed to Codex at the moment it is needed, against a stand-in Geniffy: the fix for an error
// beside the error (secrets out of it before it leaves the computer), however Codex says that a command failed; a warning
// before a command that did not work last time, and before a file a rule names; what a prompt bears on; and at the
// start of a session each skill checked against the code on disk.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fire, now, repo, rollout, signedIn, tidy, v7, write } from "./world.mjs";
import { fileKeys } from "../plugin/scripts/core/moments.mjs";

const CARD = "Skill: When the schema version goes up, rebuild the test fixture\nSteps:\n1. Run python tools/make_fixture.py";
const FIXTURE = { id: 9, review: "live", only: "SchemaMismatch", card: CARD,
                  mentions: { files: [], commands: ["python tools/make_fixture.py"], symbols: [] } };
const LINE = "- Ran python manage.py migrate to fix the failing tests. Why it did not work: it only upgrades data/dev.db.";
const MIGRATE = { id: 21, review: "live", only: "SchemaMismatch", line: LINE,
                  mentions: { files: ["tests/sample.db"], commands: ["python manage.py migrate"], symbols: [] } };
const RULE = { id: 40, kind: "rule", title: "Change the look in calm.css, never in src/v4.css", statement: "Never hand-edit src/v4.css: it is generated.",
               applies_when: "You style the app.", do: "Edit calm.css, then run the build.", dont: "Open src/v4.css and change it by hand.",
               why: "The next build writes it again.", example: "" };
const ERROR = `tests/test_store.py E\nE  app.db.SchemaMismatch: db=3, code=4\nkey ${["sk-", "ant-abcdefghijklmnop1234"].join("")} in env\n4 errors in 0.15s`;

// What Codex sends the hook after a command: the command, and what it printed.
let ids = 0;
const after = (command, tool_response, more = {}) => ["PostToolUse", { turn_id: "t", tool_name: "Bash", tool_use_id: `c${++ids}`,
                                                                       tool_input: { command }, tool_response, ...more }];
const given = (out) => out.hookSpecificOutput?.additionalContext || "";

test("a failed command gets the fix this project learned for that error, and what did not work, however Codex says it failed", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  fake.s.skills = [FIXTURE];
  fake.s.attempts = [MIGRATE];
  try {
    const out = await fire(env, ...after("python -m pytest -q", ERROR));
    assert.equal(out.hookSpecificOutput.hookEventName, "PostToolUse");
    assert.match(given(out), /^Geniffy: this project has a proven fix for an error like this one/);
    assert.ok(given(out).includes(CARD) && given(out).includes(LINE));
    assert.equal(out.systemMessage, "Geniffy: found a proven fix for this error, and what did not work.");
    assert.deepEqual([fake.s.matched[0].project, fake.s.matched[0].tool, fake.s.matched[0].session], ["demo-app", "codex", "s1"]);
    assert.ok(!fake.s.matched[0].error.includes("sk-ant-"), "the secret never leaves the computer");

    // older versions: the output as JSON, with its exit code
    const coded = JSON.stringify({ output: "SchemaMismatch, says the check", metadata: { exit_code: 3 } });
    assert.ok(given(await fire(env, ...after("make check", coded))).includes(CARD));
    // a word that opens its line behind the terminal's colours
    assert.ok(given(await fire(env, ...after("make look | cat", "\u001b[1m\u001b[31mError:\u001b[0m SchemaMismatch"))).includes(CARD));
    assert.match(fake.s.matched.at(-1).error, /^Error: SchemaMismatch\n/);
    // newer ones write how it ended to the session's file, and an output that does not read like a failure is one all the same
    const id = v7(), words = "it wants the one without SchemaMismatch";
    const file = write(rollout(home, id), now.begins(id), now.ran("k1", "node check.mjs", { output: `${words}\n`, code: 1 }),
      now.ran("k2", "node check.mjs", { output: `${words}\n`, code: 0 }), now.ran("k3", "node serve.mjs", { output: "Error: SchemaMismatch\n", code: -1 }));
    const told = (tool_use_id, printed) => fire(env, ...after("node check.mjs", printed, { session_id: id, transcript_path: file, tool_use_id }));
    assert.ok(given(await told("k1", words)).includes(CARD));
    const asked = fake.s.matched.length;
    assert.deepEqual(await told("k2", words), {}, "one that ended well");
    assert.deepEqual(await told("k3", "Error: SchemaMismatch"), {}, "nor one that was stopped");
    assert.equal(fake.s.matched.length, asked);
  } finally {
    await tidy(world);
  }
});

test("nothing is said for output that only speaks of errors, an unrelated error, an older Geniffy or a signed-out Codex", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  fake.s.skills = [FIXTURE];
  try {
    for (const words of ["Tests: 5 passed, 5 total", "Found 0 errors.", "console.error is used for SchemaMismatch here"]) {
      assert.deepEqual(await fire(env, ...after("npm test", words)), {}, words);
    }
    assert.equal(fake.s.matched.length, 0, "a command that passed asks Geniffy nothing");
    assert.deepEqual(await fire(env, ...after("docker ps", "Error: docker: permission denied on the socket")), {});
    fake.s.skills = null;
    assert.deepEqual(await fire(env, ...after("pytest", ERROR)), {});
    fake.s.skills = [FIXTURE];
    fs.rmSync(path.join(home, "credentials.json"));
    assert.deepEqual(await fire(env, ...after("pytest -q", ERROR)), {});
  } finally {
    await tidy(world);
  }
});

test("a fix that was followed by the command passing is counted as helped, and the same error again as not", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  fake.s.skills = [FIXTURE];
  try {
    await fire(env, ...after("python -m pytest -q", ERROR));
    await fire(env, ...after("python tools/make_fixture.py && python -m pytest -q", "5 passed in 0.2s"));
    assert.deepEqual(fake.s.outcomes, [{ id: 9, helped: true }]);
    await fire(env, ...after("python -m pytest -q", ERROR));
    await fire(env, ...after("python -m pytest -q", ERROR));
    assert.deepEqual(fake.s.outcomes, [{ id: 9, helped: true }, { id: 9, helped: false }]);
  } finally {
    await tidy(world);
  }
});

test("before a command that did not work last time, and before a file a rule names, Codex is told once and never stopped", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const { dir } = repo({ "src/v4.css": "a{}", "tests/sample.db": "db", "manage.py": "print(1)\n" });
  fake.s.skills = [FIXTURE];
  fake.s.attempts = [MIGRATE];
  fake.s.rules = [RULE];
  const runs = (command, session_id = "e1") => fire(env, "PreToolUse", { session_id, cwd: dir, tool_name: "Bash", tool_use_id: "b", tool_input: { command } });
  const patches = (file, session_id = "e1") => fire(env, "PreToolUse", { session_id, cwd: dir, tool_name: "apply_patch", tool_use_id: "p",
    tool_input: { command: `*** Begin Patch\n*** Update File: README.md\n@@\n-a\n+b\n*** Update File: ${file}\n@@\n-a{}\n+b{}\n*** End Patch` } });
  try {
    assert.deepEqual(await runs("python manage.py migrate"), {}, "before the session's start has kept what the project learned");
    await fire(env, "SessionStart", { session_id: "e1", cwd: dir });
    const kept = ["known", "attempts"].map((d) => fs.readFileSync(path.join(home, d, `${path.basename(dir)}.json`), "utf8"));
    assert.ok(!/hand-edit|did not work/.test(kept.join()), "ids, commands and file names, never what was learned");
    const warned = await runs("python3 manage.py migrate --noinput 2>&1 | tail -5");
    assert.ok(given(warned).includes(LINE));
    assert.deepEqual([warned.hookSpecificOutput.hookEventName, warned.hookSpecificOutput.permissionDecision, warned.decision], ["PreToolUse", undefined, undefined]);
    assert.deepEqual(await runs("python manage.py migrate"), {}, "once a session");
    for (const command of ["python -m pytest -q", "git status"]) assert.deepEqual(await runs(command, "e2"), {}, command);

    const rule = given(await patches("src/v4.css"));
    assert.ok(rule.startsWith("Geniffy: before you change v4.css"));
    assert.ok(rule.includes("- Rule: Change the look in calm.css, never in src/v4.css. When: You style the app. Do: Edit calm.css, then run the build."));
    assert.deepEqual(await patches("src/v4.css"), {}, "once a session too");
    assert.ok(given(await patches("tests/sample.db")).includes(LINE), "a file an attempt that did not work changed");
    assert.deepEqual(await patches("src/db.py"), {});
  } finally {
    await tidy(world, dir);
  }
});

test("a project opened through a link is the same project, and a file outside it is not in it", () => {
  const { dir } = repo({ "src/v4.css": "a{}" });
  const link = `${dir}-link`;
  fs.symlinkSync(dir, link, "junction");
  const place = (file, cwd) => fileKeys(file, cwd).rel;
  assert.equal(place(path.join(dir, "src", "v4.css"), dir), "src/v4.css");
  assert.equal(place(path.join(link, "src", "v4.css"), link), "src/v4.css");
  assert.equal(place(path.join(link, "src", "v4.css"), dir), "src/v4.css");
  assert.equal(place(path.join(link, "src", "new", "page.tsx"), link), "src/new/page.tsx", "a file that is not there yet");
  assert.equal(place(path.join(os.tmpdir(), "other.css"), link), null);
  fs.unlinkSync(link);
  fs.rmSync(dir, { recursive: true, force: true });
});

const FACT = "- [2026-12-01] The test fixture is tests/fixtures/sample.db, made by tools/make_fixture.py";

test("a prompt gets what bears on it once a session, and nothing when nothing does", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  // a Geniffy with turns: what bears on a prompt about the schema, less what the session was told already
  fake.s.turn = (args) => {
    const bears = /schema/i.test(args.cue);
    const lessons = bears ? [{ id: 9 }].filter((x) => !(args.skip_lessons || []).includes(x.id)) : [];
    const memories = bears ? [{ id: "memory:5" }].filter((x) => !(args.skip_memories || []).includes(x.id)) : [];
    const parts = [lessons.length && `Skills that apply (proven steps):\n${CARD}`,
                   memories.length && `What is known (facts):\n${FACT}`].filter(Boolean);
    return { turn: true, briefing: parts.join("\n"), lessons, attempts: [], memories };
  };
  const type = (prompt, session_id = "p1") => fire(env, "UserPromptSubmit", { session_id, cwd: dir, prompt, transcript_path: path.join(dir, "none.jsonl") });
  try {
    const editor = "# Context from my IDE setup:\n\n## Open tabs: src/db.py\n\n## My request for Codex:\nThe schema version went up again and the tests fail";
    const out = await type(editor);
    assert.equal(out.hookSpecificOutput.hookEventName, "UserPromptSubmit");
    assert.ok(given(out).includes(CARD) && given(out).includes(FACT));
    assert.equal(out.systemMessage, "Geniffy: recalled 2 memories");
    assert.equal(out.decision, undefined, "the prompt goes on exactly as typed");
    const asked = fake.s.turns.at(-1);
    assert.equal(asked.cue, "The schema version went up again and the tests fail", "asked with the person's words alone");
    assert.equal(asked.turn, true);
    assert.equal(asked.tool, "codex");
    // the same again in this session: what it was told is named, and nothing new is said
    assert.deepEqual(await type("The schema version went up again, the tests fail once more"), {});
    assert.deepEqual([fake.s.turns.at(-1).skip_lessons, fake.s.turns.at(-1).skip_memories], [[9], ["memory:5"]]);
    // a prompt about something else is told nothing
    assert.deepEqual(await type("Rename the sidebar component to Nav please", "p2"), {});
  } finally {
    await tidy(world, dir);
  }
});

test("a Geniffy from before turns sends a whole briefing, so a prompt is told nothing from it", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  fake.s.briefing = { briefing: "Where things stand (demo):\n- Goal: ship", now: [], due: [], lessons: [], episodes: [], memories: [] };
  try {
    const out = await fire(env, "UserPromptSubmit", { session_id: "o1", cwd: dir, transcript_path: path.join(dir, "none.jsonl"),
                                                      prompt: "The schema version went up again and the tests fail" });
    assert.deepEqual(out, {});
    assert.equal(fake.s.briefed.at(-1).turn, true);
  } finally {
    await tidy(world, dir);
  }
});

test("at the start of a session, a skill whose code is gone is set aside before the briefing", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  fake.s.skills = [{ ...FIXTURE, mentions: { files: ["src/dates.ts"], commands: [], symbols: ["clock.today()"] } },
                   { ...FIXTURE, id: 10, mentions: { files: ["src/dates.ts", "src/db.py"], commands: [], symbols: [] } }];   // one is there
  try {
    // a computer too busy to look at the code within the hook's few seconds leaves it for the next session's start
    let out;
    for (let i = 0; i < 3 && !fake.s.checked.length; i++) out = await fire(env, "SessionStart", { session_id: "s3", cwd: dir });
    assert.deepEqual(fake.s.checked.map((c) => [c.id, c.ok, c.missing.sort()]), [[9, false, ["clock.today()", "src/dates.ts"]]]);
    assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
  } finally {
    await tidy(world, dir);
  }
});
