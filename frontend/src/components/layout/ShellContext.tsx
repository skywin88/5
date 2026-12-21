"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useLocalStorage } from "@/lib/browser-store";

export type Theme = "dark" | "light";

/**
 * "auto" nghia la chua ai bam nut menu, de CSS quyet dinh theo be ngang man hinh.
 * Nho vay HTML render tren server dung cho moi kich thuoc, khong bi nhay sidebar
 * khi hydrate. Chi khi nguoi dung bam nut moi chuyen sang "open" / "closed".
 */
export type SidebarState = "auto" | "open" | "closed";

interface ShellState {
  sidebarState: SidebarState;
  toggleSidebar: () => void;
  closeSidebar: () => void;
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  searchOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
}

const ShellContext = createContext<ShellState | null>(null);

const THEME_KEY = "rapphim.theme";

/** Tu 1280px tro len sidebar mo rong van con du cho cho luoi phim. */
const WIDE_QUERY = "(min-width: 1280px)";

function parseTheme(value: unknown): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

let runtimeDefaultTheme: Theme = "dark";

function subscribeDefaultTheme(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = (event: Event) => {
    const next = parseTheme((event as CustomEvent<unknown>).detail);
    if (next && next !== runtimeDefaultTheme) {
      runtimeDefaultTheme = next;
      onChange();
    }
  };
  window.addEventListener("rapphim:default-theme", handler);
  return () => window.removeEventListener("rapphim:default-theme", handler);
}

function getRuntimeDefaultTheme(): Theme {
  return runtimeDefaultTheme;
}

function getServerDefaultTheme(): Theme {
  return "dark";
}

export function ShellProvider({ children }: { children: ReactNode }) {
  const [savedTheme, setSavedTheme] = useLocalStorage<Theme | null>(THEME_KEY, null, parseTheme);
  const defaultTheme = useSyncExternalStore(
    subscribeDefaultTheme,
    getRuntimeDefaultTheme,
    getServerDefaultTheme,
  );
  const theme: Theme = savedTheme ?? defaultTheme;
  const setTheme = useCallback((next: Theme) => setSavedTheme(next), [setSavedTheme]);
  const [sidebarState, setSidebarState] = useState<SidebarState>("auto");
  const [searchOpen, setSearchOpen] = useState(false);

  // Dong bo lua chon giao dien voi the <html> theo cau hinh Admin/nguoi dung, khong de trang thai VIP ghi de.
  useEffect(() => {
    document.documentElement.classList.toggle("light", theme === "light");
  }, [theme]);

  const toggleSidebar = useCallback(() => {
    setSidebarState((current) => {
      if (current !== "auto") {
        return current === "open" ? "closed" : "open";
      }
      return window.matchMedia(WIDE_QUERY).matches ? "closed" : "open";
    });
  }, []);

  const closeSidebar = useCallback(() => setSidebarState("closed"), []);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  const toggleTheme = useCallback(
    () => setTheme(theme === "dark" ? "light" : "dark"),
    [theme, setTheme],
  );

  // Phim tat Ctrl+K / Cmd+K hoac "/" mo o tim kiem nhanh o moi trang.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable === true;

      const slash = event.key === "/" && !typing;
      const commandK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      if (slash || commandK) {
        event.preventDefault();
        setSearchOpen(true);
      } else if (event.key === "Escape") {
        setSearchOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const value = useMemo(
    () => ({
      sidebarState,
      toggleSidebar,
      closeSidebar,
      theme,
      toggleTheme,
      setTheme,
      searchOpen,
      openSearch,
      closeSearch,
    }),
    [
      sidebarState,
      toggleSidebar,
      closeSidebar,
      theme,
      toggleTheme,
      setTheme,
      searchOpen,
      openSearch,
      closeSearch,
    ],
  );

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellState {
  const context = useContext(ShellContext);
  if (!context) {
    throw new Error("useShell phải được dùng bên trong <ShellProvider>");
  }
  return context;
}
