import "server-only";
import { cache } from "react";
import { withSlugs } from "./slug";

export const ADMIN_URL = process.env.INCLO_ADMIN_URL ?? "http://localhost:4320";

interface RawCms {
  contact?: { phone?: string; whatsapp?: string; email?: string; address?: string; hours?: string; mapEmbedUrl?: string };
  social?: Record<string, string>;
  bank?: { title?: string; details?: string };
  brand?: { ctaTitle?: string; ctaSub?: string; footerAbout?: string; logo?: string };
  about?: { letter?: string };
  slides?: { eyebrow?: string; title?: string; accent?: string; lead?: string; image?: string }[];
  facts?: { value: string; label: string }[];
  leadership?: { name: string; role: string; quote?: string; image?: string }[];
  team?: { name: string; role: string; image?: string }[];
  reviews?: { author: string; text: string }[];
  rooms?: { title: string; description: string; image?: string }[];
  gallery?: { caption?: string; image?: string }[];
  faqs?: { q: string; a: string }[];
  svcMeta?: Record<string, { title?: string; intro?: string; image?: string } | undefined>;
  svcInfo?: Record<string, { body?: string; body_ru?: string; body_en?: string } | undefined>;
  seo?: Record<string, { title?: string; description?: string } | undefined>;
  images?: Record<string, string>;
  donations?: Record<string, { amount?: number; hidden?: boolean }>;
  form?: { hide?: string[] };
  strings?: Partial<Record<"az" | "ru" | "en", Record<string, string>>>;
}

export interface Cms extends Omit<RawCms, "contact" | "social" | "bank"> {
  contact: { phone?: string; tel?: string; whatsapp?: string; email?: string; address?: string; hours: string; map?: string };
  social: { name: string; url: string }[];
  bank?: { title: string; lines: string[] };
}

type Text<K extends string> = Partial<Record<K | `${K}_ru` | `${K}_en`, string>>;
export type Post = { slug: string; type: string; topic?: string; date: string; title: string; image?: string } & Text<"title" | "summary">;
export type FullPost = Post & Text<"body">;
type RawPost = Omit<FullPost, "slug"> & { id: string };

async function get<T>(route: string): Promise<Partial<T>> {
  try {
    const res = await fetch(`${ADMIN_URL}/api/inclo/${route}`, { next: { revalidate: 30, tags: ["cms"] }, signal: AbortSignal.timeout(3000) });
    return res.ok ? ((await res.json()) as T) : {};
  } catch {
    return {};
  }
}

const SAMPLE = /X{2,}|0{7,}|yazılacaq|burada olacaq|^Ad Soyad$/i;
const real = (value?: string) => (value && !SAMPLE.test(value) ? value.trim() || undefined : undefined);

function httpsUrl(value: string | undefined, allow: (u: URL) => boolean): string | undefined {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && allow(url) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function clean(raw: RawCms): Cms {
  const c = raw.contact ?? {};
  const phone = real(c.phone);
  const waDigits = real(c.whatsapp)?.replace(/\D/g, "");
  const bankLines = (raw.bank?.details ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !/X{3,}|AZ00|Yazılacaq|:\s*0+$/i.test(l));
  return {
    ...raw,
    contact: {
      phone,
      tel: phone && `tel:${phone.replace(/[^+\d]/g, "")}`,
      whatsapp: waDigits && `https://wa.me/${waDigits}`,
      email: real(c.email),
      address: real(c.address),
      hours: c.hours || "B.e.–Şənbə, 09:00–18:00",
      map: httpsUrl(c.mapEmbedUrl, (u) => /(^|\.)google\.[a-z.]+$|(^|\.)openstreetmap\.org$/.test(u.hostname)),
    },
    social: ["Instagram", "Facebook", "YouTube"].flatMap((name) => {
      const url = httpsUrl(raw.social?.[name.toLowerCase()], (u) => u.pathname.length > 1);
      return url ? [{ name, url }] : [];
    }),
    bank: bankLines.some((l) => /IBAN/i.test(l)) ? { title: raw.bank?.title || "Bank rekvizitləri", lines: bankLines } : undefined,
    team: raw.team?.map((m) => ({ ...m, name: real(m.name) ?? "" })),
    leadership: raw.leadership?.map((l) => ({ ...l, name: real(l.name) ?? "", quote: real(l.quote) })),
    reviews: raw.reviews?.filter((r) => real(r.text)),
  };
}

export const getCms = cache(async (): Promise<Cms> => clean((await get<{ content: RawCms }>("content")).content ?? {}));

const getRawPosts = cache(async () => withSlugs((await get<{ posts: RawPost[] }>("posts")).posts ?? []));

export async function getPosts(): Promise<Post[]> {
  return (await getRawPosts()).map(({ slug, type, topic, date, title, title_ru, title_en, summary, summary_ru, summary_en, image }) =>
    ({ slug, type, topic, date, title, title_ru, title_en, summary, summary_ru, summary_en, image }));
}

export async function getPost(slug: string): Promise<FullPost | undefined> {
  const found = (await getRawPosts()).find((p) => p.slug === slug);
  if (!found) return undefined;
  const { slug: s, type, date, title, title_ru, title_en, summary, summary_ru, summary_en, body, body_ru, body_en, image } = found;
  return { slug: s, type, date, title, title_ru, title_en, summary, summary_ru, summary_en, body, body_ru, body_en, image };
}

export const slugOfOldId = async (id: string) => (await getRawPosts()).find((p) => p.id === id)?.slug;

export async function needsSetup(): Promise<boolean> {
  try {
    const res = await fetch(`${ADMIN_URL}/api/panel/setup`, { next: { revalidate: 30, tags: ["cms"] }, signal: AbortSignal.timeout(3000) });
    return res.ok && ((await res.json()) as { needed: boolean }).needed === true;
  } catch {
    return false;
  }
}
