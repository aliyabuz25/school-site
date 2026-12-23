"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/i18n/LangProvider";
import { SLIDES } from "@/lib/content";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";
import { HeroArt } from "./HeroArt";
import { Icon } from "./Icon";
import { useSite } from "./SiteProvider";

const INTERVAL = 8000;

function Words({ text }: { text: string }) {
  return <>{text.split(/\s+/).filter(Boolean).map((w, i) => <span key={`${i}${w}`} className="word"><span>{w}</span> </span>)}</>;
}

export function Hero() {
  const { tr } = useLang();
  const { slides: fromCms } = useSite().cms;
  const [current, setCurrent] = useState(0);
  const [held, setHeld] = useState(false);
  const [stopped, setStopped] = useState(false);
  const root = useRef<HTMLElement>(null);

  const slides = SLIDES.map((s, i) => {
    const c = fromCms?.[i];
    const ownTitle = c?.title || c?.accent;
    return {
      ...s,
      eyebrow: c?.eyebrow || s.eyebrow,
      title: ownTitle ? c?.title ?? "" : s.title,
      accent: ownTitle ? c?.accent ?? "" : s.accent,
      lead: c?.lead || s.lead,
      image: c?.image,
    };
  });
  const go = (n: number) => setCurrent((n + slides.length) % slides.length);

  useEffect(() => {
    if (held || stopped || !window.matchMedia(MOTION_OK).matches) return;
    const t = setTimeout(() => setCurrent((c) => (c + 1) % SLIDES.length), INTERVAL);
    return () => clearTimeout(t);
  }, [current, held, stopped]);

  useGSAP(() => {
    gsap.matchMedia().add(MOTION_OK, () => {
      gsap.from(".slide.on .word > span", { yPercent: 110, rotate: 5, duration: 0.8, ease: "back.out(1.5)", stagger: 0.05 });
      gsap.from(".slide.on .lead, .slide.on .actions", { autoAlpha: 0, y: 16, duration: 0.5, delay: 0.3, stagger: 0.08 });
    });
  }, { scope: root, dependencies: [current], revertOnUpdate: true });

  return (
    <section
      ref={root}
      className="hero"
      data-slide={current}
      aria-roledescription="carousel"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className="wrap">
        <div className="slides">
          {slides.map((s, i) => {
            const Title = i === 0 ? "h1" : "h2";
            const title = `${tr(s.title)} ${tr(s.accent)}`;
            return (
              <div key={i} className={i === current ? "slide on" : "slide"} aria-hidden={i !== current}>
                <div className="slide-text">
                  <p className="eyebrow">{tr(s.eyebrow)}</p>
                  <Title className="display"><Words text={title} /></Title>
                  <p className="lead">{tr(s.lead)}</p>
                  <div className="actions">
                    <Link className="btn btn-main" href="/elaqe">{tr("Bizimlə danışın")}</Link>
                    <Link className="btn btn-line" href="/xidmetler">{tr("Xidmətlərə baxın")}</Link>
                  </div>
                </div>
                <HeroArt index={i} on={i === current} src={s.image} tint={s.color} />
              </div>
            );
          })}
        </div>
        <div className="hero-ctl">
          <button type="button" className="arr" aria-label={tr("Əvvəlki slayd")} onClick={() => go(current - 1)}><Icon name="caret-left" /></button>
          <button type="button" className="arr" aria-label={tr("Növbəti slayd")} onClick={() => go(current + 1)}><Icon name="caret-right" /></button>
          <button type="button" className="arr" aria-label={tr(stopped ? "Slaydları davam etdir" : "Slaydları dayandır")} onClick={() => setStopped(!stopped)}>
            <Icon name={stopped ? "play" : "pause"} />
          </button>
          <div className="dots" role="group" aria-label={tr("Slayd seçimi")}>
            {slides.map((s, i) => (
              <button key={i} type="button" aria-label={tr(s.eyebrow)} aria-current={i === current} onClick={() => go(i)} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
