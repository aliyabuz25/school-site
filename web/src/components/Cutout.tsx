"use client";

import Image from "next/image";
import SIZES from "@/lib/figures.json";
import type { SlotName } from "@/lib/slots";
import { PhotoSlot } from "./PhotoSlot";
import { useSite } from "./SiteProvider";

export type CutoutName = keyof typeof SIZES;

export function Cutout({ name, sizes, className = "", preload, slot }: { name: CutoutName; sizes: string; className?: string; preload?: boolean; slot?: SlotName }) {
  const own = useSite().cms.images?.[name];
  const [width, height] = SIZES[name];
  return <Image className={`cutout ${className}`} data-art={name} data-slot={slot} src={own || `/images/figures/${name}.webp`} unoptimized={Boolean(own)} style={own ? { aspectRatio: `${width}/${height}`, objectFit: "contain" } : undefined} alt="" width={width} height={height} sizes={sizes} preload={preload} />;
}

export function Art({ slot, src, cutout, alt, sizes, preload, className = "" }: { slot: SlotName; src?: string; cutout: CutoutName; alt?: string; sizes: string; preload?: boolean; className?: string }) {
  const { real } = useSite();
  return src || real[slot]
    ? <PhotoSlot name={slot} src={src} alt={alt} sizes={sizes} preload={preload} depth={0.08} className={`art-photo ${className}`} />
    : <Cutout name={cutout} slot={slot} sizes={sizes} preload={preload} className={className} />;
}

export const topicCutout = (id: SlotName) => id.replace(/^[xm]-/, "t-") as CutoutName;
