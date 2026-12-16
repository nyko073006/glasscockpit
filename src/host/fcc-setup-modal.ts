import { Modal, type App } from "obsidian";
import { FCC_COMMIT, FCC_REPOSITORY } from "../core/fcc-release";
import { nextFccSetupStep, type FccSetupEvent, type FccSetupStep } from "../core/fcc-setup";
import { FCC_PROBE_TEXT, fccBaseUrl, validFccPort } from "../core/fcc-status";
import type { Reason } from "../core/i18n";
import type { SessionStore } from "../core/session-store";
import { dialogTexts, type DialogLanguage } from "./dialog-language";
import type { FccApi } from "./fcc-api";
import { UV_INSTALL_MACOS, type FccInstaller } from "./fcc-install";
import type { FccServer } from "./fcc-server";

export interface FccSetupDeps extends DialogLanguage {
  installer: FccInstaller;
  api: FccApi;
  server: FccServer;
  store: SessionStore;
  openAdmin(url: string): void;
  copy(text: string): Promise<void>;
  ready(): void;
}

const UNINSTALL = "uv tool uninstall free-claude-code";
type Action = "check" | "copy" | "install" | "start" | "open" | "test";

export class FccSetupModal extends Modal {
  private readonly deps: FccSetupDeps;
  private owner: string | null = null;
  private port = 0;
  private step: FccSetupStep = "notice";
  private busy: Action | null = null;
  private installation?: AbortController;
  private message?: Reason;
  private stopLanguage?: () => void;
  private stopSettings?: () => void;

  constructor(app: App, deps: FccSetupDeps) {
    super(app);
    this.deps = deps;
  }

  get active(): boolean { return this.owner !== null; }

  onOpen(): void {
    this.owner = crypto.randomUUID();
    this.port = this.deps.store.settings().fccPort;
    this.step = "notice";
    this.busy = null;
    this.message = undefined;
    this.stopLanguage = this.deps.onTextChange?.(() => this.render());
    this.stopSettings = this.deps.store.onSettingsChange(settings => {
      if (settings.fccPort !== this.port) this.close();
    });
    this.render();
  }

  onClose(): void {
    const owner = this.owner;
    if (!owner) return;
    this.owner = null;
    this.installation?.abort();
    this.installation = undefined;
    this.stopLanguage?.();
    this.stopSettings?.();
    this.contentEl.empty();
    void this.deps.server.release(owner);
  }

  private current(owner: string): boolean {
    return this.owner === owner && this.deps.store.settings().fccPort === this.port;
  }

  private advance(event: FccSetupEvent): void {
    this.step = nextFccSetupStep(this.step, event);
  }

  private command(): string {
    return this.step === "conflict" ? UNINSTALL : UV_INSTALL_MACOS;
  }

  private adminUrl(): string {
    return fccBaseUrl(this.port) + "/admin";
  }

  private async run(action: Action): Promise<void> {
    const owner = this.owner;
    if (!owner || this.busy || !this.current(owner) || !validFccPort(this.port)) return;
    const { installer, server, api, store } = this.deps;
    this.busy = action;
    this.message = undefined;
    this.render();
    try {
      switch (action) {
        case "check": {
          if (this.step === "notice") this.advance("accept");
          if (this.step === "conflict" || this.step === "unreadable") this.advance("recheck");
          const uv = await installer.findUv();
          if (!this.current(owner)) return;
          if (!uv) {
            this.advance("uv-missing");
            break;
          }
          this.advance("uv-found");
          const state = await installer.installState();
          if (!this.current(owner)) return;
          if (state !== "absent") this.advance(state);
          break;
        }
        case "copy":
          await this.deps.copy(this.command());
          if (!this.current(owner)) return;
          this.message = t => t["fcc.setup.copied"];
          break;
        case "install": {
          this.installation = new AbortController();
          const result = await installer.install(this.installation.signal);
          if (!this.current(owner)) return;
          if (result === "installed" || result === "conflict" || result === "unreadable") this.advance(result);
          else if (result === "missing-uv") this.advance("uv-missing");
          else this.message = t => t[result === "unsupported" ? "settings.fcc.windows" : "fcc.setup.installFailed"];
          break;
        }
        case "start": {
          // Der ausdrückliche Klick erlaubt diesen Start auch bei abgeschalteter Tab-Automatik.
          const { fccPort, fccAutoServer } = store.settings();
          const status = await server.acquire(owner, fccPort, true);
          if (!this.current(owner)) return;
          if (status.port !== fccPort || status.state !== "running") throw Error();
          this.advance("server-ready");
          if (!fccAutoServer) this.message = t => t["fcc.setup.manual"];
          break;
        }
        case "open":
          this.deps.openAdmin(this.adminUrl());
          this.advance("admin-opened");
          break;
        case "test": {
          const result = await api.probe(this.port);
          if (!this.current(owner)) return;
          if (result !== "ok") {
            this.advance("probe-failed");
            this.message = t => t[`fcc.probe.${result}`];
            break;
          }
          this.advance("probe-ok");
          if (this.step === "ready") {
            store.markFccReady(FCC_COMMIT, this.port);
            this.deps.ready();
          }
          break;
        }
      }
    } catch {
      if (!this.current(owner)) return;
      const failures = {
        check: "fcc.setup.installFailed", copy: "fcc.setup.copyFailed", install: "fcc.setup.installFailed",
        start: "fcc.server", open: "fcc.setup.openFailed", test: "fcc.probe.unavailable",
      } as const;
      this.message = t => t[failures[action]];
    } finally {
      if (this.current(owner)) {
        this.installation = undefined;
        this.busy = null;
        this.render();
      }
    }
  }

  private render(): void {
    if (!this.owner) return;
    const t = dialogTexts(this.deps);
    this.setTitle(t["settings.fcc.setup"]);
    const root = this.contentEl;
    root.empty();
    const body = root.createDiv({ cls: "cockpit-fcc-setup" });
    const row = root.createDiv({ cls: "modal-button-container" });
    const paragraph = (text: string) => body.createEl("p", { text });
    const code = (text: string) => body.createEl("pre", { text });
    const button = (text: string, action: Action, primary = true) => {
      const b = row.createEl("button", { text, cls: primary ? "mod-cta" : "" });
      b.disabled = !!this.busy;
      b.addEventListener("click", () => {
        if (root.contains(b)) void this.run(action);
      });
    };
    if (this.busy && this.busy !== "copy" && this.busy !== "open") {
      const progress = { check: "checking", install: "installing", start: "starting", test: "testing" } as const;
      body.createEl("p", { text: t[`fcc.setup.${progress[this.busy]}`], attr: { role: "status" } });
    } else {
      switch (this.step) {
        case "notice":
          paragraph(t["fcc.setup.notice"]);
          paragraph(t["fcc.setup.check"]);
          button(t["fcc.setup.next"], "check");
          break;
        case "uv":
        case "conflict":
          paragraph(t[`fcc.setup.${this.step}`]);
          if (this.step === "conflict") paragraph(t["fcc.setup.resolve"]);
          code(this.command());
          button(t["fcc.setup.copy"], "copy", false);
          button(t["fcc.setup.recheck"], "check");
          break;
        case "unreadable":
          paragraph(t["fcc.setup.unreadable"]);
          button(t["fcc.setup.recheck"], "check");
          break;
        case "install":
          paragraph(t["fcc.setup.install"]);
          code(`${FCC_REPOSITORY}\n${FCC_COMMIT}`);
          button(t["fcc.setup.installButton"], "install");
          break;
        case "server":
          paragraph(t["fcc.setup.server"](this.port));
          button(t["fcc.setup.start"], "start");
          break;
        case "admin":
          paragraph(t["fcc.setup.admin"]);
          code(this.adminUrl());
          button(t["fcc.setup.open"], "open");
          break;
        case "probe":
          paragraph(t["fcc.setup.probe"]);
          code(FCC_PROBE_TEXT);
          button(t["fcc.setup.open"], "open", false);
          button(t["fcc.setup.test"], "test");
          break;
        case "ready":
          paragraph(t["fcc.probe.ok"]);
          paragraph(t["fcc.setup.ready"]);
          row.createEl("button", { text: t["fcc.setup.done"], cls: "mod-cta" }).addEventListener("click", () => this.close());
          break;
      }
    }
    if (this.message) body.createEl("p", { text: this.message(t), attr: { role: "status" } });
    if (this.step !== "ready") row.createEl("button", { text: t["dialog.cancel"] }).addEventListener("click", () => this.close());
    row.querySelector<HTMLButtonElement>(".mod-cta")?.focus();
  }
}
