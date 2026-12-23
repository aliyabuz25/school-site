"use client";

import { useLang } from "@/i18n/LangProvider";

export function SkipLink() {
  const { tr } = useLang();
  return <a className="skip" href="#main">{tr("Məzmuna keç")}</a>;
}
