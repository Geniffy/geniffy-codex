// What the plugin reads in the file Codex keeps of a session: who said what, each call once with what came back, the
// lines an edit changed and the tokens used, from a file Codex writes today and from one it wrote before.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { asTyped, commandEnd, entryOf, metaOf, reader, subagentUse } from "../plugin/scripts/core/transcript.mjs";
import { answers, before, calls, event, item, line, now, reply, rollout, v7, write } from "./world.mjs";

const dir = path.join(os.tmpdir(), "shipments");

// The lines read as a save reads them. cut: a save ended after that many lines, and the next one went on from there.
function read(lines, { cut } = {}) {
  const entries = lines.flat(9).map((l) => entryOf(JSON.stringify(l))).filter(Boolean), messages = [], uses = [];
  let one = reader({ dir });
  entries.forEach((e, i) => {
    if (i === cut) one = reader({ dir, open: JSON.parse(JSON.stringify(one.open())) });
    const r = one.read(e);
    messages.push(...r.messages);
    if (r.use) uses.push(r.use);
  });
  return { messages, uses, info: one.info, open: one.open() };
}
const plain = (messages) => messages.map((m) => [m.role, m.name || "", m.content]);

const PATCH = "*** Begin Patch\n*** Update File: src/db.py\n@@\n-SCHEMA = 3\n+SCHEMA = 4\n*** Add File: notes.md\n+# Notes\n+Two lines.\n*** End Patch";
const CHANGES = { [path.join(dir, "src", "db.py")]: { type: "update", unified_diff: "@@ -1,2 +1,2 @@\n-SCHEMA = 3\n+SCHEMA = 4\n NAME = 1\n", move_path: null },
                  [path.join(dir, "notes.md")]: { type: "add", content: "# Notes\nTwo lines.\n" } };
const DONE = "Success. Updated the following files:\nA notes.md\nM src/db.py\n";

const aTurn = (codex) => [
  codex.begins(v7(), { cwd: dir }), codex.turn(),
  reply({ type: "message", role: "developer", content: [{ type: "input_text", text: "<skills_instructions>…</skills_instructions>" }] }),
  reply({ type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>\n  <cwd>C:\\x</cwd>\n</environment_context>" }] }),
  codex.typed("The tests fail since the new column."),
  reply({ type: "reasoning", summary: [], encrypted_content: "x" }),
  codex.says("Let me look."),
  codex.ran("c1", "pytest -q", { output: "E  SchemaMismatch: fixture at 3\n1 failed\n", code: 1, cwd: path.join(dir, "tests") }),
  codex.used(5000, 3000, 60),
  codex.patched("c2", PATCH, CHANGES, { output: DONE }),
  codex.used_tool("c3", "geniffy", "search", { query: "schema" }, { text: "the memory itself" }),
  codex.used_tool("c4", "linear", "get_issue", { id: 42 }, { text: "Schema day" }),
  codex.used_tool("c5", "linear", "get_issue", { id: 43 }, { text: "No such issue", failed: true }),
  codex.ran("c6", "pytest -q", { output: "4 passed\n", cwd: dir }),
  codex.says("The fixture was at schema 3. It is at 4 now."), codex.used(5200, 5000, 80),
];

for (const [name, codex, tool] of [["as Codex writes it today", now, "exec_command"], ["as it wrote it before", before, "shell"]]) {
  test(`a turn ${name}: what was said, each call once with what came back, and the lines an edit changed`, () => {
    const { messages, uses, info } = read(aTurn(codex));
    assert.deepEqual(plain(messages), [
      ["user", "", "The tests fail since the new column."],
      ["assistant", "", "Let me look."],
      ["tool_call", tool, codex === now ? '{"command":"pytest -q"}' : '{"command":"pytest -q","workdir":"tests"}'],
      ["tool", tool, "Failed: Exit code 1\nE  SchemaMismatch: fixture at 3\n1 failed"],
      ["tool_call", "apply_patch", PATCH], ["tool", "apply_patch", DONE.trim()],
      ["tool_call", "mcp__linear__get_issue", '{"id":42}'], ["tool", "mcp__linear__get_issue", "Schema day"],
      ["tool_call", "mcp__linear__get_issue", '{"id":43}'], ["tool", "mcp__linear__get_issue", codex === now ? "Failed: No such issue" : "Failed: tool call error: No such issue"],
      ["tool_call", tool, '{"command":"pytest -q"}'], ["tool", tool, "4 passed"],
      ["assistant", "", "The fixture was at schema 3. It is at 4 now."]]);
    const edit = messages[4];
    assert.deepEqual(edit.detail.files, [
      { path: "src/db.py", added: 1, removed: 1, hunks: [{ was: "SCHEMA = 3\nNAME = 1", now: "SCHEMA = 4\nNAME = 1" }] },
      { path: "notes.md", added: 2, removed: 0, hunks: [{ was: "", now: "# Notes\nTwo lines.\n" }] }]);
    for (const [i, m] of messages.entries()) {
      assert.ok(m.time, "each line keeps its time");
      if (m.role === "tool_call") assert.equal(m.tool_call_id, messages[i + 1].tool_call_id, "a call and its result carry one id");
    }
    assert.deepEqual([info.version, info.model], [codex === now ? "0.174.0" : "0.101.0", "gpt-5.5"]);
    const each = new Map(uses.map((u) => [u.id, [u.model, u.used]]));
    assert.deepEqual([...each.values()], [["gpt-5.5", { input: 2000, cache_read: 3000, cache_write: 0, output: 60 }],
      ["gpt-5.5", { input: 200, cache_read: 5000, cache_write: 0, output: 80 }]], "an answer's tokens have one id, however often they are told of");
  });
}

test("an edit's lines are in place before its call is sent, though what Codex changed comes after it", () => {
  const { messages } = read([now.begins(v7(), { cwd: dir }), now.patched("p1", PATCH, CHANGES, { output: DONE })]);
  assert.equal(messages[0].detail.files[0].hunks[0].was, "SCHEMA = 3\nNAME = 1", "with the line beside it, as it is in the file");
  // a save that ended between the two says what the patch asked for, and the edit is not told of again
  const apart = read([now.begins(v7(), { cwd: dir }), now.patched("p1", PATCH, CHANGES, { output: DONE })], { cut: 2 });
  assert.equal(apart.messages[0].detail.files[0].hunks[0].was, "SCHEMA = 3");
  assert.deepEqual(plain(apart.messages).slice(1), [["tool", "apply_patch", DONE.trim()]]);
  // one that did not go in
  const failed = read([now.begins(v7(), { cwd: dir }), now.patched("p2", PATCH, CHANGES, { output: "Failed to find expected lines in src/db.py", failed: true })]);
  assert.match(failed.messages[1].content, /^Failed: .*Failed to find expected lines/s);
  // older versions ran it as a command
  const ran = read([before.begins(v7(), { cwd: dir }), before.ran("p3", `apply_patch <<'EOF'\n${PATCH.replace("src/db.py", path.join(dir, "src/db.py"))}\nEOF`, { output: DONE, cwd: dir })]);
  assert.deepEqual([ran.messages[0].name, ran.messages[0].content, ran.messages[0].detail.files[0].path], ["apply_patch", PATCH, "src/db.py"]);
});

// ── commands ────────────────────────────────────────────────────────────────────────────────────────────
const GOING = "Chunk ID: 0\nWall time: 10.0 seconds\nProcess running with session ID 4242\nOriginal token count: 2\nOutput:\nbuilding\n";
const ended = (text, code) => `Chunk ID: 1\nWall time: 2.0 seconds\nProcess exited with code ${code}\nOriginal token count: 2\nOutput:\n${text}\n`;
const commandItem = (id, command, text, code, more = {}) => item({ type: "CommandExecution", id, command: ["/bin/bash", "-lc", command], cwd: "file:///tmp/x",
  source: "unified_exec_startup", status: code === 0 ? "completed" : "failed", aggregated_output: text, exit_code: code, ...more });

test("a command that goes on after its call says how it ended as its result, also when a save came between", () => {
  const story = [now.begins(v7(), { cwd: dir }), calls("b1", "exec_command", { cmd: "make all", yield_time_ms: 10000 }), answers("b1", GOING),
    now.says("It is building."),
    calls("w1", "write_stdin", { session_id: 4242, chars: "", yield_time_ms: 5000 }), answers("w1", GOING),
    calls("w2", "write_stdin", { session_id: 4242, chars: "y\n" }), answers("w2", GOING.replace("building", "Overwrite? y")),
    commandItem("b1", "make all", "building\nOverwrite? y\nmake: *** [all] Error 2\n", 2),
    calls("w3", "write_stdin", { session_id: 4242, chars: "" }), answers("w3", ended("make: *** [all] Error 2", 2)),
    now.says("It stops at the linker.")];
  const expected = [
    ["tool_call", "exec_command", '{"command":"make all"}'], ["tool", "exec_command", "Started in the background.\nbuilding"],
    ["assistant", "", "It is building."],
    ["tool_call", "write_stdin", '{"chars":"y\\n"}'], ["tool", "write_stdin", "Overwrite? y"],
    ["tool", "exec_command", "Failed: Exit code 2\nbuilding\nOverwrite? y\nmake: *** [all] Error 2"],
    ["assistant", "", "It stops at the linker."]];
  for (let cut = 0; cut < story.flat(9).length; cut += 1) {
    const { messages, open } = read(story, { cut });
    assert.deepEqual(plain(messages), expected, `a save after ${cut} lines`);
    assert.equal(messages[5].tool_call_id, "b1");
    assert.deepEqual(open, {}, "nothing is waited for any more");
  }
  assert.deepEqual(read(story, { cut: 4 }).messages[5].detail, { command: "make all" }, "a result whose call went earlier says which command it answers");
  // where the file has no item for it, the last look at it says how it ended
  const before_ = [before.begins(v7(), { cwd: dir }), calls("b1", "exec_command", { cmd: "make all" }), answers("b1", GOING),
    calls("w3", "write_stdin", { session_id: 4242, chars: "" }), answers("w3", ended("done", 0))];
  assert.deepEqual(plain(read(before_).messages).at(-1), ["tool", "exec_command", "done"]);
});

test("declined, stopped, and one that could not start: each says so, once", () => {
  const begins = now.begins(v7(), { cwd: dir });
  const declined = [begins, calls("d1", "exec_command", { cmd: "rm -rf data" }),
    commandItem("d1", "rm -rf data", "", -1, { status: "declined" }),
    answers("d1", 'exec_command failed: CreateProcess { message: "Rejected(\\"rejected by user\\")" }')];
  assert.deepEqual(plain(read(declined).messages).slice(1), [["tool", "exec_command", "The user declined it."]]);
  const stopped = [begins, calls("s1", "exec_command", { cmd: "npm run dev" }), commandItem("s1", "npm run dev", "ready\n", -1),
    answers("s1", "Wall time: 1.4 seconds\naborted by user"), event("turn_aborted", { reason: "interrupted" })];
  assert.deepEqual(plain(read(stopped).messages).slice(1), [["tool", "exec_command", "Stopped before it ended."],
    ["user", "", "[Request interrupted by user]"]]);
  const not = [begins, calls("n1", "exec_command", { cmd: "nope" }), answers("n1", "exec_command failed for `nope`: No such file or directory (os error 2)")];
  assert.match(read(not).messages[1].content, /^Failed: exec_command failed for `nope`: No such file/);
  const replaced = [begins, event("turn_aborted", { reason: "replaced" })];
  assert.deepEqual(read(replaced).messages, [], "a turn another one took over was not stopped by the person");
});

// ── scripts of the model's own, which run commands themselves ───────────────────────────────────────────
test("what a script ran is listed, and the script itself only when it ran nothing or failed", () => {
  const script = (id, code, ...inside) => [reply({ type: "custom_tool_call", call_id: id, name: "exec", input: code }), ...inside];
  const back = (id, text) => reply({ type: "custom_tool_call_output", call_id: id, output: [{ type: "input_text", text }] });
  const begins = now.begins(v7(), { cwd: dir });
  const ranTwo = [begins, script("x1", "const a = await tools.exec_command({cmd:'ls'})", commandItem("exec-1", "ls", "a b\n", 0),
      item({ type: "FileChange", id: "exec-2", changes: CHANGES, status: "completed", stdout: DONE, stderr: "" }),
      item({ type: "McpToolCall", id: "exec-3", server: "geniffy", tool: "search", arguments: {}, status: "completed", result: { content: [] } })),
    back("x1", "Script completed\nWall time 1.2 seconds\nOutput:\na b")];
  const { messages } = read(ranTwo);
  assert.deepEqual(plain(messages).map((m) => m.slice(0, 2)), [["tool_call", "exec_command"], ["tool", "exec_command"], ["tool_call", "apply_patch"], ["tool", "apply_patch"]]);
  assert.equal(messages[2].detail.files[1].path, "notes.md");
  const failed = [begins, script("x2", "throw new Error('no')", commandItem("exec-4", "ls", "a b\n", 0)), back("x2", "Script failed\nWall time 0.1 seconds\nOutput:\nError: no")];
  assert.deepEqual(plain(read(failed).messages).slice(2), [["tool_call", "exec", "throw new Error('no')"], ["tool", "exec", "Failed: Error: no"]]);
  const alone = [begins, script("x3", "return 1 + 1"), back("x3", "Script completed\nWall time 0.1 seconds\nOutput:\n2")];
  assert.deepEqual(plain(read(alone).messages), [["tool_call", "exec", "return 1 + 1"], ["tool", "exec", "2"]]);
  // one that goes on is waited for under its cell's id
  const later = [begins, script("x4", "await sleep(60)"), back("x4", "Script running with cell ID 7\nWall time 10 seconds\nOutput:\n"),
    calls("v1", "wait", { cell_id: "7" }), answers("v1", "Script completed\nWall time 60 seconds\nOutput:\nrested")];
  for (const cut of [undefined, 2, 3, 4]) assert.deepEqual(plain(read(later, { cut }).messages), [["tool_call", "exec", "await sleep(60)"], ["tool", "exec", "rested"]], String(cut));
});

// ── sub-agents ──────────────────────────────────────────────────────────────────────────────────────────
test("a sub-agent's answer is the result of the call that gave it work, in each way Codex tells of it", () => {
  const begins = now.begins(v7(), { cwd: dir }), sealed = "gAAAAAB".padEnd(400, "x");
  const given = [["tool_call", "spawn_agent", '{"task_name":"look"}'], ["tool", "spawn_agent", "Started in the background."]];
  const found = ["tool", "spawn_agent", "The limit is in nginx.conf."];
  const started = [calls("g1", "spawn_agent", { task_name: "look", message: sealed }), answers("g1", '{"task_name":"/root/look"}')];
  const final = reply({ type: "agent_message", author: "/root/look", recipient: "/root", content: [{ type: "input_text",
    text: "Message Type: FINAL_ANSWER\nTask name: /root\nSender: /root/look\nPayload:\nThe limit is in nginx.conf." }] });
  const told = reply({ type: "agent_message", author: "/root/look", recipient: "/root", content: [{ type: "input_text", text: "Message Type: MESSAGE\nSender: /root/look\nPayload:\nStill looking." }] });
  for (const cut of [undefined, 2, 3, 4, 5]) {
    const { messages } = read([begins, started, told, final, final], { cut });
    assert.deepEqual(plain(messages), [...given, found], `the sealed task is left out, the answer said once (${cut})`);
    assert.equal(messages[2].tool_call_id, "g1");
  }
  // older versions: an id, and a note under the person's name or the answer to a wait
  const id = v7(), older = [calls("g2", "spawn_agent", { agent_type: "explorer", message: "Find the upload limit." }), answers("g2", JSON.stringify({ agent_id: id, nickname: "Ada" }))];
  const note = reply({ type: "message", role: "user", content: [{ type: "input_text",
    text: `<subagent_notification>\n${JSON.stringify({ agent_path: id, status: { completed: "The limit is in nginx.conf." } })}\n</subagent_notification>` }] });
  const waited = [calls("w1", "wait_agent", { targets: [id] }), answers("w1", JSON.stringify({ status: { [id]: { completed: "The limit is in nginx.conf." } }, timed_out: false }))];
  for (const end of [note, waited, [waited, note]]) {
    assert.deepEqual(plain(read([begins, older, end]).messages).slice(1), [["tool", "spawn_agent", "Started in the background."], found]);
  }
  assert.match(read([begins, older]).messages[0].content, /Find the upload limit\./, "a task anyone can read is kept");
  const broke = [calls("w2", "wait_agent", { targets: [id] }), answers("w2", JSON.stringify({ status: { [id]: { errored: "out of tokens" } } }))];
  assert.equal(read([begins, older, broke]).messages.at(-1).content, "Failed: out of tokens");
  const refused = [calls("g3", "spawn_agent", { message: "x" }), answers("g3", "collab spawn failed: agent thread limit reached")];
  assert.match(read([begins, refused]).messages.at(-1).content, /^Failed: collab spawn failed/);
});

// ── the person's own words ──────────────────────────────────────────────────────────────────────────────
test("what the person typed and chose is theirs; what the editor and Codex put beside it is not", () => {
  const editor = "# Context from my IDE setup:\n\n## Active file: src/db.py\n\n## My request for Codex:\nWhy is this three?";
  assert.equal(asTyped(editor).trim(), "Why is this three?");
  const begins = now.begins(v7(), { cwd: dir });
  const picture = item({ type: "UserMessage", id: "u", content: [{ type: "text", text: "Like this one?" }, { type: "local_image", path: "C:/Users/me/a.png" }] });
  const asked = [calls("q1", "request_user_input", { questions: [{ id: "where", header: "Where", question: "Which bucket?", options: [{ label: "old" }, { label: "new" }] }] }),
    answers("q1", JSON.stringify({ answers: { where: { answers: ["new", "user_note: the one in Frankfurt"] } } }))];
  const { messages } = read([begins, now.typed(editor), picture, asked]);
  assert.deepEqual(plain(messages).filter(([role]) => role === "user").map((m) => m[2]),
                   ["Why is this three?", "Like this one?\n[image]", "Which bucket? new, the one in Frankfurt"]);
  // the agent's words, without the marks Codex reads out of them
  const marked = "<proposed_plan>\n1. Raise it.\n</proposed_plan>\n<oai-mem-citation>\n<rollout_ids>x</rollout_ids>\n</oai-mem-citation>";
  assert.deepEqual(plain(read([begins, now.says(marked)]).messages), [["assistant", "", "1. Raise it."]]);
});

test("waiting and the memory's own tools are not listed, in any spelling; a search of the web is, without what it found", () => {
  const begins = now.begins(v7(), { cwd: dir });
  const quiet = [calls("m1", "mcp__geniffy__search", { query: "x" }), answers("m1", "the memory itself"),
    calls("m2", "mcp__geniffy_memory__remember", { text: "x" }), answers("m2", "Saved"), calls("l1", "list_agents", {}), answers("l1", "[]")];
  assert.deepEqual(read([begins, quiet]).messages, []);
  const web = reply({ type: "web_search_call", id: "ws1", status: "completed", action: { type: "search", query: "pgvector hnsw", queries: ["pgvector hnsw"] } });
  assert.deepEqual(plain(read([begins, web]).messages), [["tool_call", "web_search", '{"query":"pgvector hnsw","queries":["pgvector hnsw"]}']]);
});

test("a command that prints a secret, and a file that holds one, are never sent, also when a save came between", () => {
  const story = [now.begins(v7(), { cwd: dir }), now.ran("e1", "cat .env", { output: "DB_HOST=10.0.0.7\n", cwd: dir })];
  for (const cut of [undefined, 2]) {
    const { messages } = read(story, { cut });
    assert.equal(messages[1].content, "(not sent: it holds secrets)", String(cut));
  }
});

// ── a session branched off another ──────────────────────────────────────────────────────────────────────
test("a session branched off another saves only its own, however the copy was made", () => {
  const first = v7(Date.now() - 60_000), own = v7(), old = v7(Date.now() - 30_000);
  // older versions put the whole of the first session into the new file, its first line too
  const copied = [before.begins(own, { cwd: dir, forked_from_id: first }), before.begins(first, { cwd: dir }), before.turn("gpt-5.5", old),
    before.typed("The history of the other session"), before.says("Saved from there already."), before.used(50, 0, 50),
    before.turn("gpt-5.5", v7(Date.now() + 5)), before.typed("Now try it the other way."), before.says("Trying it the other way."), before.used(3, 0, 4)];
  const { messages, uses } = read(copied);
  assert.deepEqual(messages.map((m) => m.content), ["Now try it the other way.", "Trying it the other way."]);
  assert.deepEqual([...new Set(uses.map((u) => u.used.input))], [3], "nor are its tokens counted again");
  // without that first line, the copied turns are told by their age
  assert.deepEqual(read(copied.filter((_, i) => i !== 1)).messages.map((m) => m.content), ["Now try it the other way.", "Trying it the other way."]);
  // a turn begun in the very millisecond of its session is the session's own, whichever of the two ids sorts first
  const [low, high] = [v7(Date.now()).slice(0, 15).padEnd(36, "0"), v7(Date.now()).slice(0, 15).padEnd(36, "f")].map((id, _, [a]) => a.slice(0, 13) + id.slice(13));
  for (const [session, turn] of [[low, high], [high, low]]) assert.equal(read([now.begins(session), now.turn("m", turn), now.typed("Hello there.")]).messages.length, 1);
});

// ── the sub-agents' tokens, and how a command ended ─────────────────────────────────────────────────────
test("sub-agents' tokens are found beside the session's file and in later days, each answer once, between two moments", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-rolls-")), self = v7(), one = v7(), two = v7(), other = v7();
  const at = (s) => new Date(Date.now() - s * 1000).toISOString(), timed = (lines, t) => lines.map((l) => ({ ...l, timestamp: t }));
  const under = (parent, id) => ({ session_id: self, parent_thread_id: parent, source: { subagent: { thread_spawn: { parent_thread_id: parent, agent_path: `/root/${id.slice(0, 4)}` } } } });
  try {
    const main = write(rollout(home, self, "2026/12/10"), now.begins(self, { cwd: dir }), now.used(1000, 0, 10));
    write(rollout(home, one, "2026/12/10"), now.begins(one, under(self, one)), timed(now.used(100, 0, 20, "gpt-5.5-mini"), at(50)), timed(now.used(7, 0, 1, "gpt-5.5-mini"), at(10)));
    write(rollout(home, two, "2026/12/11"), before.begins(two, { source: { subagent: { thread_spawn: { parent_thread_id: one } } } }), before.turn("gpt-5.5-mini"), timed(before.used(40, 0, 5), at(9)));
    write(rollout(home, other, "2026/12/11"), now.begins(other), timed(now.used(999, 0, 999), at(9)));
    assert.deepEqual(subagentUse(main, "", at(0)), { "gpt-5.5-mini": { input: 147, output: 26 } }, "its own sub-agents and theirs, nobody else's");
    assert.deepEqual(subagentUse(main, at(30), at(0)), { "gpt-5.5-mini": { input: 47, output: 6 } }, "since the last save");
    assert.deepEqual(subagentUse(path.join(home, "nowhere.jsonl")), {});
    assert.equal(metaOf(main).id, self);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("how a command ended is read from the end of the session's file", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "geniffy-end-"));
  try {
    const file = write(path.join(home, "r.jsonl"), now.begins(v7()), now.ran("k1", "node check.mjs", { output: "it should say hello\n", code: 1 }),
      event("exec_command_end", { call_id: "k2", exit_code: 0, aggregated_output: "1 passed\n" }));
    assert.deepEqual(commandEnd(file, "k1"), { code: 1, text: "it should say hello\n" });
    assert.deepEqual(commandEnd(file, "k2"), { code: 0, text: "1 passed\n" });
    assert.equal(commandEnd(file, "k3"), null);
    assert.equal(commandEnd(path.join(home, "none.jsonl"), "k1"), null);
    assert.equal(commandEnd(file, undefined), null);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("a line of another kind, or cut short, is passed over", () => {
  for (const text of ["", "{", '{"timestamp":"x","type":"world_state","payload":{}}', '{"type":"response_item","payload":null}', '{"type":"event_msg"}']) {
    assert.equal(entryOf(text), null, text);
  }
  assert.ok(entryOf(JSON.stringify(line("event_msg", { type: "token_count", info: null }))), "one without its numbers is read, and says nothing");
  assert.deepEqual(read([line("event_msg", { type: "token_count", info: null })]).uses, []);
});
