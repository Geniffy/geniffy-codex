// What a person installs is whole: the version is the same wherever it is said, the marketplace offers the plugin
// folder, every script a hook runs is there and every script loads, the memory server is Geniffy's own over HTTPS,
// the skill says what it does, and nothing private (a path on someone's computer, a key) is in what ships.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(ROOT, "plugin");
const json = (...p) => JSON.parse(readFileSync(join(ROOT, ...p), "utf8"));
const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : [p];
});

test("the version is the same in the plugin and at the top of the changelog", () => {
  const plugin = json("plugin", ".codex-plugin", "plugin.json");
  const top = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8").match(/^## (\d+\.\d+\.\d+)/m)?.[1];
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(top, plugin.version);
});

test("the marketplace offers the plugin folder, and the plugin's own files are where it says", () => {
  const market = json(".agents", "plugins", "marketplace.json");
  const plugin = json("plugin", ".codex-plugin", "plugin.json");
  assert.equal(market.plugins.length, 1);
  assert.equal(market.plugins[0].name, plugin.name);
  assert.deepEqual(market.plugins[0].source, { source: "local", path: "./plugin" });
  for (const p of [plugin.skills, plugin.mcpServers, plugin.hooks, plugin.interface.logo]) {
    assert.ok(existsSync(join(PLUGIN, p)), `${p} is named but missing`);
  }
});

test("every script a hook runs is there, and every script loads", () => {
  const hooks = readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8");
  const named = new Set([...hooks.matchAll(/'scripts','([a-z-]+\.mjs)'/g)].map((m) => m[1]));
  assert.ok(named.size >= 5, `hooks name ${named.size} scripts`);
  for (const f of named) assert.ok(existsSync(join(PLUGIN, "scripts", f)), `scripts/${f} is named but missing`);
  for (const f of files(join(PLUGIN, "scripts")).filter((x) => x.endsWith(".mjs"))) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    assert.equal(r.status, 0, `${relative(ROOT, f)}: ${r.stderr}`);
  }
});

test("the memory server is Geniffy's own, over HTTPS", () => {
  const { mcpServers } = json("plugin", ".mcp.json");
  assert.deepEqual(Object.values(mcpServers).map((s) => s.url), ["https://api.geniffy.com/mcp"]);
});

test("every skill says what it does", () => {
  const skills = files(join(PLUGIN, "skills")).filter((f) => f.endsWith("SKILL.md"));
  assert.ok(skills.length >= 1);
  for (const f of skills) {
    const head = readFileSync(f, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
    assert.match(head, /^description: \S/m, `${relative(ROOT, f)} has no description`);
  }
});

test("nothing private is in what ships: no path on someone's computer, no key", () => {
  const shipped = [...files(PLUGIN), ...files(join(ROOT, ".agents")), join(ROOT, "README.md"), join(ROOT, "CHANGELOG.md")]
    .filter((f) => !/\.(png|jpg|ico)$/.test(f));
  // a real person's folder; an example's ("/c:/Users/you/app") is fine
  const person = String.raw`(?!(?:you|me|name|user|someone)\b)[a-z][\w.-]*`;
  const private_ = [new RegExp(String.raw`[A-Z]:\\{1,2}Users\\{1,2}${person}`, "i"), new RegExp(`/Users/${person}/`),
    new RegExp(`/home/${person}/`),
    /gnf_(live|test)_[A-Za-z0-9_-]{20,}/, /gme_[A-Za-z0-9]{40,}/, /sk-ant-[A-Za-z0-9_-]{20,}/, /AKIA[0-9A-Z]{16}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
  for (const f of shipped) {
    const text = readFileSync(f, "utf8");
    for (const re of private_) assert.doesNotMatch(text, re, `${relative(ROOT, f)} holds ${re}`);
  }
});
