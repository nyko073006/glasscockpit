import { enBuiltin } from "./en-builtin";
import { enContent } from "./en-content";
import { enDialogs } from "./en-dialogs";
import { enMain } from "./en-main";
import { enCockpit } from "./en-cockpit";
import { enCards } from "./en-cards";
import { enSettings } from "./en-settings";

const enCommands = {
  "program.claude": "Claude Code",
  "program.fcc": "FCC (built-in)",
  "program.codex": "Codex",
  "dialog.programCwd": (name: string) => `Where should ${name} start?`,
  "dialog.catalogVault": "Vault handoff",
  "dialog.catalogWorktree": (name: string) => `Worktree: ${name}`,
  "dialog.programVault": (name: string) => `${name} (Vault)`,
  "dialog.programHome": (name: string) => `${name} (Home)`,
  "dialog.programFolder": (name: string, folder: string) => `${name} in ${folder}`,
  "dialog.program": "Choose a program",
  "command.new-custom-command-session": "New session with a custom command",
  "command.new-codex-session": "New Codex session",
  "command.open-dashboard": "Open dashboard",
  "command.open-cockpit-split": "Open cockpit view",
  "command.open-terminal": "Open terminal",
  "command.create-tasks-file": "Create task list",
  "command.new-session": "New session",
  "command.new-shell": "New shell",
  "command.new-claude-session": "New Claude session",
  "command.new-claude-session-home": "New Claude session in home folder",
  "command.restart-fresh": "Restart session from scratch",
  "command.copy-session-id": "Copy session ID",
  "command.copy-last-code-block": "Copy last code block",
  "command.open-session-in-split": "Open active session in a new split",
  "command.write-test-output": "Write test output",
  "command.diagnose-sessions": "Show diagnostics",
  "command.mention-selection": "Mention selection to Claude",
  "command.next-effort": "Effort for next session",
  "command.toggle-telegram": "Toggle Telegram",
  "command.toggle-sound": "Toggle sound",
  "command.launch-skill": "Launch skill",
  "command.launch-agent": "Launch agent",
  "command.insert-slash": "Insert slash command",
} as const;

export const en = {
  ...enBuiltin,
  ...enContent,
  ...enSettings,
  ...enCommands,
  ...enMain,
  ...enDialogs,
  ...enCockpit,
  ...enCards,
  "provider.inputBlocked": "Clear the input line or send your draft.",
  "provider.questionBlocked": "Answer the pending question first.",
  "dashboard.title": "Cockpit dashboard",
  "dashboard.pull.now": "Pull now",
  "dashboard.openSettings": "Open settings",
  "dashboard.unset": "not configured",
  "dashboard.unsetShort": "off",
  "dashboard.briefing": "Briefing",
  "dashboard.continue": "Continue with this briefing",
  "dashboard.checksUnavailable": "You can check off these items in the Today card.",
  "dashboard.pull.gitMissing": "Git not found",
  "dashboard.pull.unknown": "unknown",
  "dashboard.pull.unknownError": "unknown error",
  "dashboard.pull.noVault": "Vault path unknown",
  "dashboard.pull.idle": "No pulls yet",
  "dashboard.pull.running": "Pulling …",
  "dashboard.pull.noRepo": "No Git repository",
  "dashboard.pull.timeout": (seconds: number) => `Timed out after ${seconds} s`,
  "dashboard.pull.locale": "en-US",
  "dashboard.pull.cloud": (count: number, freeGb: string | null, git: string) => {
    const files = count === 1 ? "1 file is offloaded to the cloud and could not be downloaded" : `${count} files are offloaded to the cloud and could not be downloaded`;
    const space = freeGb === null ? "" : ` (free: ${freeGb} GB)`;
    return `${files}${space}. Git: ${git}`;
  },
  "dashboard.pull.exit": (code: string) => `Git exited with code ${code}`,
  "dashboard.pull.ok": (time: string) => `Last pull at ${time}, OK`,
  "dashboard.pull.error": (time: string, error: string) => `Pull at ${time} failed: ${error}`,
  "dashboard.pull.unset": (state: string, setting: string) => `${state}: "${setting}" setting`,
  "dashboard.unsetHint": (setting: string) => `Set "${setting}" in settings.`,
  "dashboard.readError": (error: string) => `Could not read file: ${error}`,
  "dashboard.missingDir": (dir: string) => `Folder ${dir}/ is missing`,
  "dashboard.noBriefings": (dir: string) => `No briefings in ${dir}/`,
  "dashboard.openLink": (target: string, error: string) => `Could not open link: ${target} (${error})`,
  "settings.nextEffort.name": enCommands["command.next-effort"],
  "settings.nextEffort.desc": `off: no flag, settings.json applies. Any other level is passed to the next Claude session started by the cockpit as --effort <level>. Running sessions stay unchanged. Also adjustable in the effort list in the cockpit (the screen on the left) and with the command "${enCommands["command.next-effort"]}".`,
  "settings.language.name": "Sprache / Language",
  "settings.language.desc": "Same as Obsidian uses German when Obsidian runs in German and English otherwise. Default prompts and the headings Glasscockpit looks for in your vault follow this language. Custom text and headings are preserved. Command names change after Obsidian reloads.",
  "settings.language.auto": "Same as Obsidian",
  "settings.language.de": "Deutsch",
  "settings.language.en": "English",
} as const;
export type TextKey = keyof typeof en;
export type Texts = { [K in TextKey]: (typeof en)[K] extends string ? string : (typeof en)[K] };
