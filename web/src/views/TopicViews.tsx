"use client";

import Link from "next/link";
import { ContactBlock } from "@/components/ContactBlock";
import { Benefits, FaqSection, Head, MethodCards, PageHead, Section, ServiceGrid, Steps, Trio } from "@/components/blocks";
import { Band } from "@/components/Band";
import { Cutout, topicCutout } from "@/components/Cutout";
import { Icon } from "@/components/Icon";
import { Page } from "@/components/Page";
import { PhotoSlot } from "@/components/PhotoSlot";
import { useSite } from "@/components/SiteProvider";
import { useLang } from "@/i18n/LangProvider";
import { BENEFITS, EXTRA_FAQ, GALLERY, methodBySlug, SERVICES, serviceBySlug, SESSION, TIPS, topic, type Method, type Service } from "@/lib/content";
import { localized } from "@/lib/format";
import type { SlotName } from "@/lib/slots";

function Intro({ item, eyebrow, parent }: { item: Service | Method; eyebrow: string; parent: { href: string; label: string } }) {
  const { tr } = useLang();
  const { svcMeta, contact } = useSite().cms;
  const own = svcMeta?.[item.id];
  const title = own?.title || item.title;
  return (
    <PageHead crumbs={[parent]} current={title} eyebrow={eyebrow} title={title} lead={own?.intro || item.intro} photo={item.id} src={own?.image} color={item.color} cutout={topicCutout(item.id)}>
      <div className="actions">
        <Link className="btn btn-main" href="/elaqe">{tr("Qiymətləndirməyə yazılın")}</Link>
        {contact.tel && <a className="btn btn-line" href={contact.tel}><Icon name="phone" />{tr("Zəng edin")}</a>}
        {contact.whatsapp && <a className="btn btn-line" href={contact.whatsapp}><Icon name="whatsapp-logo" />WhatsApp</a>}
      </div>
    </PageHead>
  );
}

function MoreInfo({ item }: { item: Service | Method }) {
  const { lang, tr } = useLang();
  const text = localized(useSite().cms.svcInfo?.[item.id] ?? {}, "body", lang).trim();
  if (!text) return null;
  const blocks: (string | string[])[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const bullet = line.match(/^[-•]\s+(.*)/)?.[1];
    const last = blocks.at(-1);
    if (!bullet) blocks.push(line);
    else if (Array.isArray(last)) last.push(bullet);
    else blocks.push([bullet]);
  }
  return (
    <Section tone="white">
      <Head eyebrow="Ətraflı məlumat" title={item.title} />
      <div className="prose">
        {blocks.map((b, i) => (Array.isArray(b) ? <ul key={i}>{b.map((x) => <li key={x}>{x}</li>)}</ul> : <p key={i}>{b}</p>))}
      </div>
    </Section>
  );
}

function BuildsAndWho({ title, builds, who }: { title: string; builds: string[]; who: string[] }) {
  const { tr } = useLang();
  return (
    <Section tone="lilac">
      <div className="two">
        <div><h2>{tr(title)}</h2><ul className="ticks">{builds.map((b) => <li key={b}>{tr(b)}</li>)}</ul></div>
        <div><h2>{tr("Kimlər üçündür")}</h2><ul className="ticks who">{who.map((w) => <li key={w}>{tr(w)}</li>)}</ul></div>
      </div>
    </Section>
  );
}

const COMPARED = ["x-aba", "x-nitq", "x-erqo", "x-sensor", "x-psixo", "x-qrup"] as const;

export function ServiceView({ slug }: { slug: string }) {
  const { tr } = useLang();
  const s = serviceBySlug(slug)!;
  const others = COMPARED.filter((id) => id !== s.id).slice(0, 3).map((id) => topic(id) as Service);
  return (
    <Page>
      <Intro item={s} eyebrow="Xidmətlərimiz" parent={{ href: "/xidmetler", label: "Xidmətlərimiz" }} />
      <MoreInfo item={s} />
      <BuildsAndWho title={s.buildsTitle} builds={s.builds} who={s.who} />
      <Section><Head eyebrow="Metodlarımız" title="İşlətdiyimiz metodlar" /><MethodCards ids={s.methods} /></Section>
      <Section tone="white">
        <Head eyebrow="Xidmətlərin fərqi" title="Terapiya istiqamətləri" />
        <div className="compare">
          {[s, ...others].map((o, i) => {
            const body = <><h3>{tr(o.title)}{i === 0 && <em> {tr("Bu səhifə")}</em>}</h3><p><b>{tr("Diqqət mərkəzi")}</b> {tr(o.focus)}</p>{i > 0 && <Icon name="arrow-right" />}</>;
            const style = { "--tint": o.color } as React.CSSProperties;
            return i === 0 ? <div key={o.id} className="me" style={style}>{body}</div> : <Link key={o.id} href={`/${o.slug}`} style={style}>{body}</Link>;
          })}
        </div>
      </Section>
      <Section><Head eyebrow="inclo-da necə keçir" title={s.title} /><Steps /></Section>
      <Section tone="white">
        <div className="session">
          <div><Head eyebrow="Bir seans necə keçir" title={s.title} /><Cutout name={topicCutout(s.id)} sizes="(max-width: 900px) 80vw, 420px" /></div>
          <ol className="line">{SESSION.map(([t, p]) => <li key={t}><h3>{tr(t)}</h3><p>{tr(p)}</p></li>)}</ol>
        </div>
      </Section>
      <Section tone="lilac">
        <Head eyebrow="Valideyn üçün məsləhətlər" title="Evdə də davam edir" sub="Seans qeydlərini valideyn platformasında görürsünüz, mütəxəssis evdə davam etdirmək üçün tapşırıqlar verir." />
        <Trio items={TIPS} icons={["heart", "house", "star"]} />
      </Section>
      <Band>
        <div>
          <h2><span className="over">{tr("Niyə inclo-nu seçməli")} </span>{tr(s.title)}</h2>
          <div className="actions"><Link className="btn btn-white" href="/elaqe">{tr("Qiymətləndirməyə yazılın")}</Link></div>
        </div>
        <Benefits items={BENEFITS} />
      </Band>
      <Section tone="white">
        <Head eyebrow="Məkanımız" title="Uşaq üçün qurulmuş məkan" />
        <div className="gal3">
          {GALLERY.slice(0, 3).map((g, i) => (
            <figure key={g} className="room"><PhotoSlot name={`gallery-${i + 1}` as SlotName} alt={tr(g)} tint={s.color} sizes="(max-width: 760px) 90vw, 400px" depth={0.1} /><figcaption>{tr(g)}</figcaption></figure>
          ))}
        </div>
      </Section>
      <FaqSection eyebrow="Tez-tez verilən suallar" title={s.title} items={[...s.faq, ...EXTRA_FAQ]} />
      <Section tone="white">
        <Head eyebrow="Digər xidmətlər" title="Terapiya istiqamətləri" more={{ href: "/xidmetler", label: "Bütün xidmətlər" }} />
        <ServiceGrid items={others} />
      </Section>
      <ContactBlock interest={s.title} source={s.id} tone="lilac" />
    </Page>
  );
}

export function MethodView({ slug }: { slug: string }) {
  const m = methodBySlug(slug)!;
  return (
    <Page>
      <Intro item={m} eyebrow={m.text} parent={{ href: "/metodlar", label: "Metodlarımız" }} />
      <MoreInfo item={m} />
      <BuildsAndWho title={m.principlesTitle} builds={m.principles} who={m.who} />
      <Section><Head eyebrow="inclo-da necə keçir" title={m.title} /><Steps items={m.steps} /></Section>
      <Section tone="white">
        <Head eyebrow="Hansı xidmətlərdə işlədilir" title={m.title} more={{ href: "/xidmetler", label: "Bütün xidmətlər" }} />
        <ServiceGrid items={m.used.map((id) => topic(id) as Service)} />
      </Section>
      <FaqSection eyebrow="Tez-tez verilən suallar" title={m.title} items={[...m.faq, EXTRA_FAQ[0]]} tone="lilac" />
      <ContactBlock interest={m.title} source={m.id} />
    </Page>
  );
}
