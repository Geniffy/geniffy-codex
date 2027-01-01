// 0.8: the person sees the same lines as in every agent (core/labels.mjs): what a session opens with, or that nothing is
// there for the project yet; what a prompt recalled; what the session's saves taught, as it grows; that Geniffy could not
// be reached, once a session; and the line that closes the last session here, with its page, once. Codex shows a hook's
// systemMessage, so they go there; nothing is added for the agent that it does not need. 0.8.1: and, while Geniffy looks,
// a hook's statusMessage.
import assert from "node:assert/strict";
import test from "node:test";
import { NOTHING, RETRIEVING, UNREACHABLE } from "../plugin/scripts/core/labels.mjs";
import { HOOKS, fire, repo, signedIn, tidy } from "./world.mjs";

const PAGE = "https://geniffy.com/app/sessions/77";

// PostToolUse is left out: it runs after every command, and nearly always there is nothing to look up.
test("Codex shows the line while the hooks that recall run, and only those", () => {
  const shown = Object.entries(HOOKS).flatMap(([event, groups]) =>
    groups.flatMap((g) => g.hooks.filter((h) => h.statusMessage).map((h) => [event, h.statusMessage])));
  assert.deepEqual(shown, [["SessionStart", RETRIEVING], ["UserPromptSubmit", RETRIEVING]]);
});

test("a session opens on what it recalled and, once, on what the last session here saved, with its page", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  try {
    fake.s.briefing = { project: "demo-app", briefing: "Where things stand (demo-app):\n- Focus: labels", now: [{ id: 1 }],
                        due: [{ id: 2 }], lessons: [], episodes: [], memories: [{ id: "memory:1" }],
                        last_session: { memories: 3, url: PAGE, about: "Labels in every agent", ended_at: "2026-12-18T22:00:00Z" } };
    let out = await fire(env, "SessionStart", { session_id: "l1" });
    assert.equal(out.systemMessage, "Geniffy: recalled where things stand, 1 thing due and 1 memory\n" +
                 `Geniffy: your last session here saved 3 memories. Review them: ${PAGE}`);
    assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /sessions\/77/, "for the person, not the agent");
    out = await fire(env, "SessionStart", { session_id: "l2" });
    assert.equal(out.systemMessage, "Geniffy: recalled where things stand, 1 thing due and 1 memory", "said once");
    fake.s.briefing = { project: "demo-app", briefing: "", now: [], due: [], lessons: [], episodes: [], memories: [] };
    out = await fire(env, "SessionStart", { session_id: "l3" });
    assert.equal(out.systemMessage, NOTHING);
    assert.match(out.hookSpecificOutput.additionalContext, /holds nothing yet/);
  } finally {
    await tidy(world);
  }
});

test("a Geniffy that does not answer is said once a session, never as an empty memory", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  try {
    fake.s.down = true;
    const out = await fire(env, "SessionStart", { session_id: "d1", cwd: dir });
    assert.equal(out.systemMessage, UNREACHABLE);
    assert.match(out.hookSpecificOutput.additionalContext, /did not answer just now/);
    assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /holds nothing/);
    const ask = (prompt, session) => fire(env, "UserPromptSubmit", { session_id: session, cwd: dir, prompt, transcript_path: "x" });
    assert.deepEqual(await ask("Why do the upload tests fail at sixty seconds", "d1"), {}, "told already as it opened");
    assert.deepEqual(await ask("Why do the upload tests fail at sixty seconds", "d2"), { systemMessage: UNREACHABLE });
    assert.deepEqual(await ask("And what about the download tests then", "d2"), {});
  } finally {
    await tidy(world);
  }
});

test("each prompt says what the session's saves taught since it was last said", async () => {
  const world = await signedIn();
  const { fake, env } = world;
  const { dir } = repo();
  let kept = 0;
  fake.s.turn = (args) => ({ turn: true, briefing: /schema/.test(args.cue) ? "What is known (facts):\n- The fixture is sample.db" : "",
                             lessons: [], attempts: [], memories: /schema/.test(args.cue) ? [{ id: "memory:5" }] : [],
                             ...(kept ? { saved: { memories: kept, url: PAGE } } : {}) });
  const ask = (prompt) => fire(env, "UserPromptSubmit", { session_id: "k1", cwd: dir, prompt, transcript_path: "x" });
  try {
    assert.deepEqual(await ask("Rename the sidebar component to Nav"), {});
    kept = 2;
    assert.deepEqual(await ask("Rename the header component to Top"), { systemMessage: "Geniffy: saved 2 memories" });
    kept = 3;
    const out = await ask("The schema version went up again, why");
    assert.equal(out.systemMessage, "Geniffy: recalled 1 memory\nGeniffy: saved 1 memory");
    assert.match(out.hookSpecificOutput.additionalContext, /The fixture is sample\.db/);
    assert.deepEqual(await ask("Rename the footer component to Bottom"), {}, "nothing new");
  } finally {
    await tidy(world);
  }
});
