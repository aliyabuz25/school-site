import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";
export const PINNED = "(min-width: 1000px) and (min-height: 680px) and (prefers-reduced-motion: no-preference)";

export { gsap, ScrollTrigger, useGSAP };
