"use client";

import { useRef, type ReactNode } from "react";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";

export function Float({ amount, className, children }: { amount: number; className?: string; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    gsap.matchMedia().add(MOTION_OK, () => {
      const y = () => amount * (window.innerWidth < 760 ? 0.4 : 1);
      gsap.fromTo(inner.current, { y }, {
        y: () => -y(),
        ease: "none",
        scrollTrigger: { trigger: frame.current, start: "top bottom", end: "bottom top", scrub: true, invalidateOnRefresh: true },
      });
    });
  }, { dependencies: [amount] });

  return (
    <div ref={frame} className={className}>
      <div ref={inner} className="float-inner">{children}</div>
    </div>
  );
}
