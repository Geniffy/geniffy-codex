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

In a terminal:

```bash
codex plugin marketplace add Geniffy/geniffy-codex
codex plugin add geniffy@geniffy
```

Then three short steps, with no key to copy:

1. **The memory tools.** Run `codex mcp login geniffy` in the terminal. Your browser opens on Geniffy; choose **Allow**.
2. **The hooks.** Start Codex. It asks you to review the plugin's hooks before they run: trust them there, or later with
   `/hooks` (in the desktop app, Settings, Hooks).
3. **Automatic memory.** Type `geniffy login` in Codex, and choose **Allow** once more.

The hooks run with Node.js 18 or later, so `node` needs to be on your `PATH`. On Windows they work the same with
PowerShell and with Git Bash.

### On a server or in CI

There is no browser there: set `GENIFFY_API_KEY`, with a key from **API keys** in the Geniffy app, and automatic memory
uses it instead of a sign-in. It reaches the memory it was made in: your own, or a team's. Each turn then waits up to
eight seconds for its save, so a machine that is switched off the moment Codex is done has sent it.

Codex runs hooks only once somebody has trusted them, and a script has nobody to ask. On a machine where every plugin is
one you chose, pass `--dangerously-bypass-hook-trust` to `codex exec`. For the memory tools, add the key to
`~/.codex/config.toml`:

```toml
[mcp_servers.geniffy]
url = "https://api.geniffy.com/mcp"
bearer_token_env_var = "GENIFFY_API_KEY"
```

### Your own memory and a team's

When you are in a team on Geniffy, the approval screen of `geniffy login` asks where the sign-in saves: **Personal** or
the team. The folder you typed it in saves there from then on, and so do the other repositories of its owner on this
computer (`github.com/acme`) that never had a place chosen. A repository you open for the first time saves where its
owner's others were chosen to go, else into Personal, and Codex says once where that is. A repository keeps its place,
so a later sign-in never moves it unseen: to move one, type `geniffy login` in it and choose again. `geniffy status`
says where the folder you are in saves, and why.

The memory tools have a sign-in of their own, made by `codex mcp login geniffy`, and reach the place chosen then, from
every folder. To point them at another place, run `codex mcp login geniffy` again and choose it.

This computer keeps one sign-in for each place. When you leave a team, its sign-in ends: Codex says so once, and the
repositories that saved there save nothing until you choose a place for them again. Nothing goes into Personal instead.

### Updating

In a terminal:

```bash
codex plugin marketplace upgrade geniffy
```

Then restart Codex. When an update changes a hook, Codex asks you to review it again, and leaves it out until you do:
open `/hooks` and trust it.

## What it does

| When | What happens |
| --- | --- |
| A session starts | Codex gets a short summary: what lasts about you, what is going on now, and what was said before about this project |
| You send a message | What your memory holds that clearly bears on what you asked comes with it: the memories, rules, skills and lessons, and what was tried before and didn't work. Each thing once a session, and nothing at all when nothing clearly bears on it, which is most messages |
| Codex finishes a turn | The exchange is saved to Geniffy in the background, who said what kept, so your words become facts about you and Codex's do not. A turn you stop and a session you close are saved as well. Your Sessions page in the Geniffy app shows each session: its prompts, every command and edit, what failed, the model and the tokens used, the branch and the commits made, and what it taught |
| A fix works | When a test passes after the change, or you say it works, Geniffy keeps it as a skill: its steps, how to check it, and the line that proved it |
| A fix doesn't work | When a fix is tried and doesn't solve the problem (the command fails, or the same test still fails after it), Geniffy keeps that too: what was tried, why it didn't work and what worked instead. The next session's summary has it |
| A command fails | The skills this project learned for that error are handed to Codex beside it, with what was tried for it before and didn't work, so a problem solved once is not solved again from zero. A failure hidden behind a pipe (`npm test | tail`) counts too |
| Codex is about to run a command that didn't work before | Codex is told first, with why and what worked instead. Nothing is stopped: the command runs as usual if Codex still wants it, and each one is mentioned once a session |
| Codex is about to change a file the project learned about | When a fix that didn't work changed that file, or one of the project's rules names it ("never hand-edit `src/v4.css`"), Codex is told before the edit, once a session. Nothing is stopped |
| The command passes after it | The skill counts as having helped; the same error coming back counts as not, and a fix that fails three times without helping retires |
| Codex works in a worktree | A session in a git worktree, made by Codex or by hand, belongs to the project it was made from: it starts with that project's memory and is saved to it |
| Codex needs more | The memory tools that only read (`search`, `ask`, `fetch`, `profile`, `list_memories`, `briefing`, `skills`, `sessions`, `findings`) run without asking; saving, correcting and forgetting ask first. `sessions` finds what earlier sessions on the project did, and `findings` what Geniffy noticed across them |

In the Geniffy app, **Skills, Review** holds what shows only across sessions: work that repeats, things you keep
correcting, risky actions and costly habits. None of it is handed to Codex until you approve it; with `findings` Codex
can read what waits there, and never decides it. A team that wants a person to approve everything a session teaches
first turns that on there.

Before a session opens, each skill, and each fix that didn't work, is checked against the code on disk, committed or not.
One is set aside, and not handed out, when none of the files and functions it names is there any more; it comes back when
any of them does (you were on another branch), and retires after two weeks without.

What you see is said in the same words in every agent. As a session opens and as you send a message, Codex shows
`Geniffy: retrieving relevant memories` while Geniffy looks. A session opens on what it recalled: `Geniffy: recalled
where things stand, 2 things due and 5 memories`, or `Geniffy: nothing relevant yet` for a project it holds nothing
about. A message something bears on gets `Geniffy: recalled 2 memories`, and as the session's saves teach Geniffy,
`Geniffy: saved 3 memories`. When Geniffy does not answer, `Geniffy: could not reach memory, so nothing was recalled`,
once a session. The next session here opens with the line that closes this one: `Geniffy: your last session here saved
4 memories. Review them:` and the session's page.

Geniffy learns the facts in each exchange and keeps each one with the line it came from and when it was said. A
newer fact replaces an older one, and when nothing supports an answer, Codex is told to say so.

## Commands

Type these in Codex. The plugin answers them itself: they never reach the model and are never saved.

| Command | |
| --- | --- |
| `geniffy login` | Sign in for automatic memory (once per computer). In a team, also choose where this folder saves: Personal or the team |
| `geniffy status` | The add-on's version, whether you're signed in, where this folder saves, whether saving is on, and what was saved last |
| `geniffy pause`, `geniffy resume` | Stop or restart saving. Sessions still start with what Geniffy remembers |
| `geniffy feedback <text>` | Tell the Geniffy team something. Start with `problem:` or `praise:` to say which; you hear back when it ships |
| `geniffy logout` | Sign out on this computer, from every place |

## What stays on your computer

- **Secrets.** API keys, tokens, passwords, connection-string passwords and private keys are removed before anything
  is saved, matched by shape (`sk-…`, `ghp_…`, `AKIA…`, `xoxb-…`) and by name (`password: …`, `DB_PASSWORD=…` and
  more). Of a file that holds secrets (`.env`, a key file) only its name and how many of its lines changed are sent,
  and of a command that prints one (`env`, `cat .env`) never what it printed.
- **Code.** A long code block is cut short (about 1,200 characters are kept): your repository holds your code, and
  the memory holds what was decided. Each edit sends the lines it changed, with a few around them and cut to a size, to
  show on your Sessions page: no model reads them and nothing is learned from them. Set `GENIFFY_EDIT_LINES=off` to send
  only which file changed and by how many lines.
- **Failed commands.** Only the error's first and last lines and the command are sent to find a skill, with secrets
  removed first, and nothing is saved from it.
- **The skill check.** It reads your files and runs `git` on your computer; only which names were missing is sent.
- **Fixes that didn't work.** To warn before one runs again, only each one's number and the commands it ran (secrets
  removed) are kept on your computer; what it says stays in Geniffy and is fetched only when a command matches.
- **Files a fix or a rule names.** To speak before an edit, only the file names and each one's number are kept on your
  computer; what it says is fetched only when Codex is about to change that file.
- **The session's details.** Each save also sends Codex's version, the model, how many tokens each model used (its
  sub-agents' too), the branch, the commit the folder is on, where the repository lives (with any token in its address
  removed) and the commits made since the last save, for your Sessions page. Nothing else from git is sent.
- **Commands.** The Geniffy commands aren't saved.
- **Everything, while paused.** `geniffy pause` stops saving until you resume, and what was said in between is never sent later.
- **The sign-ins themselves**, one for each place, and where each repository saves (its folder, and the owner its
  remote names) live in `~/.geniffy/codex/`, readable only by you. `geniffy logout` ends them at Geniffy and deletes
  them here.

## One memory, in every app

This is the same memory you can connect to Claude Code, Claude.ai, ChatGPT, Cursor and VS Code through the
[Geniffy MCP server](https://github.com/Geniffy/geniffy-mcp). See it, correct it or erase it at
[geniffy.com/app](https://geniffy.com/app).

## Develop

```bash
npm test     # node --test, no dependencies
```

Set `GENIFFY_API_URL` to point the scripts at another Geniffy server, and `GENIFFY_PLUGIN_HOME` to keep their
files somewhere other than `~/.geniffy/codex`. Which files every Geniffy add-on shares, and how to send a change, is in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Report a vulnerability to ops@geniffy.com, not in a public issue. See the
[security policy](https://github.com/Geniffy/.github/blob/main/SECURITY.md).
