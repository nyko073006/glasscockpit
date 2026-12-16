import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type App, Modal } from "obsidian";
import { ideAllowed, startLocation } from "../core/fcc-access";
import { resolveStartFolder } from "./fcc-access";
import { helpReference, providerHelp, type HelpState } from "../core/provider-help";
import type { CockpitSettings } from "../core/settings";
import type { Texts } from "../core/texts/en";
import { dialogTexts, type DialogLanguage } from "./dialog-language";

/** Schreibvorgänge, Entfernen und Entladen behalten auch bei schnellen Wechseln ihre Reihenfolge. */
export class ProviderHelpFiles {
  private dir?: string;
  private readonly paths = new Map<string, string>();
  private pending = Promise.resolve();
  private closed = false;

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => {}, () => {});
    return result;
  }

  private async pathFor(id: string): Promise<string> {
    if (this.closed) throw Error();
    this.dir ??= await mkdtemp(join(tmpdir(), "glasscockpit-help-"));
    const path = this.paths.get(id) ?? join(this.dir, crypto.randomUUID() + ".txt");
    this.paths.set(id, path);
    return path;
  }

  write(id: string, text: string): Promise<string> {
    return this.enqueue(async () => {
      const path = await this.pathFor(id);
      const tmp = path + ".tmp";
      try {
        await writeFile(tmp, text, { flag: "wx", mode: 0o600 });
        await rename(tmp, path);
        return path;
      } finally {
        await rm(tmp, { force: true });
      }
    });
  }

  remove(id: string): Promise<void> {
    return this.enqueue(async () => {
      const path = this.paths.get(id);
      if (path) await rm(path, { force: true });
      this.paths.delete(id);
    });
  }

  dispose(): Promise<void> {
    this.closed = true;
    return this.enqueue(async () => {
      if (this.dir) await rm(this.dir, { recursive: true, force: true });
      this.paths.clear();
      this.dir = undefined;
    });
  }
}

export function showProviderHelp(app: App, read: () => string, language: DialogLanguage): void {
  class HelpModal extends Modal {
    private off?: () => void;

    onOpen(): void {
      const refresh = () => {
        this.setTitle(dialogTexts(language)["help.title"]);
        this.contentEl.textContent = read();
      };
      this.contentEl.classList.add("cockpit-provider-help");
      this.off = language.onTextChange?.(refresh);
      refresh();
    }

    onClose(): void {
      this.off?.();
      this.contentEl.replaceChildren();
    }
  }
  new HelpModal(app).open();
}

interface HelpDeps {
  settings(): CockpitSettings;
  texts(): Texts;
  handoffAvailable(id: string): boolean;
  running(id: string): boolean;
  vault(): string | null;
  home: string;
}

interface HelpSession {
  key: string;
  linked: boolean;
  state: HelpState;
  text: string;
  listeners: Set<() => void>;
}

/** Ein Startversuch besitzt seine Datei bis zur Übergabe an die tatsächlich erzeugte PTY. */
export class ProviderHelpSessions {
  private readonly deps: HelpDeps;
  private readonly files = new ProviderHelpFiles();
  private readonly sessions = new Map<string, HelpSession>();

  constructor(deps: HelpDeps) { this.deps = deps; }

  async prepare(id: string, cwd: string, initial: Pick<HelpState, "provider" | "skipPermissions" | "exclusionEnabled" | "targets" | "handoffEnabled">) {
    const { path, vaultPath, homePath } = await resolveStartFolder(cwd, this.deps.vault(), this.deps.home);
    const key = crypto.randomUUID();
    const state: HelpState = {
      ...initial, location: startLocation(path, vaultPath, homePath),
      signalsEnabled: false, ideEnabled: false, contextAvailable: false,
      footerEnabled: false, autoHandoffEnabled: false,
    };
    const session: HelpSession = { key, state, linked: false, listeners: new Set(), text: "" };
    return {
      write: async (ide: boolean, signals: boolean) => {
        state.ideEnabled = ide;
        state.signalsEnabled = state.provider.signals === "osc" || signals;
        session.text = this.render(session, state.handoffEnabled);
        const file = await this.files.write(key, session.text);
        return helpReference(file, this.deps.texts());
      },
      finish: async (created: boolean, omitted = false) => {
        const active = created && this.deps.running(id);
        session.linked = active && !omitted;
        if (!session.linked) await this.files.remove(key).catch(() => {});
        if (!active) return;
        this.sessions.set(id, session);
        this.refresh(id);
      },
    };
  }

  private render(session: HelpSession, handoff: boolean): string {
    const settings = this.deps.settings();
    const { state } = session;
    return providerHelp({
      ...state,
      ideEnabled: state.ideEnabled && ideAllowed(state.provider, settings),
      footerEnabled: settings.providerFooter, handoffEnabled: state.handoffEnabled && handoff,
      autoHandoffEnabled: settings.autoHandoff,
    }, this.deps.texts());
  }

  observe(id: string, targets: readonly string[] | null, contextAvailable: boolean): void {
    const session = this.sessions.get(id);
    if (!session) return;
    session.state.targets = targets;
    session.state.contextAvailable = contextAvailable;
    this.refresh(id);
  }

  refreshAll(): void {
    for (const id of this.sessions.keys()) this.refresh(id);
  }

  refresh(id: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    if (!this.deps.running(id)) {
      this.sessions.delete(id);
      void this.files.remove(session.key).catch(() => {});
      return;
    }
    const text = this.render(session, this.deps.handoffAvailable(id));
    if (session.text === text) return;
    session.text = text;
    for (const refresh of session.listeners) refresh();
    if (!session.linked) return;
    void this.files.write(session.key, text).catch(() => {
      // Bei einem Schreibfehler bleibt die alte Datei intakt. Beim nächsten Poll erneut versuchen.
      if (session.text === text) session.text = "";
    });
  }

  show(app: App, id: string): void {
    const session = this.sessions.get(id);
    if (!session || !this.deps.running(id)) return;
    this.refresh(id);
    showProviderHelp(app, () => this.render(session, this.deps.handoffAvailable(id)), {
      texts: () => this.deps.texts(),
      onTextChange: refresh => {
        session.listeners.add(refresh);
        return () => session.listeners.delete(refresh);
      },
    });
  }

  dispose(): Promise<void> {
    this.sessions.clear();
    return this.files.dispose();
  }
}
