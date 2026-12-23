"use client";

import { useRef, type FocusEvent, type ReactNode } from "react";
import { SERVICES } from "@/lib/content";
import { gsap, PINNED, ScrollTrigger, useGSAP } from "@/lib/motion";
import { ServiceCard } from "./blocks";

export function Services({ head }: { head: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const trigger = useRef<ScrollTrigger | null>(null);

  useGSAP(() => {
    gsap.matchMedia().add(PINNED, () => {
      const distance = () => track.current!.scrollWidth - track.current!.clientWidth;
      const tl = gsap.timeline({
        defaults: { ease: "none", duration: 1 },
        scrollTrigger: {
          trigger: section.current, start: "top 78px", end: () => `+=${distance()}`,
          pin: true, scrub: 0.6, invalidateOnRefresh: true, refreshPriority: 1,
        },
      });
      tl.to(".service-cell", { x: () => -distance() }, 0);
      tl.fromTo(".toy-art", { x: 14 }, { x: -14 }, 0);
      trigger.current = tl.scrollTrigger!;
      return () => { trigger.current = null; };
    });
  }, { scope: section });

  function onFocus(e: FocusEvent<HTMLDivElement>, i: number) {
    const st = trigger.current;
    if (!st || !e.target.matches(":focus-visible")) return;
    window.scrollTo({ top: st.start + (st.end - st.start) * (i / (SERVICES.length - 1)), behavior: "instant" });
  }

  return (
    <section ref={section} className="sec services-sec">
      <div className="wrap">{head}</div>
      <div ref={track} className="services">
        {SERVICES.map((s, i) => (
          <div key={s.id} className="service-cell" onFocus={(e) => onFocus(e, i)}><ServiceCard service={s} /></div>
        ))}
      </div>
    </section>
  );
}
