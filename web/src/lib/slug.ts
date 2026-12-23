const AZ: Record<string, string> = { ə: "e", ı: "i", ö: "o", ü: "u", ş: "s", ç: "c", ğ: "g" };

export function slugify(text: string): string {
  return text
    .toLocaleLowerCase("az")
    .replace(/[əıöüşçğ]/g, (c) => AZ[c])
    .normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 80).replace(/-$/, "");
}

export function withSlugs<T extends { title: string; date: string }>(posts: T[]): (T & { slug: string })[] {
  const used = new Set<string>();
  const slugs = new Map<T, string>();
  for (const p of [...posts].sort((a, b) => a.date.localeCompare(b.date))) {
    const base = slugify(p.title) || "yazi";
    let slug = base;
    if (used.has(slug)) slug = `${base}-${p.date}`;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${p.date}-${n}`;
    used.add(slug);
    slugs.set(p, slug);
  }
  return posts.map((p) => ({ ...p, slug: slugs.get(p)! }));
}
