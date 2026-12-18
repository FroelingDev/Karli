import * as React from "react";

export type ThemeMode = "system" | "dark" | "light";
export type SurfaceTheme = "obsidian" | "midnight" | "warm";
export type AccentColor =
  | "emerald"
  | "blue"
  | "cocoa"
  | "violet"
  | "rose"
  | "amber"
  | "graphite";

export interface AppearanceSettings {
  theme: ThemeMode;
  surface: SurfaceTheme;
  accent: AccentColor;
  notificationsEnabled: boolean;
  inAppToasts: boolean;
  enterToSend: boolean;
}

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  theme: "system",
  surface: "obsidian",
  accent: "emerald",
  notificationsEnabled: true,
  inAppToasts: true,
  enterToSend: true,
};

const STORAGE_KEY = "karli_appearance_settings_v1";

export function loadAppearanceSettings(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    return { ...DEFAULT_APPEARANCE_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_APPEARANCE_SETTINGS;
  }
}

export function applyAppearanceToDocument(settings: AppearanceSettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (settings.theme === "system") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = settings.theme;
  }
  root.dataset.surface = settings.surface;
  root.dataset.accent = settings.accent;
  delete root.dataset.density;
}

export function useAppearanceSettings(): {
  appearance: AppearanceSettings;
  updateAppearance: (patch: Partial<AppearanceSettings>) => void;
  resetAppearance: () => void;
} {
  const [appearance, setAppearance] = React.useState<AppearanceSettings>(() => {
    const loaded = loadAppearanceSettings();
    applyAppearanceToDocument(loaded);
    return loaded;
  });

  React.useEffect(() => {
    applyAppearanceToDocument(appearance);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
    } catch {
      // Ignore storage errors
    }
  }, [appearance]);

  const updateAppearance = React.useCallback((patch: Partial<AppearanceSettings>) => {
    setAppearance((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetAppearance = React.useCallback(() => {
    setAppearance(DEFAULT_APPEARANCE_SETTINGS);
  }, []);

  return { appearance, updateAppearance, resetAppearance };
}
