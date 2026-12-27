export type Theme = "system" | "light" | "dark";

const KEY = "bella.theme";

/** Runs before the first paint, so that a chosen theme never flashes in the other one. */
export const THEME_SCRIPT = `try{const t=localStorage.getItem("${KEY}");if(t)document.documentElement.dataset.theme=t}catch{}`;

export function readTheme(): Theme {
  return (document.documentElement.dataset.theme as Theme | undefined) ?? "system";
}

const DARK_DEVICE = "(prefers-color-scheme: dark)";
const watchers = new Set<() => void>();

/** For `useSyncExternalStore`: the choice changed here, or the device went dark or light. */
export function watchTheme(changed: () => void): () => void {
  const device = window.matchMedia(DARK_DEVICE);
  device.addEventListener("change", changed);
  watchers.add(changed);
  return () => {
    device.removeEventListener("change", changed);
    watchers.delete(changed);
  };
}

export function isDark(): boolean {
  const theme = readTheme();
  return theme === "system" ? window.matchMedia(DARK_DEVICE).matches : theme === "dark";
}

export function applyTheme(theme: Theme): void {
  if (theme === "system") {
    localStorage.removeItem(KEY);
    delete document.documentElement.dataset.theme;
  } else {
    localStorage.setItem(KEY, theme);
    document.documentElement.dataset.theme = theme;
  }
  watchers.forEach((changed) => changed());
}
