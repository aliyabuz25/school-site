import type { ComponentType } from "react";
import { notFound } from "next/navigation";
import { getPosts } from "@/lib/cms";
import { methodBySlug, METHODS, PAGE_META, serviceBySlug, SERVICES } from "@/lib/content";
import { pageMeta } from "@/lib/meta";
import { AboutView, ContactView, DonateView, GalleryView, MethodsView, NewsView, ParentsView, ProgramView, ReviewsView, RoomsView, ServicesView } from "@/views/PageViews";
import { MethodView, ServiceView } from "@/views/TopicViews";

const VIEWS: Record<string, ComponentType> = {
  haqqimizda: AboutView, mekan: RoomsView, qalereya: GalleryView, reyler: ReviewsView, proqramlar: ProgramView,
  xidmetler: ServicesView, metodlar: MethodsView, elaqe: ContactView, destek: DonateView,
};

interface Props { params: Promise<{ page: string }> }

export const dynamicParams = false;
export const generateStaticParams = () => [...Object.keys(PAGE_META), ...[...SERVICES, ...METHODS].map((s) => s.slug)].map((page) => ({ page }));

export async function generateMetadata({ params }: Props) {
  const { page } = await params;
  const item = serviceBySlug(page) ?? methodBySlug(page);
  return pageMeta(item?.id ?? page, `/${page}`, item ? { title: item.metaTitle ?? item.title, description: item.intro } : PAGE_META[page]);
}

export default async function Page({ params }: Props) {
  const { page } = await params;
  if (serviceBySlug(page)) return <ServiceView slug={page} />;
  if (methodBySlug(page)) return <MethodView slug={page} />;
  if (page === "elanlar") return <NewsView posts={(await getPosts()).filter((p) => p.type !== "parent")} />;
  if (page === "valideynler") return <ParentsView posts={(await getPosts()).filter((p) => p.type === "parent")} />;
  const View = VIEWS[page];
  return View ? <View /> : notFound();
}
