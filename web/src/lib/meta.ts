import "server-only";
import type { Metadata } from "next";
import { getCms } from "./cms";

export const SITE_URL = process.env.SITE_URL ?? "http://localhost:3100";

export async function pageMeta(key: string, path: string, fallback: { title: string; description: string }): Promise<Metadata> {
  const own = (await getCms()).seo?.[key];
  const title = own?.title || (key === "ana" ? fallback.title : `${fallback.title} — inclo School`);
  const description = own?.description || fallback.description;
  return { title, description, alternates: { canonical: path }, openGraph: { title, description, url: path, siteName: "inclo School", type: "website", images: ["/images/og.jpg"] } };
}
