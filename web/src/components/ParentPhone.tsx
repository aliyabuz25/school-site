"use client";

import { useRef } from "react";
import { useLang } from "@/i18n/LangProvider";
import type { IconName } from "@/icons/names";
import { FEED } from "@/lib/content";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";
import { Icon } from "./Icon";

const ICONS: IconName[] = ["house", "heartbeat", "chat-circle-dots", "fork-knife", "pill", "clipboard-text"];

export function ParentPhone() {
  const { tr } = useLang();
  const root = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    gsap.matchMedia().add(MOTION_OK, () => {
      gsap.from("li", { y: 30, autoAlpha: 0, duration: 0.5, ease: "back.out(1.6)", stagger: 0.16, scrollTrigger: { trigger: root.current, start: "top 70%", once: true } });
    });
  }, { scope: root });
  return (
    <div ref={root} className="phone">
      <div className="phone-top"><b>{tr("Bu gün")}</b><span>{tr("Nümunə")}</span></div>
      <ol>{FEED.map(([time, text], i) => <li key={time}><Icon name={ICONS[i]} /><div><time>{time}</time><p>{tr(text)}</p></div></li>)}</ol>
    </div>
  );
}
