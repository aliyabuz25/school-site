"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Cms } from "@/lib/cms";
import { EXTRA } from "./extra";

export const LANGS = ["az", "ru", "en"] as const;
export type Lang = (typeof LANGS)[number];
type Dict = Record<string, string>;

const KEY = "inclo_lang";

const loaders: Record<Exclude<Lang, "az">, () => Promise<{ default: Dict }>> = {
  ru: () => import("./ru.json"),
  en: () => import("./en.json"),
};

interface Value {
  lang: Lang;
  setLang: (l: Lang) => Promise<void>;
  tr: (s: string) => string;
}

const seen = typeof window !== "undefined" && window.name === "inclo-edit" ? new Map<string, string>() : null;
if (seen) (window as unknown as { incloTexts: typeof seen }).incloTexts = seen;

const Ctx = createContext<Value>({ lang: "az", setLang: async () => {}, tr: (s) => s });

export function LangProvider({ strings, children }: { strings?: Cms["strings"]; children: ReactNode }) {
  const [{ lang, dict }, setState] = useState<{ lang: Lang; dict: Dict }>({ lang: "az", dict: {} });

  const setLang = useCallback(async (next: Lang) => {
    const loaded = next === "az" ? {} : (await loaders[next]()).default;
    setState({ lang: next, dict: loaded });
    document.documentElement.lang = next;
    document.documentElement.classList.remove("lang-wait");
    try { localStorage.setItem(KEY, next); } catch {}
  }, []);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    if (saved === "ru" || saved === "en") setLang(saved).catch(() => document.documentElement.classList.remove("lang-wait"));
  }, [setLang]);

  const value = useMemo<Value>(() => ({
    lang,
    setLang,
    tr: (s) => {
      const text = strings?.[lang]?.[s] || (lang === "az" ? s : dict[s] ?? EXTRA[s]?.[lang === "ru" ? 0 : 1] ?? s);
      if (s) seen?.set(text.trim(), s);
      return text;
    },
  }), [lang, dict, setLang, strings]);

  return <Ctx value={value}>{children}</Ctx>;
}

export const useLang = () => useContext(Ctx);
