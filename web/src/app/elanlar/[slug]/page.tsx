import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPost, getPosts } from "@/lib/cms";
import { PostView } from "@/views/PageViews";

interface Props { params: Promise<{ slug: string }> }

export const generateStaticParams = async () => (await getPosts()).map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await getPost((await params).slug);
  if (!post) return {};
  const path = `/elanlar/${post.slug}`;
  return {
    title: `${post.title} — inclo School`, description: post.summary, alternates: { canonical: path },
    openGraph: { title: post.title, description: post.summary, url: path, type: "article", publishedTime: post.date, ...(post.image && { images: [post.image] }) },
  };
}

export default async function Page({ params }: Props) {
  const post = await getPost((await params).slug);
  return post ? <PostView post={post} /> : notFound();
}
