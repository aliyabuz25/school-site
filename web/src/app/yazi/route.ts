import { redirect, permanentRedirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { slugOfOldId } from "@/lib/cms";

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  const slug = id && (await slugOfOldId(id));
  if (slug) permanentRedirect(`/elanlar/${slug}`);
  redirect("/elanlar");
}
