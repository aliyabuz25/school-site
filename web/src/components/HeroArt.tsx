"use client";

import { useRef, type CSSProperties } from "react";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";
import type { SlotName } from "@/lib/slots";
import { Cutout, type CutoutName } from "./Cutout";
import { PhotoSlot } from "./PhotoSlot";
import { useSite } from "./SiteProvider";

interface Piece { name: CutoutName; x: number; y: number; w: number; z: number; drift?: boolean }

const STAGES: Piece[][] = [
  [
    { name: "p-window", x: 36, y: 30, w: 27, z: 0.1 }, { name: "p-shelf", x: 70, y: 9, w: 30, z: 0.15 }, { name: "p-plant", x: 2, y: 8, w: 17, z: 0.2 },
    { name: "t-aba", x: 7, y: 0, w: 80, z: 0.5 }, { name: "p-ball", x: 84, y: -5, w: 12, z: 1 }, { name: "p-star", x: 24, y: 63, w: 8, z: 0.9, drift: true },
  ],
  [
    { name: "p-bunting", x: 2, y: 59, w: 98, z: 0.1 }, { name: "p-plant", x: 86, y: 6, w: 16, z: 0.2 },
    { name: "crowd", x: 2, y: 0, w: 92, z: 0.5 }, { name: "p-blocks", x: -6, y: -7, w: 18, z: 1 },
  ],
  [
    { name: "p-window", x: 60, y: 32, w: 26, z: 0.1 }, { name: "p-cloud", x: 8, y: 60, w: 20, z: 0.8, drift: true }, { name: "p-plant", x: 84, y: 8, w: 18, z: 0.2 },
    { name: "t-erqo", x: 10, y: 0, w: 76, z: 0.5 }, { name: "p-rainbow", x: -2, y: -6, w: 24, z: 1 },
  ],
  [
    { name: "p-shelf", x: 0, y: 9, w: 31, z: 0.12 }, { name: "p-window", x: 42, y: 34, w: 25, z: 0.1 },
    { name: "family", x: 13, y: 0, w: 68, z: 0.5 }, { name: "p-phone", x: 83, y: -3, w: 16, z: 1 }, { name: "p-heart", x: 82, y: 50, w: 11, z: 0.9, drift: true },
  ],
];

export function HeroArt({ index, on, src, tint }: { index: number; on: boolean; src?: string; tint: string }) {
  const { real } = useSite();
  const stage = useRef<HTMLDivElement>(null);
  const slot = `hero-${index + 1}` as SlotName;
  const photo = src || real[slot];

  useGSAP(() => {
    if (photo || !on) return;
    gsap.matchMedia().add(MOTION_OK, () => {
      gsap.from(".piece-in", { y: 70, scale: 0.86, autoAlpha: 0, duration: 0.75, ease: "back.out(1.6)", stagger: 0.07 });
      const layers = gsap.utils.toArray<HTMLElement>(".piece-at", stage.current!).map((el, i) => {
        const { z } = STAGES[index][i];
        gsap.to(el, { yPercent: 0, y: z * 90, ease: "none", scrollTrigger: { trigger: stage.current, start: "top 20%", end: "bottom top", scrub: true } });
        return { z, x: gsap.quickTo(el, "x", { duration: 0.9, ease: "power3" }) };
      });
      const move = (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        const dx = e.clientX / window.innerWidth - 0.5;
        layers.forEach((l) => l.x(dx * -64 * l.z));
      };
      window.addEventListener("pointermove", move, { passive: true });
      return () => window.removeEventListener("pointermove", move);
    });
  }, { scope: stage, dependencies: [on, photo], revertOnUpdate: true });

  if (photo) return <div className="stage-photo"><PhotoSlot name={slot} src={src} tint={tint} preload={index === 0} sizes="(max-width: 900px) 90vw, 560px" /></div>;
  return (
    <div ref={stage} className="stage" data-slot={slot} aria-hidden="true">
      {STAGES[index].map((p, i) => (
        <div key={i} className="piece-at" style={{ left: `${p.x}%`, "--y": p.y, width: `${p.w}%` } as CSSProperties}>
          <div className="piece-in"><Cutout name={p.name} preload={index === 0} sizes={`(max-width: 900px) ${p.w}vw, ${Math.round(p.w * 7.2)}px`} className={p.drift ? "drift" : ""} /></div>
        </div>
      ))}
    </div>
  );
}
