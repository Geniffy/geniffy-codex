// A whole session, the way Codex runs it: each turn saved whole by a process of its own when it ends (who said what, each
// call with what came back), secrets removed, only what is new since the last save; and the next session opens with
// Geniffy's briefing. Beside it, for the Sessions page: the lines each edit changed, the tokens, the commits, and whether
// Codex finished.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { before, event, fire, jobs, now, pause, project, repo, rollout, said, settled, signIn, signedIn, tidy, until, v7, write } from "./world.mjs";

const SECRET = ["sk-", "ant-abcdefghijklmnop1234"].join("");
const stateOf = (home) => JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8"));

test("a turn is saved whole with what only Codex sees, and the next one sends only what is new", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const { dir, git } = repo();
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file, cwd: dir };
  try {
    await fire(env, "SessionStart", about);
    fs.writeFileSync(path.join(dir, "src/db.py"), "SCHEMA = 4\n");
    git("commit", "-q", "-am", "Move to schema 4");
    write(file, now.begins(id, { cwd: dir }), now.turn("gpt-5.5"), now.typed(`The tests fail since the new column. My key is ${SECRET}.`),
      now.ran("c1", "pytest -q", { output: "E  SchemaMismatch: fixture at 3\n1 failed\n", code: 1, cwd: dir }), now.used(5000, 3000, 60),
      now.ran("c2", "cat .env", { output: "DB_HOST=10.0.0.7\n", cwd: dir }),
      now.patched("c3", "*** Begin Patch\n*** Update File: src/db.py\n@@\n-SCHEMA = 3\n+SCHEMA = 4\n*** End Patch",
        { [path.join(dir, "src", "db.py")]: { type: "update", unified_diff: "@@ -1 +1 @@\n-SCHEMA = 3\n+SCHEMA = 4\n", move_path: null } },
        { output: "Success. Updated the following files:\nM src/db.py\n" }),
      now.says("The fixture was at schema 3. It is at 4 now."), now.used(5200, 5000, 80));
    await fire(env, "Stop", { ...about, last_assistant_message: "The fixture was at schema 3. It is at 4 now." });

    assert.equal(fake.s.remembered.length, 1);
    const [saved] = fake.s.remembered, name = path.basename(dir);
    assert.deepEqual([saved.title, saved.project, saved.session], [`Codex: ${name}`, name, id]);
    assert.deepEqual(said(saved), ["The tests fail since the new column. My key is [secret removed].", '{"command":"pytest -q"}',
      "Failed: Exit code 1\nE  SchemaMismatch: fixture at 3\n1 failed", '{"command":"cat .env"}', "(not sent: it holds secrets)",
      "*** Begin Patch\n*** Update File: src/db.py\n@@\n-SCHEMA = 3\n+SCHEMA = 4\n*** End Patch", "Success. Updated the following files:\nM src/db.py",
      "The fixture was at schema 3. It is at 4 now."]);
    assert.deepEqual(saved.messages[5].detail, { files: [{ path: "src/db.py", added: 1, removed: 1, hunks: [{ was: "SCHEMA = 3", now: "SCHEMA = 4" }] }] });
    assert.ok(!/10\.0\.0\.7|sk-ant-|s3cr3t/.test(JSON.stringify(saved)), "nothing secret leaves this computer");
    const meta = saved.session_meta;
    assert.match(meta.addon, /^\d+\.\d+\.\d+$/);
    assert.deepEqual([meta.tool, meta.tool_version, meta.model, meta.branch, meta.remote, meta.finished],
                     ["codex", "0.174.0", "gpt-5.5", "fix/fixture", "https://github.com/acme/shipments.git", true]);
    assert.deepEqual(meta.usage, { "gpt-5.5": { input: 2200, cache_read: 8000, output: 140 } });
    assert.deepEqual(meta.commits.map((c) => c.subject), ["Move to schema 4"]);
    assert.equal(meta.head, execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir }).toString().trim());
    assert.deepEqual(jobs(home), [], "a saved turn leaves nothing to do");

    // a word or two waits for the turn after it, and nothing goes twice
    write(file, now.typed("ok"));
    await fire(env, "Stop", about);
    assert.equal(fake.s.remembered.length, 1);
    write(file, now.typed("Now write that rule into the README."), now.says("Written."), now.used(5300, 5200, 10));
    await fire(env, "Stop", about);
    await fire(env, "SessionEnd", about);
    assert.equal(fake.s.remembered.length, 2);
    assert.deepEqual(said(fake.s.remembered[1]), ["ok", "Now write that rule into the README.", "Written."]);
    assert.deepEqual([fake.s.remembered[1].session_meta.usage, fake.s.remembered[1].session_meta.commits],
                     [{ "gpt-5.5": { input: 100, cache_read: 5200, output: 10 } }, undefined], "each token and each commit once");
  } finally {
    await tidy(world, dir);
  }
});

test("a zero byte, half an emoji or a cut through one never stops a save, and a terminal's colours stay out of it", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id);
  try {
    write(file, now.begins(id), now.typed("What does it run on? I wrote \\u0000 in letters."),
      now.ran("c1", "wmic os", { output: "Windows\u0000 11\u0000 \ud83d" }),
      now.ran("c2", "npm test", { output: " 10%\r\u001b[2K 60%\r\u001b[32m✓ 12 passed\u001b[39m\r\n" }),
      now.ran("c3", "npm run party", { output: "!" + "🎉".repeat(3000) }), now.says("Windows 11 🎉"));
    await fire(env, "Stop", { session_id: id, transcript_path: file });
    assert.equal(fake.s.remembered.length, 1, "saved the first time");
    const words = said(fake.s.remembered[0]), party = words[6];
    assert.ok(words[0].endsWith("I wrote \\u0000 in letters."), "what only looks like one stays");
    assert.deepEqual([words[2], words[4], words[7]], ["Windows 11 ", "✓ 12 passed", "Windows 11 🎉"]);
    assert.ok(party.startsWith("!🎉") && Buffer.from(party).toString() === party, "cut between two, not through one");
  } finally {
    await tidy(world);
  }
});

test("a session written by a Codex from before is saved the same way, from where the version before this one stopped", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file };
  try {
    write(file, before.begins(id), before.turn("gpt-5.2"), before.typed("What an older version of the plugin saved already."), before.says("Saved."));
    const lines = fs.readFileSync(file, "utf8").split("\n").length - 1;
    fs.mkdirSync(path.join(home, "cursors"), { recursive: true });
    fs.writeFileSync(path.join(home, "cursors", `${id}.json`), JSON.stringify({ line: lines, at: new Date().toISOString() }));
    write(file, before.typed("Raise the limit to 120 seconds."), before.ran("c1", "npm test", { output: "5 passed", cwd: project }), before.says("Raised."));
    await fire(env, "Stop", about);
    assert.deepEqual(said(fake.s.remembered[0]), ["Raise the limit to 120 seconds.", '{"command":"npm test"}', "5 passed", "Raised."]);
    assert.equal(fake.s.remembered[0].messages[1].name, "shell");
    write(file, before.typed("And write it down."), before.says("Written down."));
    await fire(env, "Stop", about);
    assert.deepEqual(said(fake.s.remembered[1]), ["And write it down.", "Written down."]);
  } finally {
    await tidy(world);
  }
});

test("the next session opens with the briefing for its project, and no skill kept to another tool is asked for", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  try {
    fake.s.briefing = { project: "demo-app", briefing: "Where things stand (demo-app):\n- Next: raise the limit to 120 s", now: [{}], due: [], episodes: [{}], memories: [] };
    for (const source of ["startup", "resume", "clear", "compact", "fork"]) {
      const { hookSpecificOutput: out } = await fire(env, "SessionStart", { session_id: "s10", source });
      assert.equal(out.hookEventName, "SessionStart");
      assert.match(out.additionalContext, /^You have this user's Geniffy memory[\s\S]*\n\nWhere things stand \(demo-app\):\n- Next: raise the limit to 120 s$/);
    }
    assert.deepEqual(fake.s.briefed[0], { project: "demo-app", budget_chars: 7000, tool: "codex", session: "s10" });
  } finally {
    await tidy(world);
  }
});

test("the hook is done at once; the save goes on behind it, and two that end close together send nothing twice", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file };
  try {
    fake.s.slowMs = 1500;
    write(file, now.begins(id), now.turn(), now.typed("Which port does the test database use?"));
    const began = performance.now();
    await Promise.all([1, 2].map(() => fire(env, "Stop", { ...about, last_assistant_message: "It uses port 5600,\nas the script says." }, { wait: false })));
    assert.ok(performance.now() - began < 1500, "it never waits for Geniffy");
    write(file, now.says("It uses port 5600,\nas the script says."));               // written a moment after the hook
    await settled(home);
    assert.deepEqual(fake.s.remembered.flatMap(said), ["Which port does the test database use?", "It uses port 5600,\nas the script says."]);
  } finally {
    await tidy(world);
  }
});

test("what happens while paused is never sent, and a save that fails goes when the next session starts", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file };
  const paused = (is) => fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({ paused: is }));
  const live = (lines) => lines.map((l) => ({ ...l, timestamp: new Date().toISOString() }));
  try {
    paused(true);
    write(file, now.begins(id), now.turn(), live(now.typed("Our staging database is in Frankfurt.")));
    await fire(env, "Stop", about);
    write(file, live(now.says("Noted: the staging database is in Frankfurt.")));       // after the hook: still from the pause
    paused(false);
    fake.s.refuseAfter = 0;
    write(file, now.typed("The release goes out on Friday."), now.says("Noted, Friday."));
    await fire(env, "Stop", about);
    assert.equal(fake.s.remembered.length, 0);
    assert.deepEqual(jobs(home).map((j) => Boolean(j.job.failed)), [true], "it waits on this computer");
    assert.match(stateOf(home).last_error, /HTTP 503/);
    fake.s.refuseAfter = null;
    await fire(env, "SessionStart", { session_id: "next" });
    assert.ok(await until(() => !jobs(home).length));
    assert.deepEqual(fake.s.remembered.map((r) => [r.session, ...said(r)]), [[id, "The release goes out on Friday.", "Noted, Friday."]]);

    // signed out in the middle: nothing of it goes later either
    fs.rmSync(path.join(home, "credentials.json"));
    write(file, live(now.typed("Nobody should hear this one.")));
    await fire(env, "Stop", about);
    signIn(fake, home);
    write(file, now.typed("Signed in again, so this one goes."), now.says("It does."));
    await fire(env, "Stop", about);
    assert.deepEqual(said(fake.s.remembered[1]), ["Signed in again, so this one goes.", "It does."]);
  } finally {
    await tidy(world);
  }
});

test("a turn typed while paused stays out as a whole: saving came back on in the middle of it, or no hook ran", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const { dir, git } = repo();
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file, cwd: dir };
  const live = (...lines) => write(file, lines.flat().map((l) => ({ ...l, timestamp: new Date().toISOString() })));   // as it happens
  const elsewhere = async (prompt) => {             // the same computer, another window
    await pause(30);
    const { reason } = await fire(env, "UserPromptSubmit", { session_id: "another-window", prompt });
    await pause(30);
    return reason;
  };
  try {
    await fire(env, "SessionStart", about);
    live(now.begins(id, { cwd: dir }), now.turn(), now.typed("The invoices go out on the 3rd."), now.says("Noted, the 3rd."));
    await fire(env, "Stop", about);
    assert.equal(fake.s.remembered.length, 1);

    assert.match(await elsewhere("geniffy pause"), /paused/);
    live(now.turn(), now.typed("Between us: two people leave in March."));
    fs.writeFileSync(path.join(dir, "src/db.py"), "SCHEMA = 5\n");
    git("commit", "-q", "-am", "Take two names off the rota");
    assert.match(await elsewhere("geniffy resume"), /back on/);
    live(now.says("Understood: two people leave in March."));
    await fire(env, "Stop", about);
    assert.equal(fake.s.remembered.length, 1, "nothing of that turn goes, its answer neither");

    await pause(1100);                               // git keeps whole seconds
    fs.writeFileSync(path.join(dir, "src/db.py"), "SCHEMA = 6\n");
    git("commit", "-q", "-am", "Write the README");
    live(now.turn(), now.typed("Now the README."), now.says("Written."));
    await fire(env, "Stop", about);
    assert.deepEqual(said(fake.s.remembered[1]), ["Now the README.", "Written."]);
    assert.deepEqual(fake.s.remembered[1].session_meta.commits.map((c) => c.subject), ["Write the README"]);

    await elsewhere("geniffy pause");
    live(now.turn(), now.typed("The letter from the bank came."), now.says("Noted."));   // and the window is closed: no hook
    await elsewhere("geniffy resume");
    live(now.turn(), now.typed("Back to the tests."), now.says("They pass."));
    await fire(env, "Stop", about);
    assert.deepEqual(said(fake.s.remembered[2]), ["Back to the tests.", "They pass."]);
    assert.ok(!/two people|rota|bank/.test(JSON.stringify(fake.s.remembered)), "nothing from a pause was ever sent");

    await elsewhere("geniffy resume");               // typed when saving was on: nothing is left out for it
    live(now.turn(), now.typed("And the changelog."));
    await elsewhere("geniffy resume");
    live(now.says("Done."));
    await fire(env, "Stop", about);
    assert.deepEqual(said(fake.s.remembered[3]), ["And the changelog.", "Done."]);
  } finally {
    await tidy(world, dir);
  }
});

test("a pause made in the Geniffy app holds here too: what it refused is not sent later", async () => {
  for (const [how, kept] of [["refused", true], ["told", true], ["refused", false]]) {      // kept: Codex has a file of it
    const world = await signedIn();
    const { fake, home, env } = world;
    const { dir, git } = repo();
    const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: kept ? file : null, cwd: dir };
    const live = (...lines) => write(file, lines.flat().map((l) => ({ ...l, timestamp: new Date().toISOString() })));
    const turn = async (words, answer, commit) => {
      if (kept) live(now.turn(), now.typed(words));
      else await fire(env, "UserPromptSubmit", { ...about, prompt: words });
      if (commit) {
        fs.writeFileSync(path.join(dir, "src/db.py"), `NAME = "${commit}"\n`);
        git("commit", "-q", "-am", commit);
      }
      if (kept) live(now.says(answer));
      await fire(env, "Stop", { ...about, last_assistant_message: answer });
    };
    try {
      if (kept) live(now.begins(id, { cwd: dir }));
      await turn("The invoices go out on the 3rd.", "Noted, the 3rd.");
      fake.s.paused = how;
      await turn("Between us: two people leave in March.", "Understood, in March.", "Take two names off the rota");
      assert.deepEqual(jobs(home), [], "nothing waits to be sent again");
      assert.match(stateOf(home).last_error, /Saving is paused in Geniffy/);
      fake.s.paused = null;
      await pause(1100);                             // git keeps whole seconds
      await fire(env, "SessionStart", { session_id: "next" });
      await turn("Now the README.", "Written.", "Write the README");
      assert.deepEqual(fake.s.remembered.map(said), [["The invoices go out on the 3rd.", "Noted, the 3rd."], ["Now the README.", "Written."]]);
      assert.deepEqual(fake.s.remembered[1].session_meta.commits.map((c) => c.subject), ["Write the README"]);
      assert.equal(stateOf(home).last_error, null);
    } finally {
      await tidy(world, dir);
    }
  }
});

test("a turn the person stops is saved and reads as stopped, and closing Codex saves what there is", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file };
  try {
    write(file, now.begins(id), now.turn(), now.typed("Move the uploads to the new bucket."), now.says("Moving them."), event("turn_aborted", { reason: "interrupted" }));
    await fire(env, "Interrupt", about);
    assert.deepEqual(said(fake.s.remembered[0]), ["Move the uploads to the new bucket.", "Moving them.", "[Request interrupted by user]"]);
    assert.equal(fake.s.remembered[0].session_meta.finished, undefined);
    write(file, now.turn(), now.typed("Draft the letter to the bank."));
    await fire(env, "SessionEnd", about);
    assert.deepEqual(said(fake.s.remembered[1]), ["Draft the letter to the bank."]);
    assert.equal(fake.s.remembered[1].session_meta.finished, undefined, "Codex was closed in the middle of it");
  } finally {
    await tidy(world);
  }
});

test("on a server the end of a turn waits for its save, and the end of the session no longer than Codex lets it", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id), about = { session_id: id, transcript_path: file };
  try {
    fake.s.key = `gnf_live_${"k".repeat(43)}`;
    fake.s.slowMs = 600;
    const ci = { ...env, GENIFFY_API_KEY: fake.s.key };
    write(file, now.begins(id), now.turn(), now.typed("Check the nightly build and say what broke."), now.says("Nothing broke."));
    await fire(ci, "Stop", about, { wait: false });
    assert.equal(fake.s.remembered.length, 1, "saved by the time the hook is done");
    fake.s.slowMs = 5000;
    write(file, now.typed("And the one before it?"), now.says("That one was fine as well."));
    const began = performance.now();
    await fire(ci, "SessionEnd", about, { wait: false });
    assert.ok(performance.now() - began < 3000, "Codex gives it three seconds");
    await settled(home);
    assert.equal(fake.s.remembered.length, 2, "and the save goes on behind it");
  } finally {
    await tidy(world);
  }
});

test("a session Codex keeps no file of is saved from what was typed and Codex's last words", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  try {
    assert.deepEqual(await fire(env, "UserPromptSubmit", { prompt: "We always deploy on Tuesdays." }), {});
    await fire(env, "UserPromptSubmit", { prompt: `The password is ${SECRET}` });
    await fire(env, "Stop", { last_assistant_message: "Noted, Tuesday deploys." });
    assert.deepEqual(fake.s.remembered.map((r) => [r.session, r.project, ...said(r)]),
      [["s1", "demo-app", "We always deploy on Tuesdays.\n\nThe password is [secret removed]", "Noted, Tuesday deploys."]]);
    await fire(env, "SessionEnd");
    assert.equal(fake.s.remembered.length, 1, "once");
    // with a file, what was typed is read there, and nothing of it is kept aside
    await fire(env, "UserPromptSubmit", { prompt: "This one is in the session's file.", transcript_path: rollout(home, "x") });
    assert.deepEqual(fs.readdirSync(path.join(home, "turns")), []);
  } finally {
    await tidy(world);
  }
});

test("the end of a sub-agent's own turn saves nothing: what it found comes back to the session that asked", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const id = v7(), file = rollout(home, id);
  try {
    write(file, now.begins(id, { source: { subagent: { thread_spawn: { parent_thread_id: v7(), agent_path: "/root/look" } } } }),
      now.typed("Find the upload limit for me."), now.says("It is in nginx.conf."));
    await fire(env, "Stop", { session_id: id, transcript_path: file });
    assert.equal(fake.s.remembered.length, 0);
    assert.deepEqual(jobs(home), []);
  } finally {
    await tidy(world);
  }
});

test("a worktree is its repository's project, and GENIFFY_EDIT_LINES=off keeps an edit's lines here", async () => {
  const world = await signedIn();
  const { fake, home, env } = world;
  const { dir, git } = repo();
  const tree = path.join(os.tmpdir(), `fox-${path.basename(dir)}`), id = v7(), file = rollout(home, id);
  try {
    git("worktree", "add", "-q", "-b", "fox", tree);
    write(file, now.begins(id, { cwd: tree }), now.turn(), now.typed("Which branch am I on here?"),
      now.patched("p1", "*** Begin Patch\n*** Add File: a.txt\n+mine alone\n*** End Patch", { [path.join(tree, "a.txt")]: { type: "add", content: "mine alone\n" } },
        { output: "Success. Updated the following files:\nA a.txt\n" }), now.says("On fox, in a worktree."));
    await fire({ ...env, GENIFFY_EDIT_LINES: "off" }, "Stop", { session_id: id, transcript_path: file, cwd: tree });
    const [saved] = fake.s.remembered;
    assert.deepEqual([saved.project, saved.session_meta.branch], [path.basename(dir), "fox"]);
    assert.deepEqual(saved.messages[1].detail.files, [{ path: "a.txt", added: 1, removed: 0, hunks: [] }]);
    assert.ok(!JSON.stringify(saved).includes("mine alone"));
  } finally {
    await tidy(world, dir, tree);
  }
});
