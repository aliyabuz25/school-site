"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/i18n/LangProvider";
import { ABOUT_LINKS, METHODS, SERVICES } from "@/lib/content";
import { Brand } from "./Brand";
import { Icon } from "./Icon";
import { LanguagePicker } from "./LanguagePicker";
import { useSite } from "./SiteProvider";

const ABOUT_PATHS = ABOUT_LINKS.map((a) => a.href);
const SERVICE_PATHS = ["/xidmetler", "/metodlar", ...[...SERVICES, ...METHODS].map((s) => `/${s.slug}`)];

export function Header() {
  const { tr } = useLang();
  const hours = tr(useSite().cms.contact.hours);
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState(false);
  const header = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpen(false);
    setClosed(true);
    (document.activeElement as HTMLElement | null)?.closest(".mega")?.querySelector<HTMLElement>(":focus")?.blur();
    const t = setTimeout(() => setClosed(false), 500);
    return () => clearTimeout(t);
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      header.current?.querySelector<HTMLElement>(".burger")?.focus();
    };
    const onDown = (e: PointerEvent) => { if (!header.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const here = (paths: string[]) => (paths.includes(path) ? "here" : undefined);
  const link = (href: string, label: string, className = "") => (
    <Link href={href} className={className} aria-current={path === href ? "page" : undefined}>{tr(label)}</Link>
  );

  return (
    <header ref={header} className="hdr">
      <div className="topline">
        <div className="wrap hdr-wrap">
          <p><Icon name="clock" />{hours}</p>
          {link("/elanlar", "Elanlar və bloq")}
          <Link href="/destek" aria-current={path === "/destek" ? "page" : undefined}><Icon name="heart" />{tr("Dəstək ol")}</Link>
        </div>
      </div>
      <div className="wrap hdr-wrap hdr-row">
        <Brand />
        <nav id="nav" className={`nav${open ? " open" : ""}${closed ? " closed" : ""}`} aria-label={tr("Əsas menyu")}>
          {link("/", "Ana səhifə", "in-menu")}
          <div className={`dd ${here(ABOUT_PATHS) ?? ""}`}>
            <Link href="/haqqimizda" aria-current={path === "/haqqimizda" ? "page" : undefined}>{tr("Haqqımızda")}<Icon name="caret-down" /></Link>
            <div className="mega">
              {ABOUT_LINKS.map((a) => <Link key={a.href} href={a.href}><Icon name={a.icon} />{tr(a.label)}</Link>)}
            </div>
          </div>
          {link("/proqramlar", "Proqramlarımız")}
          <div className={`dd ${here(SERVICE_PATHS) ?? ""}`}>
            <Link href="/xidmetler" aria-current={path === "/xidmetler" ? "page" : undefined}>{tr("Xidmətlərimiz")}<Icon name="caret-down" /></Link>
            <div className="mega mega-wide">
              <div>
                <p>{tr("Xidmətlərimiz")}</p>
                {SERVICES.map((s) => <Link key={s.id} href={`/${s.slug}`}>{tr(s.title)}</Link>)}
              </div>
              <div>
                <p>{tr("Metodlarımız")}</p>
                {METHODS.map((m) => <Link key={m.id} href={`/${m.slug}`}>{tr(m.title)}</Link>)}
                <Link className="all" href="/metodlar">{tr("Metodlarımız")}<Icon name="arrow-right" /></Link>
                <Link className="all" href="/xidmetler">{tr("Bütün xidmətlər")}<Icon name="arrow-right" /></Link>
              </div>
            </div>
          </div>
          {link("/valideynler", "Valideynlər üçün")}
          {link("/elaqe", "Əlaqə")}
          {link("/elanlar", "Elanlar və bloq", "in-menu")}
          {link("/destek", "Dəstək ol", "in-menu nav-donate")}
          <div className="in-menu nav-foot"><Link className="btn btn-main" href="/elaqe">{tr("Müraciət et")}</Link><p><Icon name="clock" />{hours}</p></div>
        </nav>
        <LanguagePicker />
        <Link className="btn btn-main btn-sm hdr-cta" href="/elaqe">{tr("Müraciət et")}</Link>
        <button type="button" className="burger" aria-label={tr(open ? "Menyunu bağla" : "Menyunu aç")} aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>
          <Icon name={open ? "x" : "list"} />
        </button>
      </div>
    </header>
  );
}
