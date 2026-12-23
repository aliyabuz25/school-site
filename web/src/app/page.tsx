import { redirect } from "next/navigation";
import { getPosts, needsSetup } from "@/lib/cms";
import { pageMeta } from "@/lib/meta";
import { HomeView } from "@/views/HomeView";

export const generateMetadata = () => pageMeta("ana", "/", {
  title: "inclo School — Autizm və uşaq inkişafı mərkəzi",
  description: "inclo School — autizm və uşaq inkişafı mərkəzi: fərdi terapiya, peşəkar komanda, hərtərəfli inkişaf proqramı.",
});

export default async function Page() {
  if (await needsSetup()) redirect("/sys-admin");
  return <HomeView posts={(await getPosts()).slice(0, 3)} />;
}
