"use client";

import Link from "next/link";
import { useState } from "react";
import { useLang } from "@/i18n/LangProvider";
import { useSite } from "./SiteProvider";

export function Brand() {
  const { tr } = useLang();
  const uploaded = useSite().cms.brand?.logo;
  const [broken, setBroken] = useState<string>();
  const logo = uploaded && uploaded !== broken ? uploaded : undefined;
  const check = (img: HTMLImageElement | null) => { if (img?.complete && !img.naturalWidth) setBroken(uploaded); };
  return (
    <Link className={logo ? "brand has-logo" : "brand"} href="/" aria-label={tr("inclo School — ana səhifə")}>
      {logo
        ? <img ref={check} src={logo} alt="" onError={() => setBroken(logo)} />
        : <><i className="brand-i" aria-hidden="true" /><span>nclo School</span></>}
    </Link>
  );
}
