import { createContext, useContext } from "react";
import { EXTRA } from "@/i18n/extra";
import en from "@/i18n/en.json";
import ru from "@/i18n/ru.json";

export type Lang3 = { az: string; ru: string; en: string };
export type Row = Record<string, unknown>;
export interface Content {
  contact?: Record<string, string>; social?: Record<string, string>; bank?: Record<string, string>; brand?: Record<string, string>;
  strings?: Partial<Record<keyof Lang3, Record<string, string>>>;
  images?: Record<string, string>;
  donations?: Record<string, { amount?: number; hidden?: boolean }>;
  form?: { hide?: string[] };
  seo?: Record<string, { title?: string; description?: string }>;
  svcInfo?: Record<string, Record<string, string>>;
  [list: string]: unknown;
}

export async function api<T = Record<string, never>>(path: string, method = "GET", body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(`/sys-admin/api/${path}`, {
    method,
    headers: body && !form ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  }).catch(() => { throw new Error("İnternet bağlantısını yoxlayın."); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "panel/login") window.dispatchEvent(new Event("panel-login"));
  if (!res.ok) throw new Error(data.error || "Xəta baş verdi. Yenidən cəhd edin.");
  return data as T;
}

export async function upload(file: File): Promise<string> {
  let send: Blob = file; let name = file.name;
  if (file.type !== "image/gif") {
    const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Bu fayl şəkil deyil. JPG, PNG və ya WEBP seçin."); });
    const k = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.86));
    if (small?.type === "image/webp") { send = small; name = "photo.webp"; }
  }
  const form = new FormData();
  form.append("file", send, name);
  return (await api<{ url: string }>("inclo/upload", "POST", form)).url;
}

const RU = ru as Record<string, string>; const EN = en as Record<string, string>;
const original = (key: string): Lang3 => ({ az: key, ru: RU[key] ?? EXTRA[key]?.[0] ?? "", en: EN[key] ?? EXTRA[key]?.[1] ?? "" });
const LANGS = ["az", "ru", "en"] as const;

export function textOf(c: Content, key: string): Lang3 {
  const o = original(key);
  return { az: c.strings?.az?.[key] || o.az, ru: c.strings?.ru?.[key] || o.ru, en: c.strings?.en?.[key] || o.en };
}

export function withText(c: Content, key: string, value: Lang3): Content {
  const o = original(key);
  const strings = { ...c.strings };
  for (const l of LANGS) {
    const map = { ...strings[l] };
    const v = value[l].trim();
    if (!v || v === o[l]) delete map[key]; else map[key] = v;
    strings[l] = map;
  }
  return { ...c, strings };
}

export interface Store {
  content: Content;
  save: (next: Content, note?: string) => Promise<boolean>;
  notify: (text: string, bad?: boolean) => void;
  go: (section: string) => void;
}
export const StoreCtx = createContext<Store | null>(null);
export const useStore = () => useContext(StoreCtx)!;
