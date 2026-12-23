"use client";

import { useRef, type ReactNode } from "react";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";
import { PhotoSlot } from "./PhotoSlot";

export function Band({ photo, children }: { photo?: boolean; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (!photo) return;
    gsap.matchMedia().add(MOTION_OK, () => {
      gsap.fromTo(frame.current, { clipPath: "inset(0% 14% 0% 14% round 64px 64px 0px 0px)" }, {
        clipPath: "inset(0% 0% 0% 0% round 0px 0px 0px 0px)",
        ease: "none",
        scrollTrigger: { trigger: frame.current, start: "top 95%", end: "top 25%", scrub: true },
      });
    });
  });
  return (
    <section className={photo ? "band has-photo" : "band"}>
      <div className="wrap band-row">{children}</div>
      {photo && <div ref={frame} className="band-photo"><PhotoSlot name="program" tint="#7b2ff7" sizes="100vw" depth={0.12} /></div>}
    </section>
  );
}
