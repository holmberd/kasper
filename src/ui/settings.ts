/** Settings remembered in this browser. Storage can be missing or blocked, so every access is guarded. */
import { DEFAULT_SETTINGS, type Settings } from "../commands/engine";

const KEY = "discworld-map-reader.settings";

export function loadSettings(): Settings {
  const settings: Settings = structuredClone(DEFAULT_SETTINGS);
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return settings;
    const saved = JSON.parse(raw) as Partial<Settings>;
    if (typeof saved.pageSize === "number" && saved.pageSize >= 1 && saved.pageSize <= 50) {
      settings.pageSize = saved.pageSize;
    }
    if (typeof saved.echo === "boolean") settings.echo = saved.echo;
    if (typeof saved.showMap === "boolean") settings.showMap = saved.showMap;
    if (saved.voice) {
      if (typeof saved.voice.enabled === "boolean") settings.voice.enabled = saved.voice.enabled;
      if (typeof saved.voice.rate === "number" && saved.voice.rate >= 0.5 && saved.voice.rate <= 2) {
        settings.voice.rate = saved.voice.rate;
      }
      settings.voice.name = typeof saved.voice.name === "string" ? saved.voice.name : null;
    }
  } catch {
    // Storage unavailable: use defaults.
  }
  return settings;
}

export function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: settings last for this visit only.
  }
}
