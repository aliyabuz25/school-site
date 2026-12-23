"use client";

import Image from "next/image";
import { useRef, useState, type CSSProperties } from "react";
import { gsap, MOTION_OK, useGSAP } from "@/lib/motion";
import { useLang } from "@/i18n/LangProvider";
import { SLOTS, type SlotName } from "@/lib/slots";
import { useSite } from "./SiteProvider";

interface Props {
  name: SlotName;
  src?: string;
  alt?: string;
  sizes: string;
  className?: string;
  depth?: number;
  tint?: string;
  preload?: boolean;
  note?: boolean;
}

export function PhotoSlot({ name, src, alt, sizes, className = "", depth = 0.12, tint, preload, note = true }: Props) {
  const { tr } = useLang();
  const { files } = useSite();
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const candidates = [src, files[name]].filter((s): s is string => Boolean(s));
  const photo = candidates.find((s) => s !== failed);
  const slot = SLOTS[name];

  useGSAP(() => {
    if (!depth) return;
    gsap.matchMedia().add(MOTION_OK, () => {
      const shift = () => frame.current!.offsetHeight * depth;
      gsap.fromTo(layer.current, { y: () => -shift() }, {
        y: shift,
        ease: "none",
        scrollTrigger: { trigger: frame.current, start: "top bottom", end: "bottom top", scrub: true, invalidateOnRefresh: true },
      });
    });
  }, { dependencies: [depth] });

  const style = { "--depth": depth, ...(tint && { "--tint": tint }) } as CSSProperties;

  return (
    <div ref={frame} className={`slot ${className}`} style={style} data-slot={name} data-own={src ? "" : undefined}>
      <div ref={layer} className="slot-layer">
        {photo && (
          <Image
            src={photo}
            alt={alt ?? ""}
            fill
            sizes={sizes}
            preload={preload}
            unoptimized={photo === src || photo.startsWith("/uploads/")}
            onError={() => setFailed(photo)}
          />
        )}
      </div>
      {!photo && note && (
        <p className="slot-note">
          <b>{tr(slot.subject)}</b>
          <span>{slot.size[0]} × {slot.size[1]} px</span>
        </p>
      )}
    </div>
  );
}
