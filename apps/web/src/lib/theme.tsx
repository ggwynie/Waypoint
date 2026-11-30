"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Theme } from "./api/types";

const KEY = "wp-theme";
const ThemeCtx = createContext<{ theme: Theme; setTheme: (t: Theme) => void }>({ theme: "light", setTheme: () => {} });

/** Inline script for <head>, run before first paint: a stored choice wins, otherwise light. */
export const themeBootScript = `(function(){var t=null;try{t=localStorage.getItem("${KEY}")}catch(e){}document.documentElement.dataset.theme=t==="dark"?"dark":"light"})();`;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setState] = useState<Theme>("light");
  useEffect(() => {
    setState(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);
  const setTheme = useCallback((t: Theme) => {
    setState(t);
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* private mode: theme lasts for this page view */
    }
  }, []);
  return <ThemeCtx.Provider value={{ theme, setTheme }}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
