"use client";

import Link from "next/link";
import { useLang } from "@/i18n/LangProvider";
import type { IconName } from "@/icons/names";
import { METHODS, SERVICES } from "@/lib/content";
import { Brand } from "./Brand";
import { Icon } from "./Icon";
import { Cutout } from "./Cutout";
import { useSite } from "./SiteProvider";

const PAGES = [["/haqqimizda", "Haqqımızda"], ["/mekan", "Məkanımız"], ["/qalereya", "Qalereya"], ["/reyler", "Valideyn rəyləri"],
  ["/proqramlar", "Proqramlarımız"], ["/valideynler", "Valideynlər üçün"], ["/elanlar", "Elanlar və bloq"], ["/destek", "Dəstək ol"]] as const;

export function Footer() {
  const { tr } = useLang();
  const { cms } = useSite();
  const { contact, brand = {}, social } = cms;

  return (
    <>
      <section className="cta">
        <div className="wrap cta-row">
          <div>
            <h2>{tr(brand.ctaTitle || "Uşağınıza ən yaxşı başlanğıcı verin")}</h2>
            <p className="lead">{tr(brand.ctaSub || "Müraciət edin, sizə zəng edək.")}</p>
            <div className="actions">
              <Link className="btn btn-main" href="/elaqe">{tr("Müraciət et")}</Link>
              {contact.whatsapp && <a className="btn btn-line" href={contact.whatsapp}><Icon name="whatsapp-logo" />WhatsApp</a>}
              {contact.tel && <a className="btn btn-line" href={contact.tel}><Icon name="phone" />{tr("Zəng edin")}</a>}
            </div>
          </div>
          <div className="cta-art"><Cutout name="aysel" sizes="220px" /><Cutout name="kid4" sizes="150px" /><Cutout name="kamran" sizes="220px" /></div>
        </div>
      </section>

      <footer>
        <div className="wrap">
          <div className="fcols">
            <div>
              <Brand />
              <p>{tr(brand.footerAbout || "Hər uşaq öz sürəti ilə böyüyür. Biz yanındayıq.")}</p>
              {social.length > 0 && (
                <ul className="social">
                  {social.map((s) => (
                    <li key={s.name}><a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={s.name}><Icon name={`${s.name.toLowerCase()}-logo` as IconName} /></a></li>
                  ))}
                </ul>
              )}
            </div>
            <div><h3>{tr("Səhifələr")}</h3><ul>{PAGES.map(([h, l]) => <li key={h}><Link href={h}>{tr(l)}</Link></li>)}</ul></div>
            <div><h3>{tr("Xidmətlərimiz")}</h3><ul>{SERVICES.map((s) => <li key={s.id}><Link href={`/${s.slug}`}>{tr(s.title)}</Link></li>)}</ul></div>
            <div>
              <h3>{tr("Metodlarımız")}</h3><ul>{METHODS.map((m) => <li key={m.id}><Link href={`/${m.slug}`}>{tr(m.title)}</Link></li>)}</ul>
              <h3>{tr("Əlaqə")}</h3>
              <ul>
                {contact.phone && <li><a href={contact.tel}>{contact.phone}</a></li>}
                {contact.email && <li><a href={`mailto:${contact.email}`}>{contact.email}</a></li>}
                {contact.address && <li>{tr(contact.address)}</li>}
                <li>{tr(contact.hours)}</li>
              </ul>
            </div>
          </div>
          <div className="fbottom">© {new Date().getFullYear()} inclo School. {tr("Bütün hüquqlar qorunur.")}</div>
        </div>
      </footer>
      {(contact.whatsapp || contact.tel) && (
        <div className="fab">
          {contact.tel && <a className="btn btn-main fab-call" href={contact.tel} aria-label={tr("Zəng edin")}><Icon name="phone" /></a>}
          {contact.whatsapp && <a className="btn btn-wa" href={contact.whatsapp} aria-label={tr("WhatsApp ilə yazın")}><Icon name="whatsapp-logo" /><span>WhatsApp</span></a>}
        </div>
      )}
    </>
  );
}
