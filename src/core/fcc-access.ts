import type { ProviderId } from "./providers";
import type { CockpitSettings } from "./settings";

type IdeSettings = Pick<CockpitSettings, "ideBridge" | "fccIdeBridge">;
export type IdeProvider = { id: ProviderId; ide: boolean };
export type FccWarnings = { folder: "vault" | "home" | null; unknownTarget: boolean };

export function startLocation(cwd: string, vault: string | null, home: string): "vault" | "home" | "other" {
  return cwd === vault ? "vault" : cwd === home ? "home" : "other";
}

export function fccWarnings(cwd: string, vault: string | null, home: string, alreadyConfirmed: boolean, targets: readonly string[] | null): FccWarnings {
  const location = startLocation(cwd, vault, home);
  return { folder: alreadyConfirmed || location === "other" ? null : location, unknownTarget: !targets?.length };
}

export function fccIdeEnabled(settings: IdeSettings): boolean {
  return settings.ideBridge && settings.fccIdeBridge;
}

export function ideAllowed(provider: IdeProvider | null, settings: IdeSettings): boolean {
  return provider?.ide === true && (provider.id === "fcc-proxy" ? fccIdeEnabled(settings) : settings.ideBridge);
}
