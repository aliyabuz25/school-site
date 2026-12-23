"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Cms } from "@/lib/cms";
import type { PhotoFiles } from "@/lib/slots";

interface Site { cms: Cms; files: PhotoFiles; real: PhotoFiles }
const Ctx = createContext<Site | null>(null);

export function SiteProvider({ value, children }: { value: Site; children: ReactNode }) {
  return <Ctx value={value}>{children}</Ctx>;
}

export function useSite(): Site {
  const site = useContext(Ctx);
  if (!site) throw new Error("useSite needs SiteProvider");
  return site;
}
