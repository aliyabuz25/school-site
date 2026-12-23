import type { Metadata } from "next";
import { Panel } from "@/panel/Panel";
import "@/panel/panel.css";

export const metadata: Metadata = { title: "İdarəetmə — inclo School", robots: { index: false, follow: false } };

export default function Page() {
  return <Panel />;
}
