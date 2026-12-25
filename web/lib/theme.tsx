"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

export type ThemeName = "porcelain" | "graphite";

export interface ThemeMeta {
  id: ThemeName;
  label: string;
  shortLabel: string;
  swatch: string;
  sceneBg: string;
  sceneGrid: string;
  isDark: boolean;
}

export const THEMES: Record<ThemeName, ThemeMeta> = {
  porcelain: {
    id: "porcelain",
    label: "Warm Porcelain",
    shortLabel: "Porcelain",
    swatch: "#F4F7FA",
    sceneBg: "#EDF2F7",
    sceneGrid: "#CBD5E1",
    isDark: false,
  },
  graphite: {
    id: "graphite",
    label: "Graphite & Warm Amber",
    shortLabel: "Graphite",
    swatch: "#12161D",
    sceneBg: "#12161D",
    sceneGrid: "#283140",
    isDark: true,
  },
};

const STORAGE_KEY = "opspilot-theme";

interface ThemeContextValue {
  theme: ThemeName;
  setTheme: (next: ThemeName) => void;
  meta: ThemeMeta;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>("porcelain");

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY) as ThemeName | null;
        let initial: ThemeName = "porcelain";
        if (saved && saved in THEMES) {
          initial = saved;
        } else if (
          window.matchMedia &&
          window.matchMedia("(prefers-color-scheme: dark)").matches
        ) {
          initial = "graphite";
        }
        document.documentElement.dataset.theme = initial;
        setThemeState(initial);
      } catch {
        document.documentElement.dataset.theme = "porcelain";
      }
    }, 0);
    return () => clearTimeout(id);
  }, []);

  const setTheme = useCallback((next: ThemeName) => {
    setThemeState(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, meta: THEMES[theme] }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }
  return ctx;
}
