import { RADAR_SLOTS } from "./constants";
import type { RadarEntry } from "./settings";
import type { Texts } from "./texts/en";

// Radar-Liste der Einstellungsseite (Abend 21.3): reine Listenoperationen, nie an der Eingabe verändern.
// Die Hinweise kommen aus der Texttabelle der gewählten Sprache (Abend 46).
export const radarFullHint = (t: Texts): string => t["settings.radar.fullHint"](RADAR_SLOTS);
export const radarVisibleHint = (t: Texts): string => t["settings.radar.visibleHint"];

export const canAddRadar = (list: readonly RadarEntry[]): boolean => list.length < RADAR_SLOTS;

export const addRadar = (list: readonly RadarEntry[]): RadarEntry[] =>
  canAddRadar(list) ? [...list, { name: "", stateFile: "" }] : [...list];

const inRange = (list: readonly RadarEntry[], index: number): boolean => Number.isInteger(index) && index >= 0 && index < list.length;

export const removeRadar = (list: readonly RadarEntry[], index: number): RadarEntry[] =>
  inRange(list, index) ? list.filter((_, i) => i !== index) : [...list];

const patch = (list: readonly RadarEntry[], index: number, change: Partial<RadarEntry>): RadarEntry[] =>
  list.map((e, i) => (i === index ? { ...e, ...change } : { ...e }));

export const renameRadar = (list: readonly RadarEntry[], index: number, name: string): RadarEntry[] => patch(list, index, { name });
export const setRadarFile = (list: readonly RadarEntry[], index: number, stateFile: string): RadarEntry[] => patch(list, index, { stateFile });

