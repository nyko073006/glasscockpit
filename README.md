# Glasscockpit

English | [Deutsch](README.de.md)

![Cockpit view with example data](docs/images/cockpit.png)

Glasscockpit runs [Claude Code](https://code.claude.com), [Codex](https://developers.openai.com/codex/cli), Free Claude Code (FCC, macOS only), and custom commands in terminal tabs inside your Obsidian vault. A dashboard shows usage limits, context size, vault status and GitHub search results, either as cards or as a cockpit picture. Its "Today" card puts the points of today's briefing, due reminders from the macOS Reminders app (optional) and your task list into one list; points ticked there are ticked in the rendered briefing too, while the briefing file itself stays unchanged. The photo above uses example data.

Glasscockpit was inspired by the Agentic OS plugin from skaile.de and is an independent rebuild with its own code.

## Features

- **Terminal tabs** for Claude Code, Codex, FCC, custom commands and shells. A shared footer shows measurements and actions for the current chat.
- **Dashboard:** usage limits, context size, today's tokens, the "Today" card, tasks, vault status, briefing, radars and GitHub searches, as cards or as a cockpit picture.
- **Resume handoffs:** open handoff notes show up as "Continue" and start the next session in the right repo.
- **Alerts:** Mark the tab or receive a sound, banner, or Telegram message when Claude or FCC finishes or asks a question. Codex offers the same alerts on macOS after hook approval.
- **Launcher:** skills, agents and slash commands from the command palette, effort for the next session.
- **Terminal comfort and protection:** open and edit paths with Cmd+click (Ctrl+click on Windows), click `/clear`, minimum contrast, IDE bridge, excluded files closed to Claude.

## Requirements

- macOS on Apple Silicon (Intel Macs are untested), or Windows (see "Windows" below).
- Obsidian 1.13 or newer (desktop only).
- Install and sign in to the CLI you want to use: Claude Code (`claude`) or Codex (`codex`). Codex alerts were tested with CLI 0.175.0. Custom commands need their own executable.
- `jq`, for the status line (optional, see "First steps"). FCC requires Claude Code and `uv` on macOS.

## Windows

Windows is supported alongside macOS, with these differences.

- Windows 10 version 1903 (build 18309) or newer, or Windows 11; x64 and ARM64. On an older build the plugin reports the missing version.
- Claude Code 2.1.139 or newer. The hooks for the alert signals use the field `args`, which older versions do not know.
- The binaries: Option B ships them in `native/win32-<arch>/`. With Option A, "Download binaries" downloads them (no `xattr` step on Windows).
- The footer reads Claude context from the matching session file and account limits from `usage.json` when present. The bundled Bash script targets macOS. “Write tokens for the status line” stays disabled on Windows. Codex needs a known conversation ID (UUID) and exactly one matching rollout. Windows has no Codex hook signals or confirmed handoff delivery. FCC is hidden with an explanation in settings.
- No sandbox: Claude Code has none on Windows, so "Also lock shell commands (sandbox)" is locked. Excluded files are blocked by rules only (setting "Lock excluded files for Claude").
- Ctrl instead of Cmd (for example "Open paths with Ctrl+click"); copy with Ctrl+C only works with a selection, otherwise ^C goes to Claude.
- Smart App Control can block the terminal library, because `conpty.node` is unsigned. The plugin then reports a blocked library.
- Shell tabs start `pwsh.exe` (PowerShell 7) if found, otherwise Windows PowerShell. The setting "Shell on Windows" overrides this.
- IDE bridge: if `claude` is the npm shim `claude.cmd`, the bridge cannot match the connection to a tab (no `@` mention from the editor, no question marker for diffs). With `claude.exe` it matches.
- The alert sound plays inside Obsidian (WAV or MP3); an empty field or a Mac path (starting with `/` or `~/`) plays the Windows sound; the banner setting is called "Windows notification".

## Installation

### Start with a new vault

[Download the starter vault (ZIP)](https://github.com/nyko073006/glasscockpit/releases/latest/download/glasscockpit-starter-vault.zip) · German content and plugin language · Obsidian Desktop 1.13 or later on macOS or Windows

1. Unzip the download in a new location. Keep your existing vault separate.
2. In Obsidian, choose “Open folder as vault” and select **Glasscockpit Starter**, the folder containing `Index.md`. Open “Index” if it does not appear automatically.
3. The ZIP includes Glasscockpit and its terminal libraries. Enable community plugins only if you trust the source. Check Settings → Community plugins if Glasscockpit is disabled.
4. Tick the first task in “TASKS”. Press ⌘ P or Ctrl P and choose “Glasscockpit: Dashboard öffnen”. Click “Heute” and expand “Erledigt” to see your completed task.

Try the offline Pausenlotse page, daily notes, project hub, issue log, handoffs and reusable `CLAUDE.md`. Only AI sessions require a configured CLI. Automatic handoffs are off. The plugin can read local Claude data and writes thresholds to your user profile. See [Disclosures](#disclosures). For updates, update the plugin alone. Never unpack the starter over your notes.

### Install Glasscockpit in an existing vault

**Option A: without the ZIP (community plugins or BRAT).**

1. Install the plugin from the community plugins list in Obsidian or with BRAT (repository `nyko073006/glasscockpit`). Both fetch `main.js`, `manifest.json` and `styles.css` only.
2. Enable Glasscockpit under Settings, Community plugins.
3. Open Settings, Glasscockpit, section "Binaries", and press "Download binaries". The plugin downloads the terminal library `node-pty` for your computer once and checks it (see "Network" below). Then start a session.

**Option B: the complete ZIP.**

1. Download the versioned plugin ZIP (`glasscockpit-<version>.zip`) from the GitHub release: [https://github.com/nyko073006/glasscockpit/releases/latest](https://github.com/nyko073006/glasscockpit/releases/latest)
2. Unzip it. You get a folder `glasscockpit` with `main.js`, `manifest.json`, `styles.css` and `native/`.
3. Move the folder to `<your vault>/.obsidian/plugins/`.
4. In Obsidian, open Settings, Community plugins, and enable Glasscockpit.

`native/` holds the terminal library `node-pty` as a compiled binary (Option B ships it, Option A downloads it). On macOS, the plugin removes the quarantine flag from that folder on first start (`xattr`); on Windows there is no such step.

**Where the files come from.** From version 0.3.6 on, the files of each GitHub release carry a GitHub attestation, a provenance record that they were published from this repository. You can check a downloaded file with `gh attestation verify <file> --repo nyko073006/glasscockpit`. The release is built locally, not in GitHub Actions: the attestation says where the files were published from, not how they were built.

## First steps

Open the command palette and choose “New session”, then choose a program and a working folder. To see the dashboard, choose “Open dashboard”.

### Recommended vault structure (optional)

If your repo is at `~/Code/MyApp`, go to Settings → Glasscockpit and enter the parent folder `~/Code` under "Project folder". Then choose "New session" → "Claude Code" → "MyApp". Your `CLAUDE.md` and your `memory/` folder can stay in the repo.

An empty vault is enough to start. If you want to collect tasks and handoffs for several projects, you can set it up like this.

```text
Vault/
├── CLAUDE.md
├── Index.md
├── TASKS.md
├── 00 Context/
├── 01 Inbox/
├── 02 Projects/
│   └── MyApp/
│       ├── MyApp - PMO HUB.md
│       ├── Error log.md
│       └── Handoffs/
├── 03 Areas/
├── 04 Resources/
├── 05 Daily Notes/
├── 06 Archiv/
└── 07 Anhaenge/
```

**Tasks.** Create `TASKS.md` in the vault with Markdown checkboxes such as `- [ ] Test login`, and enter `TASKS.md` under "Task list". Glasscockpit does not import tasks from your repos.

**Handoffs.** Enter `02 Projects` under "Project folder (vault)" and `Handoffs` under "Handoff subfolder". How to continue a session is described under [Handoffs](#handoffs).

**Link a project.** So the next session starts in the right repo, put this block at the very top of `MyApp - PMO HUB.md` and adjust the path.

```yaml
---
repo: ~/Code/MyApp
---
```

### Language and programs

In Settings → Glasscockpit, use “Sprache / Language” to follow Obsidian or choose German or English. Existing vaults keep German on their first upgrade. Reload Obsidian to update the names in the command palette.

Codex appears in “New session” when Glasscockpit finds it in your login shell’s PATH. Add named command lines under “Custom commands”, then choose a default under “Default program”. A custom command opens a regular terminal with file links and image paste. The tab keeps its command line when you rename or remove the template. The next restart runs that line again. On macOS, “FCC (built-in)” appears after successful setup with Claude Code installed. Custom commands named “fcc” or “FCC” remain separate entries.

Use “Additional project folders” to add individual folders outside the project folder. Separate absolute paths with semicolons. `~` stands for your home folder. Existing folders appear once in “New session” even if the project folder is unset. “Hidden folders” applies only to its subfolders. The repo indicator and daily count include Git repositories from the extra list. Listing a folder does not approve it for handoffs.

Useful commands in the English palette:

| Command | What it does |
|---|---|
| “New session” | Choose a program and folder. Claude and FCC offer open handoffs. On macOS, Codex also offers handoffs from approved projects. |
| “New Claude session”, “New Claude session in home folder” | Start Claude in the vault or home folder. |
| “New Codex session” | Choose a folder and start Codex. |
| “New session with a custom command” | Choose one of your saved command lines and a folder. |
| “New shell” | Open a shell tab. |
| “Open dashboard”, “Open cockpit view” | Show the dashboard as cards or as the cockpit picture. |
| “Launch skill”, “Launch agent”, “Insert slash command” | Open the launcher for the most recently active session. |
| “Mention selection to Claude” | Send the selected part of a note as an @ mention through the IDE bridge. |
| “Copy session ID” | Copy the Claude ID or a known Codex ID. |
| “Copy last code block” | Copy the last code block from a Claude response. |
| “Restart session from scratch” | Start a new Claude conversation in this tab and keep the previous one on disk. |

Most vault-related settings start empty. Empty means "not set up", never an error. The matching card or field then shows "off" or "not configured" and the plugin reads nothing for it:

| Setting | Empty means |
|---|---|
| Project folder | "New session" offers no project subfolders. |
| Briefing folder | No briefing card, no automatic `git pull`. |
| Task list | The "Today" card shows "missing" with a button to create the file. The default name is `Cockpit Tasks.md`. |
| Inbox folder, index file, daily notes folder | The vault panel shows "off" for that line. |
| Lint command | No lint button. |
| Radars | No radar lamps. A radar is a name plus the path to a JSON state file you write yourself. |

Telegram, the research searches and the other switches have their own defaults, listed under "Disclosures".

### Terminal footer and help

“Terminal footer” is on by default. Each provider tab shows the model, reasoning effort, context in tokens and percent, reported limits with local reset times, and signals. Hover over a greyed-out item for an explanation. A dash or message indicates missing data. Context older than two minutes is marked as outdated and cannot trigger a warning. A reset removes the old percentage.

| Provider | Where do the values come from? | Signals |
|---|---|---|
| Claude Code | The cockpit status script writes context for each conversation and reported five-hour and weekly limits for the account. | macOS and Windows |
| Codex | The local conversation log (rollout) uniquely matching the UUID supplies the latest input token count, context window size and reported limits. Values stay blank without a match. No context warning. | macOS after hook approval |
| FCC | The current script writes context separately. Limits come only from the FCC server. The verified version supplies no quotas, so the footer says “not reported by the provider”. | macOS as for Claude |

“Clear” inserts `/clear` for Claude and FCC. “New” inserts `/new` for Codex. Press Enter to submit the command. “Handoff” immediately requests a continuation in a fresh chat. Actions apply to the tab you clicked. A pending question or unsent input blocks them. “Check before /clear” can flag gaps in the handoff before either command is inserted.

“?” opens local help without a model request. If you ask “What can I do here?” in chat, the model’s startup instructions point it to the same help file, updated for each session. A chat question goes to the provider like any other input.

### Set up FCC on macOS

FCC is installed separately. The regular `claude` program sends input through a local FCC server to the configured model providers. **NVIDIA may use input sent to NVIDIA for training.** Review fallback providers before starting. They may receive conversation content, files read during the session and handoffs.

1. Go to Settings → Glasscockpit → “FCC server” and select “Set up FCC”. “Continue” checks the installation. If `uv` is missing, use “Copy command” to copy the official installation command from Astral, run it yourself in Terminal and select “Check again”.
2. If FCC is missing, “Install FCC” uses `uv` to install the verified version from the Git repository at commit `276b602ff85522d0fb6560f0db8dd2867fcf0385`. The wizard checks the source and the executables it finds. A mismatch opens a separate conflict step. Review the tools listed by `uv`. “Check again” makes no changes. Glasscockpit never uninstalls anything automatically. If you want to remove the existing installation, you can use “Copy command” and run this command yourself.

   ```sh
   uv tool uninstall free-claude-code
   ```

3. “Start server” uses a running FCC server or starts one for setup. Choose “Open admin page” to open the local FCC page in your browser. Enter your NVIDIA key only there, enable API authentication and save the settings.
4. “Test connection” sends only the fixed prompt “Reply with exactly GLASSCOCKPIT_OK.” through FCC to the model. Only an authenticated reply of exactly `GLASSCOCKPIT_OK` enables FCC for this commit and port. A failed test leaves initial setup incomplete. “Done” releases the server.

| Setting | Effect |
|---|---|
| “FCC port” | Defaults to 8082. Running sessions keep their port. A new port requires another test. |
| “Start the FCC server automatically” | On by default. A server started by Glasscockpit stops after the last tab or wizard closes. A pre-existing FCC server stays running. When off, new tabs need a running server. You can still start one explicitly in the wizard. |
| “IDE bridge for FCC” | Off by default. Together with “IDE bridge for Claude sessions”, this allows selections, open notes and diffs. Turning it off immediately blocks the bridge and closes pending FCC diffs. Direct file access remains possible. |

You can start FCC in any working folder. The vault and your home folder each require separate approval with “Confirm folder”. Only reliably resolved folders are remembered. The footer updates the list of possible recipients across all model tiers and active fallback routes. The tab title shows them when the footer is off. “Unknown destination” requires an additional “Allow once” on every launch.

### Status line

Claude Code can show a status line. This repo ships one that also feeds the usage card, the token counter and the context gauge. It needs `jq`. With Node.js 22.18 or later and a signed-in Claude Code CLI that supports `get_usage`, it also shows reported weekly Fable usage. Depending on your account, you may see the 5-hour limit, Fable, both, or neither. Each has its own reset time. Usage refreshes in the background at most once every five minutes per session. Without the helper, the existing 5-hour display still works.

```sh
npm run deploy:statusline
```

This copies `statusline/statusline-command.sh` to `~/.claude/statusline-command.sh`. It installs `fable-usage.mjs` alongside it and replaces existing copies. Then point Claude Code at it in `~/.claude/settings.json`:

```json
{ "statusLine": { "type": "command", "command": "~/.claude/statusline-command.sh", "refreshInterval": 30 } }
```

Without the script, Claude and FCC get no new context readings and Claude gets no new account limits. Codex still reads its rollout. FCC destinations remain available. An old script may distort Claude’s limits when FCC starts. Glasscockpit warns you at launch. Click “Outdated status script · Update” in the footer and confirm with “Update”. The plugin backs up the existing script and replaces it with the bundled version. The backup retains your custom changes.

### Handoff signal (optional)

A Stop hook shows a coloured banner "Session clearable" after an answer in which Claude reports the session as ready to hand off: a code block whose first line starts with `Handoff:`, or the word "clearable" without "not"/"nicht" before it. The banner only appears once the session has enough context and enough of your own messages. Both thresholds are settings ("Earliest handoff at context (%)", default 10, and "Earliest handoff after messages", default 2). Slash commands do not count as messages. The hook reads the context from the status line; without it only the message threshold applies. It needs `python3`. The banner text is German.

```sh
npm run deploy:hook
```

This copies `hooks/clearable-banner.py` to `~/.claude/hooks/clearable-banner.py`. Then register it in `~/.claude/settings.json`:

```json
{ "hooks": { "Stop": [ { "hooks": [ { "type": "command", "command": "python3 \"$HOME/.claude/hooks/clearable-banner.py\" 2>/dev/null || true", "timeout": 10 } ] } ] } }
```

For Claude to set the signal, add an instruction to your `CLAUDE.md`, for example: "When the session is ready to hand off, end the answer with a code block that starts with `Handoff:`."

`npm run deploy:hook` also copies `hooks/clear-sicherung.py` next to the banner hook. It is a second, optional hook for the end of a session (for example after `/clear`): it looks for the last handoff block in the ending session and writes that session's ID and transcript path into the frontmatter of the handoff file named there (`vorgaenger_session`, `vorgaenger_transkript`), so the next session can find its predecessor. It never blocks and prints nothing. Register it only if you want it:

```json
{ "hooks": { "SessionEnd": [ { "hooks": [ { "type": "command", "command": "python3 \"$HOME/.claude/hooks/clear-sicherung.py\" 2>/dev/null || true" } ] } ] } }
```

## Handoffs

The plugin can continue a project from the handoff note of an earlier session. It is off until you set two paths.

| Setting | Meaning |
|---|---|
| `hubsDir` | Vault folder with one subfolder per project. Empty = off. |
| `handoffsDir` | Folder name inside each project folder that holds its handoff notes. Empty = off. |
| `hubSuffix` | Ending of the project's hub note. Default `" - PMO HUB.md"`. |
| `handoffPrompt` | First message of a continued session. `{datei}` becomes the handoff path, `{auftrag}` the next task. |

A handoff is a Markdown note with this frontmatter:

```yaml
status: offen            # offen = waiting, aufgenommen = taken up
erstellt: 2026-01-05
naechster_auftrag: Short description of the next task
```

The hub note may name the project's repo folder with `repo: ~/path/to/repo`. `~` is your home folder. Without `repo`, or if the folder does not exist, the session starts in the vault and the entry says so.

In the Claude and FCC menus, the newest open handoff per project is listed. The field "New session" on the dashboard shows "N open". The new-session menu lists each one as "Continue" above the normal entries, and Enter without typing picks the top entry. The plugin sets `status: aufgenommen` (and `aufgenommen: <date>`) only once the session is running, so a failed start leaves the handoff open.

### Continue in a fresh chat on macOS

In the handoff settings, allow the absolute path of each main Git repository. Link the project hub to that repository and configure the hub, handoff and daily-note folders. Separate multiple approved projects or additional vault-relative hub folders with semicolons.

Repositories under root folders need no entry of their own. The switch "Handoff for repos under root folders" is on by default: every main Git repository under the project folder, at any depth, is then approved for handoffs. After updating, this applies to everyone who has set a project folder. Add other roots under "Handoff root folders" (absolute paths, separated by semicolons, `~` for your home). The root folder itself, `/`, your home folder and any folder above it never count. Folders without Git, and worktrees whose main repository lies outside, stay blocked unless they are on the list. Turn the switch off to rely on the list alone.

If an approved repository has no hub of its own, the handoff fails until you enter the vault path of a hub note under "Fallback hub for handoffs". The handoff then writes there. The note must end with the hub suffix and must not sit in an excluded folder.

In a Claude Code, Codex or FCC tab, select “Handoff” or ask “Continue this task in a new chat.” You may specify the target program or ask to continue in the main repository. By default the next chat uses the current program and working folder. The source chat stays open. Approve ordinary CLI permission requests when you want to proceed. The handoff records the next task in the project and vault and adds a summary to the daily note. The vault handoff is marked as taken once the new chat acknowledges the initial prompt. If receipt is uncertain, check the target tab before starting another chat.

| Source on macOS | Destinations with the program and handoff channel available | Automatic handoff at high context usage |
|---|---|---|
| Claude Code | Claude Code, Codex, FCC | Yes |
| Codex | Claude Code, Codex, FCC | No |
| FCC | Claude Code, Codex, FCC | Yes |

FCC setup and launch confirmations also apply when FCC is the destination. Switching providers may send the handoff to a different model provider. On Windows, the “Handoff” tooltip explains why delivery is unavailable.

To choose a handoff yourself, open “Glasscockpit: New Codex session” in the command palette or choose “New session” → “Codex”. Then select the vault note or worktree file. Historical worktree handoffs remain available. When several worktrees match, choose the intended directory. Without a recorded next task, the new chat is asked to summarize the file. Automatic transfer and confirmed Codex handoff starts are available on macOS only.

#### Approve the two handoff tools

Claude Code normally asks before running the tools. To allow just these two tools permanently, add these entries to the existing `permissions.allow` list in your Claude Code settings. [Claude Code permissions](https://code.claude.com/docs/en/permissions)

```json
["mcp__glasscockpit_handoff__handoff_begin", "mcp__glasscockpit_handoff__handoff_complete"]
```

Codex asks you to review new or changed hook definitions. Check the hooks added by Glasscockpit before trusting them. In testing, an unchanged, trusted definition carried over to the next tab.

**Optional for a dedicated Codex profile:** If you launch Obsidian with a separate `CODEX_HOME` exclusively for Glasscockpit, add the following rules to that profile’s `config.toml`. The plugin supplies the local MCP transport at launch. A standalone Codex invocation with only these two tables fails because its transport definition is missing. Keep individual approvals in your general Codex profile. [Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)

```toml
[mcp_servers.glasscockpit_handoff.tools.handoff_begin]
approval_mode = "approve"

[mcp_servers.glasscockpit_handoff.tools.handoff_complete]
approval_mode = "approve"
```

### Automatic handoff when the context is full (macOS)

Turn on "Hand off automatically when the context is full" in the Dashboard section of the settings (off by default). When a Claude or FCC session ends a reply at or above the handoff threshold (`contextHandoff`, 175,000 tokens by default), the cockpit sends the handoff text to that session. The same provider then continues the work in a new chat as described above. The new tab opens in the background, so the tab you are looking at stays in front and keeps the keyboard. Once the new chat has confirmed its start, the old tab closes after the set number of minutes (15 by default, empty = never).

The cockpit only triggers when your input line is empty and no question is open. It does not trigger in the first reply of a chat or right after a new chat started with a large handoff. If Claude has already handed off on its own after crossing the threshold, the cockpit does not trigger. If you type in the old tab after the handoff text, it stays open. This needs the cockpit's status line script, which writes the context size. After reloading Obsidian, a pending close is dropped and the old tab stays open. FCC uses its own context file for this check.

## Minimum contrast in the terminal

Claude Code sends some text (for example the question of a choice prompt) as fixed white. In a light Obsidian theme that text is invisible. The setting "Minimum contrast in the terminal" (1 to 21, default 4.5, 1 = off) lifts text that is too pale for the background up to that contrast ratio. It applies at once to open terminals.

## Open paths with Cmd+click

File paths in the terminal open with Cmd+click: absolute, with `~` or relative to the session's start folder, each optionally with `:line` or `:line:column`. While Cmd is held, a path is underlined, but only if it exists as a file. Only Cmd with the left button opens it; Cmd with the middle or right button, or with Ctrl or Alt, does nothing. Files in the vault open as a tab, all others in a window with a small code editor: Cmd+S saves, Esc closes. TypeScript, JavaScript, JSON, Swift, CSS, Python, YAML, SQL, HTML and shell are shown in the theme's code colors; while you type, the window suggests words from the file and keywords of the language (Enter accepts, Esc first closes the list, Ctrl+Space opens it; turn it off with "File viewer: suggestions while typing"). If the file changed since it was opened (for example by Claude), the window asks before overwriting. Text files larger than "File viewer: maximum size (MB)" (default 2) are not shown. Images (png, jpg, jpeg, gif, webp, svg, bmp, ico) appear fitted into the window; zoom works as with text (Cmd+Plus, Cmd+Minus, Cmd+mouse wheel), 100 % shows real pixels with scrolling, Cmd+0 fits the image again, and the title shows size in pixels and file size (for SVG only the file size). Images have their own size limit ("File viewer: maximum image size (MB)", default 20) and a switch ("File viewer: show images"). Other binary files are not shown, but a button opens them (and images) in the default program. Markdown files (.md) are colored by body text, code, commands, headings, links, markers and frontmatter; the text stays raw text, and the colors and the command list are configurable ("File viewer: color Markdown", "File viewer: … color", "File viewer: commands in backticks"). Turn it off with "Open paths with Cmd+click". In shell sessions the start folder still applies after `cd`. The window starts at 90 % of the Obsidian window's width and height (settings "File viewer: start width (%)" and "File viewer: start height (%)", 40 to 100) with the font size from "File viewer: font size (px)" (default 14), and long lines wrap. Cmd+Plus, Cmd+Minus and Cmd+0 (or Cmd+mouse wheel) zoom the text, 50 to 200 %; the shortcuts are intercepted, so Obsidian's own zoom stays untouched. Drag the title bar to move the window, drag an edge or corner to resize it, double-click the title bar to go back to the start size. Nothing is remembered: the next window opens at the start size and 100 % again.

If a relative path is not in the start folder, the cockpit looks for it in the folders Claude has worked in during this session: `cd` targets and the folders of files it read or edited. So when Claude names `src/main.ts:10` from a repo in a vault session, it becomes a link. If several of these folders have the file, for example the repo and a worktree, it opens from the folder Claude worked in most recently; the window title shows the full path. Turn it off with "Also look for relative paths in Claude's folders".

Paths with spaces in the name work too, such as `02 Projects/Report May.pdf`. In quotes (`open "02 Projects/Report May.pdf"`) the whole text between the quotes counts. Without quotes the cockpit extends a word over single spaces (at most 16 words) as long as the folder part exists, and takes the longest path that exists as a file; text after it does not belong to the link. Claude Code wraps long lines at spaces, so such a path may run over up to three lines and stays one link (over four or five lines only the middle ones carry it, beyond that none do). Unquoted relative paths with spaces are only looked up in the session's start folder, not in Claude's folders. Turn it off with "Recognize paths with spaces"; then a path ends at its first space.

## Click /clear

A standalone `/clear` in the terminal of a Claude or FCC session (for example in the closing sentence of an answer or in the hook banner) is a link: it is underlined when you hover it, and a click types `/clear ` into Claude's input line. It does not press Enter, you do that yourself. Selecting text by dragging over it inserts nothing, except in the mode "Fixed input line (fullscreen)": there xterm has no selection, so even a drag inside `/clear` inserts it, while Shift+drag forces the selection and inserts nothing. Shell sessions have no such link. Turn it off with "Insert /clear with a click".

## Banner auto-dismiss

The banner (setting "macOS banner", on Windows "Windows notification") closes itself after "Hide banner after (seconds)" (1 to 60, default 6); on macOS it does not stay in Notification Center. Each session has at most one banner: a new one replaces the old one. Open banners are closed when the plugin is disabled. A click brings the session to the front. If `@electron/remote` is unavailable in Obsidian, the plugin falls back to the window's web notification; then closing is not guaranteed.

## Quiet intermediate results

A chat that starts agents, workflows or background commands ends its answer, and every finished agent wakes it up again to write an intermediate result. Without a filter each of those answers would notify you. With "Do not report interim results while agents are running" (on by default) an answer that ends while something still runs in the background stays silent: no Telegram, no sound, no banner, no mark on the tab. Only the answer after which nothing runs any more is reported. Questions are always reported. The tab shows how many background tasks are running as "⏳ 2" before its title ("Show running background tasks in the tab (⏳)").

The plugin reads this from the Claude transcript: a task counts as running from its start (an agent or workflow started in the background, a Bash command with `run_in_background`, an MCP tool moved to the background, an agent continued with SendMessage) until its completion notice appears. A start without a completion notice stops counting after "Maximum age of a background task (minutes)" (1 to 1440, default 60), so a lost notice cannot silence a session for good. The Monitor tool is not recognised; an answer behind it is reported as before.

## Skip permission prompts

“Skip permission prompts” applies to Claude and FCC and is off by default.

**Warning:** when it is on, new sessions start with `--dangerously-skip-permissions`. Claude then runs commands and edits files without asking you. Turn it on only in folders and vaults where you accept that.

The switch applies to sessions started after you change it. Running sessions keep their mode.

## Codex alerts and resuming sessions

When you first launch Codex from Glasscockpit on macOS, Codex asks you to review the new hooks. Review the individual entries and trust the Glasscockpit hooks if you want alerts for completed turns, approval prompts and questions. Codex remembers your decision for the current hook definitions. You can continue using the terminal tab if you skip hook approval.

With “Resume conversation” on, Glasscockpit resumes a saved Claude, FCC or Codex conversation after you restart Obsidian. Without a saved Codex ID, Codex opens its session picker for that folder, including on Windows. There are no Codex hooks there to report a new UUID after “New”. On macOS, the start hook replaces the UUID after `/new`. The separate “Codex: Skip permission prompts” switch is off by default. Turning it on launches Codex with approvals and sandboxing disabled.

## Excluded files stay closed to Claude

Files and folders listed in Obsidian under Settings → Files and links → Excluded files are blocked for every Claude or FCC session that Glasscockpit starts, whatever folder the session runs in. Claude can neither read nor edit them, including with `cat`. The plugin passes the rules to each session with `--settings`. Your own Claude settings files stay untouched. A grey line at the start of a session says how many entries are blocked.

- "Lock excluded files for Claude" (on by default) turns this off.
- Without the sandbox, shell commands that search a whole folder (`grep -r`, scripts) still read excluded files. "Also lock shell commands (sandbox)" (off by default) runs sessions in Claude's sandbox, which blocks those too, except commands listed in `sandbox.excludedCommands` in your own Claude settings, which keep running outside the sandbox. In the sandbox Claude writes only inside the working folder and the temp folder, and network access needs approval.
- Shell tabs and Claude sessions started outside Glasscockpit are not covered. Changes to the list apply to sessions started afterwards.
- An entry that would need more than 500 single rules is not blocked; the grey line names it.
- With the IDE bridge on, Claude does not get the path or the selection of an excluded note.

## Disclosures

This follows the disclosure rules of the Obsidian developer policies.

**Runs programs.**
- For FCC on macOS, `uv` checks and installs the separate program. Glasscockpit can launch `fcc-server` and asks `fcc-codex` for proxy access.
- `claude`, `codex`, and the custom executables you choose for terminal tabs. Shell tabs use your `$SHELL`. On macOS, the optional Codex hooks use the system Perl to write local signals. On macOS the plugin starts your login shell on load (`$SHELL -i -l -c`) to read `PATH` and `LANG`. FCC setup can repeat this check.
- `git pull --ff-only` in the briefing folder, only if you set one (every 5 minutes by default, while a dashboard is open).
- `git status` in your project folders, for the repo panel. No fetch.
- On macOS: `afplay` for the alert sound, `xattr` for the quarantine flag, `ps` to find the parent process for the IDE bridge, `ioreg` for the idle time (Telegram).
- On macOS, only if "Reminders in “Today” (macOS only)" is on (off by default): `/usr/bin/osascript` with AppleScript for the Reminders app. It reads the ID, name, list and due date of all open reminders in all lists; the "Today" card shows only the due ones from the lists you chose. When you tick a reminder in the card, it marks it as completed, or open again. None of this is sent over the network. The name and ID of each reminder ticked in the cockpit are stored in the plugin's `data.json` inside your vault and stay there until you tick a reminder again on a later day, even if you turn the setting off; if you sync your vault, they are synced with it. The switch is stored in `data.json` and therefore applies on every Mac that syncs this vault; there macOS asks for permission again on the first read. Not on Windows.
- On Windows: `powershell.exe` for the hooks; `pwsh.exe` or Windows PowerShell for shell tabs and as your shell; `cmd.exe` to start `claude.cmd`; `taskkill` when a session is ended by force; `tar.exe` to unpack the binaries. No `afplay`, `xattr`, `ps` or `ioreg`. The system programs (`powershell.exe`, `cmd.exe`, `taskkill`, `tar.exe`) are started from the Windows `System32` folder, not found through `PATH`. `pwsh.exe` is the exception: it is looked up in the `PATH` folders, and Windows PowerShell from `System32` is the fallback.

**Reads outside the vault.**
- `~/.claude/projects/`: the Claude transcripts, to count tokens, find the last code block, show the active session, know the folders Claude worked in (for relative paths) and know which background tasks still run (quiet intermediate results). In "New session" the modification times of the transcript files (not their contents) set the order of the project folders; the setting "Order in “New session”" set to "Alphabetical" turns this off.
- `~/.claude/skills/`, `agents/`, `commands/`, `settings.json` and `plugins/installed_plugins.json`: to list skills, agents and commands in the launcher. The same folders under the vault and the project folder are read too.
- In the Claude profile, Glasscockpit reads the status script to check its version. Under `cockpit/` it reads `usage.json` for Claude and the file matching the UUID in `sessions/` or `fcc/sessions/`. FCC shares the Claude profile and transcript directory.
- For Codex it reads the global `config.toml` to preserve custom instructions and the uniquely matching rollout in the default Codex sessions directory for the footer.
- Telegram only if enabled: the `.env` file named in settings (default `~/.claude/channels/telegram/.env`) for the bot token, and `access.json` next to it for the chat ID. The token is read for each message and never stored by the plugin.
- Radar state files at the paths you enter.
- Paths shown in the terminal: on hover only a `stat` on the paths of that line, the content only after Cmd+click (switch "Open paths with Cmd+click").

**Writes outside the vault.**
- The status line stores quota snapshots and refresh timestamps under the active Claude profile’s `cockpit/fable/` directory. Its shared `usage.json` lives in that profile’s `cockpit/` directory.
- The current script writes FCC context only under `cockpit/fcc/sessions/` and leaves Claude session files and `usage.json` unchanged. Confirming a script update creates a backup next to the script.
- A temporary help file describes each session’s features, settings and possible recipients. Glasscockpit removes it when the session ends or the plugin unloads.
- `~/.claude/cockpit/tokens-today.json` (today's output tokens for the status line, not written on Windows; switch "Write tokens for the status line", on by default), `thresholds.json` (context thresholds from your settings) and `research.json` (cache of GitHub results).
- The file you save with Cmd+S in the file viewer, and only that one (switch "Open paths with Cmd+click", on by default). It is written to a temporary file in the same folder, which is then renamed.
- `~/.claude/ide/<port>.lock`: lock file of the IDE bridge (switch "IDE bridge for Claude sessions", on by default). It lets Claude sessions started by the plugin see your selection and open notes. The server listens on `127.0.0.1` only. The lock file is removed on exit.
- `npm run deploy:statusline` writes `~/.claude/statusline-command.sh` and the adjacent `fable-usage.mjs` helper. You run that yourself.
- `npm run deploy:hook` writes `~/.claude/hooks/clearable-banner.py` and `~/.claude/hooks/clear-sicherung.py`; you run that yourself too. The banner hook reads `~/.claude/cockpit/thresholds.json`, `sessions/*.json` and the session transcript, and appends a log to `~/.claude/hooks/clearable-banner.log`.
- `clear-sicherung.py`, only if you register it as a SessionEnd hook: reads `~/.claude/cockpit/thresholds.json` (handoff prefix) and the transcript of the ending session, writes the two fields `vorgaenger_session` and `vorgaenger_transkript` into the handoff file named in its last handoff block (via a temporary file that is then renamed; everything else in the file stays byte for byte), and appends one line per session end to `~/.claude/cockpit/clear-log.jsonl` (time, reason, session ID, transcript path, working folder, handoff path, whether it was stamped, and an error text if one occurred).

**Writes inside the vault.** The plugin's `data.json` (settings, verified FCC commit and port, confirmed folder paths, session list, the briefing points ticked in the "Today" card or in the briefing, the ticked reminders, and the tasks ticked in the "Today" card (text, simplified); each of the three lists stays until you tick an item of the same kind again on a later day), the folder `native/darwin-<arch>/` (on Windows `native/win32-<arch>/`) inside the plugin folder when you press "Download binaries" (plus a temporary folder `.native-download-*` there while it runs, removed afterwards), the task file when you press "Create", tick a task or add one in the "Today" card, and the result of `git pull` in the briefing folder. On Windows also `.sessions/<id>.settings.json` in the plugin folder, one settings file per Claude session. The plugin removes these files when the session is stopped and when it loads and unloads. After a crash they stay until the next start.

**Network.**
- The optional macOS status line asks the signed-in Claude CLI for account usage in the background. The request contains no model prompt.
- GitHub search (`api.github.com/search/repositories`) for the Research card, without a token. It sends your search lines from the settings and nothing else. Without a token GitHub allows 10 searches per minute.
- Telegram (`api.telegram.org`), only if you enable "Telegram when a session is done" or "Telegram when a session has a question" (both off by default). It sends a short status text.
- Binary download, only when you press "Download binaries" in the settings, never automatically: one ZIP (about 40 KB) with the compiled `node-pty` for your computer from `github.com/nyko073006/glasscockpit/releases/download/<plugin version>/glasscockpit-native-<darwin|win32>-<arch>.zip`. The plugin sends no data beyond the request itself. The address is fixed in the code. Before anything is installed, every file of the download is compared against a SHA256 list that is built into the plugin (no extra files, no symbolic links, every checksum must match); on any mismatch nothing is changed. The downloaded files are native code that Obsidian then loads, so the checksums are the safeguard: they come from the plugin itself, not from the download.
- Claude Code and Codex connect to their own providers from their CLI processes. Glasscockpit processes the local Codex signal file and uses the notification settings you choose.
- During FCC installation, `uv` downloads the verified Git revision and dependencies. Glasscockpit queries status and configuration locally at `127.0.0.1` on the selected port. FCC forwards the model test and subsequent requests to configured providers. FCC manages the NVIDIA key. Glasscockpit keeps proxy credentials in memory only temporarily.

**No telemetry.** The plugin sends no usage data, no analytics and no crash reports.

**No affiliation.** Glasscockpit is not connected to Anthropic or Obsidian and not endorsed by either. "Claude" and "Obsidian" are trademarks of their respective owners.

## Upgrading from 0.4.2

Before returning to 0.4.2, close any FCC, Codex and custom-command tabs. Version 0.4.2 discards those session records and can reopen their tabs as Claude sessions.

## Limits

- macOS and Windows only. `native/` holds binaries for Apple Silicon (arm64) and Intel (x64) on macOS and for x64 and ARM64 on Windows; the loader picks by system and architecture. On macOS the arm64 build is the tested one, x64 is untested inside Obsidian. FCC runs on macOS only. Windows readings depend on the files and conversation ID available. Windows lacks the Claude sandbox.
- Parts of the IDE bridge use an unofficial protocol of Claude Code and may break with an update. Errors only go to the developer console.
- Some behavior can only be checked inside Obsidian. Tests cover the logic, not the whole plugin.

## License

MIT, see [LICENSE](LICENSE). Third-party licenses are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

The background image `assets/cockpit-bg.jpg` was generated with Google Flow (Nano Banana Pro).
