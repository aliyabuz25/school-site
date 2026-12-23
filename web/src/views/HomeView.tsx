"use client";

import Link from "next/link";
import { Band } from "@/components/Band";
import { Benefits, FaqSection, Head, Leaders, MethodCards, PostCard, PromiseBlocks, Section, Statements, Team } from "@/components/blocks";
import { Cutout } from "@/components/Cutout";
import { Float } from "@/components/Float";
import { Hero } from "@/components/Hero";
import { Needs } from "@/components/Needs";
import { Page } from "@/components/Page";
import { PhotoSlot } from "@/components/PhotoSlot";
import { Services } from "@/components/Services";
import { useSite } from "@/components/SiteProvider";
import { useLang } from "@/i18n/LangProvider";
import type { Post } from "@/lib/cms";
import { BENEFITS, FACTS, FAQS, GALLERY, PROMISE, TRUST } from "@/lib/content";
import type { SlotName } from "@/lib/slots";

const HOME_ROLES = ["Direktor", "ABA terapevt", "Loqoped", "Psixoloq"];

export function HomeView({ posts }: { posts: Post[] }) {
  const { tr } = useLang();
  const { cms } = useSite();

  const room = (i: number, className: string) => {
    const caption = cms.gallery?.[i]?.caption || GALLERY[i];
    return (
      <figure className={className}>
        <PhotoSlot name={`gallery-${i + 1}` as SlotName} src={cms.gallery?.[i]?.image} alt={tr(caption)} tint={["#ab47bc", "#2f9be0", "#26a69a", "#f5a623"][i]} sizes="(max-width: 760px) 100vw, 400px" depth={0.14} />
        <figcaption>{tr(caption)}</figcaption>
      </figure>
    );
  };

  return (
    <Page>
      <Hero />

      <div className="facts-floor">
        <dl className="wrap facts">
          {(cms.facts?.length ? cms.facts : FACTS).map((f) => <div key={f.label}><dt>{tr(f.label)}</dt><dd>{tr(f.value)}</dd></div>)}
        </dl>
      </div>

      <Section>
        <div className="about">
          <div className="about-photos">
            <PhotoSlot name="about" alt={tr("Komandamız dərsdə")} sizes="(max-width: 900px) 90vw, 480px" depth={0.14} className="about-main" />
            <Float amount={40} className="about-detail"><Cutout name="kid2" sizes="230px" /></Float>
          </div>
          <div>
            <h2><span className="over">{tr("Haqqımızda")} </span>{tr("Autizm və uşaq inkişafı")} {tr("mərkəzi")}</h2>
            <p className="lead">{tr("Inclo School — hər uşağın fərqliliyinin dəyər gördüyü, potensialının kəşf edildiyi və inkişafının dəstəkləndiyi bir məkandır.")}</p>
            <ul className="points">{TRUST.slice(0, 2).map(([t, p]) => <li key={t}><h3>{tr(t)}</h3><p>{tr(p)}</p></li>)}</ul>
            <div className="actions"><Link className="btn btn-line" href="/haqqimizda">{tr("Ətraflı")}</Link></div>
          </div>
        </div>
      </Section>

      <Section tone="white"><Head eyebrow="Bizim vədimiz" title="Premium qayğı, hər gün" /><PromiseBlocks items={PROMISE} /></Section>

      <Services head={<Head eyebrow="Xidmətlərimiz" title="Terapiya istiqamətləri" sub="Hər xidmətin öz səhifəsi var: nəyi inkişaf etdirir, kimlər üçündür, necə keçir." more={{ href: "/xidmetler", label: "Bütün xidmətlər" }} />} />

      <Section tone="white"><Head eyebrow="Ehtiyaca görə" title="Uşağınızın ehtiyacı nədir?" sub="Narahatlığınızı seçin, uyğun xidmətləri göstərək." /><Needs /></Section>

      <Section tone="lilac"><Head eyebrow="Metodlarımız" title="Sübuta əsaslanan yanaşmalar" sub="Hər uşağın planı qiymətləndirmə alətləri və sübuta əsaslanan metodlar üzərində qurulur." more={{ href: "/metodlar", label: "Metodlarımız" }} /><MethodCards /></Section>

      <Band photo>
        <div>
          <h2><span className="over">{tr("Proqramımız")} </span>{tr("Tam gün proqramı")}</h2>
          <p className="lead">{tr("Uşağınız bütün günü mütəxəssislərin yanında, fərdi plan üzrə keçirir.")}</p>
          <div className="actions"><Link className="btn btn-white" href="/proqramlar">{tr("Günün rejiminə baxın")}</Link></div>
        </div>
        <Benefits items={BENEFITS} />
      </Band>

      <Section><div className="aside"><Head eyebrow="Niyə inclo" title="Bizə niyə güvənirlər" /><Statements items={TRUST} /></div></Section>
      <Section><Head eyebrow="Rəhbərlik" title="Peşəkar komanda" /><Leaders /></Section>
      <Section tone="white"><Head eyebrow="Komandamız" title="Uşağınızın dostları" more={{ href: "/haqqimizda", label: "Haqqımızda" }} /><Team roles={HOME_ROLES} max={8} /></Section>

      <Section>
        <Head eyebrow="Məkanımız" title="Uşaq üçün qurulmuş məkan" more={{ href: "/qalereya", label: "Qalereya" }} />
        <div className="rooms">
          <Float amount={-24}>{room(0, "room tall")}</Float>
          <Float amount={36} className="rooms-mid">{room(1, "room")}{room(2, "room")}</Float>
          <Float amount={-24}>{room(3, "room tall")}</Float>
        </div>
      </Section>

      <Section tone="white">
        <Head eyebrow="Elanlar və bloq" title="Bizdə nə var, nə yox" more={{ href: "/elanlar", label: "Hamısı" }} />
        {posts.length ? <div className="news lead-first">{posts.map((p, i) => <PostCard key={p.slug} post={p} wide={i === 0} />)}</div> : <p className="sub">{tr("Hələ elan yoxdur.")}</p>}
      </Section>

      <FaqSection eyebrow="Soruşursunuz" title="Tez-tez verilən suallar" items={cms.faqs?.length ? cms.faqs.map((f) => [f.q, f.a]) : FAQS} />
    </Page>
  );
}
