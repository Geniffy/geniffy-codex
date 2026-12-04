<p align="center">
  <a href="https://geniffy.com"><img src="https://geniffy.com/brand/geniffy-lockup-ink.png" alt="Geniffy" height="44"></a>
</p>

# Geniffy for Codex

Codex that remembers you and your projects. Each session starts with what Geniffy knows that matters here, and
what you discuss is saved as you go: every fact with the line it came from, and a plain "nothing stored" instead
of a guess.

[![CI](https://github.com/Geniffy/geniffy-codex/actions/workflows/ci.yml/badge.svg)](https://github.com/Geniffy/geniffy-codex/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-docs.geniffy.com-1A1814)](https://docs.geniffy.com/mcp/codex)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

## Install

Add the Geniffy marketplace, then install the plugin from Codex's plugin list:

```bash
codex plugin marketplace add Geniffy/geniffy-codex
```

In Codex, open `/plugins`, choose **Geniffy** and install it. Codex then asks you to sign in to Geniffy for the
memory tools: choose **Allow** in the browser.

For automatic memory, type `geniffy login` in Codex once. Your browser opens on Geniffy; choose **Allow**. The
first time, Codex asks you to review the plugin's hooks: open `/hooks` and trust them. The hooks run with Node.js
18 or later, so `node` needs to be on your `PATH`.

On a server or in CI there is no browser: set `GENIFFY_API_KEY`, with a key from **API keys** in the Geniffy app, and
automatic memory uses it instead of a sign-in. It reaches your own memory.

## What it does

| When | What happens |
| --- | --- |
| A session starts | Codex gets a short summary: what lasts about you, what is going on now, and what was said before about this project |
| You send a message | It is kept on your computer until Codex finishes the turn |
| Codex finishes a turn | The exchange is saved to Geniffy in the background, who said what kept, so your words become facts about you and Codex's do not |
| A fix works | When a test passes after the change, Geniffy keeps it as a skill: its steps, how to check it, and the line that proved it |
| A command fails | The skills this project learned for that error are handed to Codex beside it, so a problem solved once is not solved again from zero. A failure hidden behind a pipe (`npm test | tail`) counts too |
| The command passes after it | The skill counts as having helped; the same error coming back counts as not, and a fix that fails three times without helping retires |
| Codex needs more | The memory tools that only read (`search`, `ask`, `fetch`, `profile`, `list_memories`, `skills`) run without asking; saving, correcting and forgetting ask first |

Before a session opens, each skill is checked against the code on disk. A skill whose file or function is gone is
set aside and never handed out; if it comes back (you were on another branch) the skill does too, and if it is still
gone a day later the skill retires.

Geniffy learns the facts in each exchange and keeps each one with the line it came from and when it was said. A
newer fact replaces an older one, and when nothing supports an answer, Codex is told to say so.

## Commands

Type these in Codex. The plugin answers them itself: they never reach the model and are never saved.

| Command | |
| --- | --- |
| `geniffy login` | Sign in for automatic memory (once per computer) |
| `geniffy status` | Whether you're signed in, whether saving is on, and what was saved last |
| `geniffy pause`, `geniffy resume` | Stop or restart saving. Sessions still start with what Geniffy remembers |
| `geniffy logout` | Sign out on this computer |

## What stays on your computer

- **Secrets.** API keys, tokens, passwords, connection-string passwords and private keys are removed before anything
  is saved, matched by shape (`sk-…`, `ghp_…`, `AKIA…`, `xoxb-…`, `password: …` and more).
- **Code.** Code blocks are left out: your repository holds your code, and the memory holds what was decided.
- **Commands.** The Geniffy commands aren't saved.
- **Everything, while paused.** `geniffy pause` stops saving until you resume.
- **The sign-in itself** lives in `~/.geniffy/codex/`, readable only by you. `geniffy logout` ends it at Geniffy
  and deletes it here.

## One memory, in every app

This is the same memory you can connect to Claude Code, Claude.ai, ChatGPT, Cursor and VS Code through the
[Geniffy MCP server](https://github.com/Geniffy/geniffy-mcp). See it, correct it or erase it at
[geniffy.com/app](https://geniffy.com/app).

## Develop

```bash
npm test     # node --test, no dependencies
```

Set `GENIFFY_API_URL` to point the scripts at another Geniffy server, and `GENIFFY_PLUGIN_HOME` to keep their
files somewhere other than `~/.geniffy/codex`.

## Security

Report a vulnerability to ops@geniffy.com, not in a public issue. See the
[security policy](https://github.com/Geniffy/.github/blob/main/SECURITY.md).
