import type { MetadataRoute } from "next";
import { getPosts } from "@/lib/cms";
import { METHODS, PAGE_META, SERVICES } from "@/lib/content";
import { SITE_URL } from "@/lib/meta";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = ["", ...Object.keys(PAGE_META), ...[...SERVICES, ...METHODS].map((s) => s.slug)];
  return [
    ...pages.map((p) => ({ url: `${SITE_URL}/${p}` })),
    ...(await getPosts()).map((p) => ({ url: `${SITE_URL}/elanlar/${p.slug}`, lastModified: p.date.slice(0, 10) })),
  ];
}
