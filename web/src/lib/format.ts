import type { Lang } from "@/i18n/LangProvider";

const MONTHS_AZ = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avqust", "sentyabr", "oktyabr", "noyabr", "dekabr"];

export function formatDate(date: string, lang: Lang) {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return date;
  if (lang === "az") return `${d} ${MONTHS_AZ[m - 1]} ${y}`;
  return new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
}

export const money = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} AZN`;

export function localized<K extends string>(item: Partial<Record<K | `${K}_ru` | `${K}_en`, string>>, key: K, lang: Lang): string {
  return (lang !== "az" && item[`${key}_${lang}`]) || item[key] || "";
}
