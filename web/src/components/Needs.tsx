"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useLang } from "@/i18n/LangProvider";
import { NEEDS, topic } from "@/lib/content";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";
import Link from "next/link";
import { Icon } from "./Icon";
import { Cutout, topicCutout } from "./Cutout";
import { useSite } from "./SiteProvider";

export function Needs() {
  const { tr } = useLang();
  const meta = useSite().cms.svcMeta;
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const need = NEEDS[active];

  const panel = useRef<HTMLDivElement>(null);
  const shown = useRef(active);

  useGSAP(() => {
    if (shown.current === active) return;
    shown.current = active;
    gsap.matchMedia().add(MOTION_OK, () => {
      gsap.from(".btn, .needs-art", { y: 34, scale: 0.94, autoAlpha: 0, duration: 0.45, ease: "back.out(1.8)", stagger: 0.07, clearProps: "all" });
    });
  }, { scope: panel, dependencies: [active] });

  function onKey(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (active + step + NEEDS.length) % NEEDS.length;
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="needs">
      <div className="needs-tabs" role="tablist" aria-label={tr("Uşağınızın ehtiyacı nədir?")} onKeyDown={onKey}>
        {NEEDS.map((n, i) => (
          <button
            key={n.title}
            ref={(el) => { tabs.current[i] = el; }}
            type="button"
            role="tab"
            id={`need-${i}`}
            aria-selected={i === active}
            aria-controls="need-panel"
            tabIndex={i === active ? 0 : -1}
            className="need"
            onClick={() => setActive(i)}
          >
            {tr(n.title)}
          </button>
        ))}
      </div>
      <div ref={panel} id="need-panel" role="tabpanel" aria-labelledby={`need-${active}`} className="needs-panel" style={{ "--tint": topic(need.links[0]).color } as CSSProperties}>
        <p className="needs-text">{tr(need.text)}</p>
        <p className="needs-over">{tr("Tövsiyə olunan xidmətlər")}</p>
        <div className="needs-links">
          {need.links.map((id) => {
            const s = topic(id);
            return <Link key={id} href={`/${s.slug}`} className="btn btn-white">{tr(meta?.[id]?.title || s.title)}<Icon name="arrow-right" /></Link>;
          })}
        </div>
        <Cutout key={active} name={topicCutout(need.links[0])} sizes="(max-width: 700px) 70vw, 420px" className="needs-art" />
      </div>
    </div>
  );
}
