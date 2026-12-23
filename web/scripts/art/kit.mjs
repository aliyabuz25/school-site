let uid = 0;
const id = () => `i${uid++}`;
const f = (n) => Math.round(n * 10) / 10;
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (a) => "#" + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
export const dark = (c, t = 0.34) => mix(c, "#4a1f5c", t);
export const light = (c, t = 0.4) => mix(c, "#fff2cf", t);

export const P = {
  violet: "#7a4be0", lilac: "#bfa0f5", coral: "#f0705a", rose: "#f28bae", sun: "#f7b83c", cream: "#fff1dc", white: "#fffaf3",
  sky: "#58aee6", blue: "#3f7fd6", navy: "#33406f", teal: "#2ba193", leaf: "#62b56b", mint: "#a5dcbc", wood: "#e3a263", ink: "#2c1c33",
  s1: "#fbd6ba", s2: "#f3c099", s3: "#dd9f70", s4: "#fde2cf", black: "#30202f", brown: "#5e3526", ginger: "#c9653a", honey: "#e3a04c", ash: "#8a5a3c",
};

const spray = (color, blur) => {
  const n = id();
  return [n, `<filter id="${n}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">
<feGaussianBlur in="SourceAlpha" stdDeviation="${blur}" result="b"/>
<feTurbulence type="fractalNoise" baseFrequency=".62" numOctaves="2" seed="7"/>
<feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.5 1.5 0 0 -1" result="n"/>
<feComposite in="b" in2="n" operator="arithmetic" k1="0" k2="1.5" k3="1" k4="-1"/>
<feComponentTransfer result="m"><feFuncA type="linear" slope="2.4" intercept="-.12"/></feComponentTransfer>
<feFlood flood-color="${color}"/><feComposite in2="m" operator="in"/></filter>`];
};

export function shape(d, color, { k = 16, over = "", sh = 0.5, hl = 0.55, plain } = {}) {
  const c = id();
  const lum = rgb(color).reduce((a, v) => a + v, 0) / 765;
  const [fs, fd] = spray(over && !plain ? "#5b2a74" : dark(color, lum > 0.88 ? 0.2 : 0.34), k * 0.5), [ls, ld] = spray(over && !plain ? "#fff4dc" : light(color), k * 0.5);
  if (over && !plain) { sh *= 0.62; hl *= 0.5; }
  return `<defs><clipPath id="${c}"><path d="${d}"/></clipPath>${sh ? fd : ""}${hl ? ld : ""}</defs><g clip-path="url(#${c})"><path d="${d}" fill="${color}"/>${over}
${hl ? `<g filter="url(#${ls})" opacity="${hl}"><path d="${d}" fill="none" stroke="#000" stroke-width="${k * 1.1}" transform="translate(${f(-k * 0.35)} ${f(-k * 0.4)})"/></g>` : ""}
${sh ? `<g filter="url(#${fs})" opacity="${sh}"><path d="${d}" fill="none" stroke="#000" stroke-width="${k * 1.7}" transform="translate(${f(k * 0.55)} ${f(k * 0.6)})"/></g>` : ""}</g>`;
}
export const flat = (d, color, o = 1) => `<path d="${d}" fill="${color}" opacity="${o}"/>`;
export const line = (d, color, w = 4, o = 1) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;
export const at = (x, y, inner, s = 1, r = 0, flip = false) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${r}) scale(${flip ? -s : s} ${s})">${inner}</g>`;
export const ell = (x, y, a, b = a) => `M${f(x - a)},${f(y)}a${a},${b} 0 1 0 ${2 * a},0a${a},${b} 0 1 0 ${-2 * a},0Z`;
export const rr = (x, y, w, h, r) => `M${x + r},${y}h${w - 2 * r}q${r},0 ${r},${r}v${h - 2 * r}q0,${r} ${-r},${r}h${-(w - 2 * r)}q${-r},0 ${-r},${-r}v${-(h - 2 * r)}q0,${-r} ${r},${-r}Z`;
export function limb([x0, y0], [cx, cy], [x1, y1], w0, w1, t0 = 0, t1 = 1) {
  const L = [], R = [], N = 14;
  for (let i = 0; i <= N; i++) {
    const t = t0 + (t1 - t0) * (i / N), u = 1 - t;
    const x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy), l = Math.hypot(dx, dy) || 1;
    const w = (w0 + (w1 - w0) * t) / 2;
    L.push([x - (dy / l) * w, y + (dx / l) * w]); R.unshift([x + (dy / l) * w, y - (dx / l) * w]);
  }
  const p = ([x, y]) => `${f(x)},${f(y)}`, ra = f((w0 + (w1 - w0) * t0) / 2), rb = f((w0 + (w1 - w0) * t1) / 2);
  return `M${L.map(p).join("L")}A${rb},${rb} 0 0 0 ${p(R[0])}L${R.slice(1).map(p).join("L")}A${ra},${ra} 0 0 0 ${p(L[0])}Z`;
}
const shadowOf = (w) => { const [n, d] = spray("#4a1f5c", 7); return `<defs>${d}</defs><g filter="url(#${n})" opacity=".26"><ellipse cx="6" cy="2" rx="${w}" ry="${f(w * 0.1)}"/></g>`; };
export const shadow = (x, y, w) => at(x, y, shadowOf(w));

const HEAD = "M0,-74C50,-74 80,-42 80,2C80,48 48,74 0,74C-48,74 -80,48 -80,2C-80,-42 -50,-74 0,-74Z";
const capWith = (inner) => `M-83,8C-98,-60 -56,-101 0,-99C56,-101 98,-60 83,8${inner}Z`;
const FRINGE = {
  side: "C80,-12 76,-28 64,-34C36,-30 4,-36 -14,-54C-22,-34 -50,-24 -66,-20C-74,-12 -76,-2 -83,8",
  bangs: "C78,-4 76,-16 70,-22Q54,-12 42,-25Q24,-10 6,-26Q-14,-10 -30,-25Q-48,-11 -68,-22C-76,-14 -78,-4 -83,8",
  part: "C78,-26 48,-46 6,-66C-34,-46 -76,-30 -83,8",
  high: "C80,-20 66,-46 36,-52C10,-44 -30,-46 -52,-46C-70,-36 -78,-18 -83,8",
};
const strands = (c, list) => list.map((d) => line(d, dark(c, 0.3), 3, 0.45)).join("") ;
const shine = (c) => line("M-52,-70Q-24,-90 14,-88", light(c, 0.5), 6, 0.55);
const curls = (pts, c) => pts.map(([x, y, r]) => shape(ell(x, y, r), c, { k: 13, sh: 0.45, hl: 0.4 })).join("");
const curl = (x, y, r, c) => line(`M${x - r * 0.4},${y + r * 0.1}a${r * 0.4},${r * 0.4} 0 1 1 ${r * 0.5},${r * 0.35}`, dark(c, 0.35), 3, 0.5);

const HAIR = {
  bun: (c) => ({
    back: shape(ell(4, -112, 37, 34), c, { k: 14 }) + line("M-14,-122Q4,-138 24,-120", dark(c), 3, 0.5) + line("M-12,-106Q8,-94 28,-108", dark(c), 3, 0.4),
    front: shape(capWith(FRINGE.part), c, { plain: 1, over: strands(c, ["M4,-66C-10,-84 -8,-96 -4,-100", "M10,-68C44,-66 70,-44 80,-20", "M-6,-64C-44,-58 -70,-40 -80,-14"]) + shine(c) }),
  }),
  long: (c) => ({
    back: shape("M-84,-30C-112,40 -108,110 -112,150C-96,176 -58,168 -40,160L40,160C58,168 96,176 112,150C108,110 112,40 84,-30Z", c, { k: 22, plain: 1, over: strands(c, ["M-92,20C-100,80 -92,120 -88,160", "M92,20C100,80 92,120 88,160", "M-74,60C-76,110 -70,130 -64,166", "M74,60C76,110 70,130 64,166"]) }),
    front: shape(capWith(FRINGE.side), c, { plain: 1, over: strands(c, ["M-14,-56C-6,-76 0,-88 6,-98", "M0,-50C34,-46 62,-46 80,-10", "M-24,-44C-54,-40 -72,-26 -82,-6"]) + shine(c) }),
  }),
  bob: (c) => ({
    back: shape("M-86,-24C-108,24 -104,58 -98,84C-70,98 -40,84 -30,72L30,72C40,84 70,98 98,84C104,58 108,24 86,-24Z", c, { k: 20 }),
    front: shape(capWith(FRINGE.bangs), c, { plain: 1, over: strands(c, ["M42,-26C44,-56 34,-80 22,-96", "M6,-28C4,-56 2,-80 2,-98", "M-30,-27C-36,-56 -28,-80 -18,-96", "M70,-24C78,-50 60,-78 50,-86", "M-68,-24C-76,-50 -62,-76 -52,-84"]) + shine(c) }),
  }),
  short: (c) => ({
    back: "",
    front: shape("M-83,4C-100,-52 -72,-92 -34,-96C-10,-116 48,-112 66,-86C94,-72 94,-28 83,4C78,-10 76,-26 66,-36C44,-34 -6,-32 -30,-58C-38,-40 -58,-32 -70,-26C-76,-16 -77,-6 -83,4Z", c, { plain: 1, over: strands(c, ["M-30,-58C-18,-78 4,-92 24,-96", "M-6,-46C16,-54 44,-62 72,-62", "M-50,-40C-58,-58 -54,-72 -44,-82"]) + shine(c) }),
  }),
  tuft: (c) => ({
    back: "",
    front: shape("M-83,6C-96,-56 -62,-94 -18,-97C-22,-118 0,-130 18,-124C8,-116 12,-106 20,-99C64,-96 96,-58 83,6C78,-22 64,-44 34,-50C6,-42 -36,-46 -54,-42C-72,-32 -77,-14 -83,6Z", c, { plain: 1, over: strands(c, ["M4,-48C0,-70 2,-88 6,-104", "M40,-50C40,-70 32,-84 26,-94", "M-32,-46C-36,-66 -26,-82 -20,-92"]) + shine(c) }),
  }),
  curly: (c) => {
    const pts = [[-78, -18, 25], [-72, -52, 29], [-44, -82, 31], [-6, -94, 33], [36, -86, 32], [68, -58, 30], [79, -20, 25], [-24, -62, 25], [16, -62, 26], [48, -48, 21], [-54, -42, 21]];
    return { back: shape(ell(0, -30, 90, 74), dark(c, 0.15), { k: 18, hl: 0 }), front: curls(pts, c) + pts.map(([x, y, r]) => curl(x, y, r, c)).join("") };
  },
  pigtails: (c) => {
    const tail = (s) => shape(`M${s * 72},-26C${s * 116},-46 ${s * 138},4 ${s * 124},52C${s * 118},78 ${s * 100},84 ${s * 96},66C${s * 84},40 ${s * 80},8 ${s * 72},-26Z`, c, { k: 14, plain: 1, over: strands(c, [`M${s * 84},-14C${s * 108},10 ${s * 112},40 ${s * 108},70`]) });
    return { back: tail(1) + tail(-1), front: shape(capWith(FRINGE.bangs), c, { plain: 1, over: strands(c, ["M42,-26C44,-56 34,-80 22,-96", "M-30,-27C-36,-56 -28,-80 -18,-96", "M6,-28C4,-56 2,-80 2,-98"]) + shine(c) }) + [1, -1].map((s) => shape(ell(s * 82, -28, 11), P.sun, { k: 6 })).join("") };
  },
  puffs: (c) => {
    const puff = (s) => curls([[s * 74, -84, 34], [s * 98, -70, 22], [s * 52, -106, 21], [s * 86, -108, 21]], c) + curl(s * 74, -86, 30, c) + curl(s * 94, -72, 18, c);
    return { back: puff(1) + puff(-1), front: shape(capWith(FRINGE.part), c, { plain: 1, over: strands(c, ["M4,-66C2,-80 2,-90 2,-100", "M20,-62C44,-66 62,-70 74,-66", "M-12,-62C-40,-66 -58,-70 -72,-66"]) + shine(c) }) };
  },
};

function face({ skin, look = 0, eyes = "open", mouth = "smile", glasses, brow = 0, beard, hair }) {
  const x = look * 13, line2 = dark(skin, 0.5), out = [];
  const [bn, bd] = spray("#f0607a", 7);
  out.push(`<defs>${bd}</defs><g filter="url(#${bn})" opacity=".5"><ellipse cx="${-47 + x}" cy="26" rx="17" ry="12"/><ellipse cx="${47 + x}" cy="26" rx="17" ry="12"/></g>`);
  if (beard) out.push(shape("M-80,2C-78,30 -72,34 -56,30C-40,14 40,14 56,30C72,34 78,30 80,2C84,56 48,84 0,84C-48,84 -84,56 -80,2Z", beard, { k: 12 }));
  for (const s of [-1, 1]) {
    const ex = s * 30 + x;
    if (eyes === "open") out.push(flat(ell(ex, 3, 8.6, 11), P.ink) + flat(ell(ex + 3, -1.5, 3), "#fff") + flat(ell(ex - 2.6, 7, 1.5), "#fff", 0.8));
    else out.push(line(`M${ex - 11},6Q${ex},-8 ${ex + 11},6`, P.ink, 5));
    out.push(line(`M${ex - 10},${-19 - brow + (s < 0 ? 3 : 0)}Q${ex},${-26 - brow} ${ex + 10},${-19 - brow + (s > 0 ? 3 : 0)}`, dark(hair, 0.2), 4.5, 0.85));
  }
  out.push(line(`M${x * 1.35 - 5},19Q${x * 1.35},25 ${x * 1.35 + 5},19`, line2, 4, 0.8));
  if (mouth === "open") out.push(flat(`M${x - 17},36Q${x},40 ${x + 17},36Q${x + 15},58 ${x},58Q${x - 15},58 ${x - 17},36Z`, "#8c2f45") + flat(`M${x - 10},52Q${x},43 ${x + 10},52Q${x},61 ${x - 10},52Z`, "#f27c86"));
  else if (mouth === "o") out.push(flat(ell(x, 45, 7, 8.5), "#8c2f45"));
  else out.push(line(`M${x - 13},39Q${x},52 ${x + 13},39`, "#8c3a4a", 4.6));
  if (glasses) out.push([-1, 1].map((s) => flat(ell(s * 30 + x, 3, 21), "#ffffff", 0.22) + line(ell(s * 30 + x, 3, 21), glasses, 5)).join("") + line(`M${x - 9},1Q${x},-5 ${x + 9},1`, glasses, 5) + line(`M${x - 51},0L-78,-6`, glasses, 5) + line(`M${x + 51},0L78,-6`, glasses, 5));
  return out.join("");
}

const stripes = (color, y0, y1, step, w = 9) => { let o = ""; for (let y = y0; y < y1; y += step) o += line(`M-140,${y}Q0,${y + 12} 140,${y}`, color, w); return o; };
const dots = (color, y0, y1) => { let o = "", r = 0; for (let y = y0; y < y1; y += 24, r++) for (let x = -110 + (r % 2) * 15; x < 120; x += 30) o += flat(ell(x, y, 4.2), color); return o; };
const PATTERN = { stripes: (c, t) => stripes(c, -t + 34, 0, 25), dots: (c, t) => dots(c, -t + 20, 60), heart: (c, t) => at(0, -t * 0.56, flat("M0,16C-26,-2 -18,-22 -4,-16Q0,-14 0,-9Q0,-14 4,-16C18,-22 26,-2 0,16Z", c), 1.15), star: (c, t) => at(0, -t * 0.55, star(24, c)) };
export const star = (r, c) => { let d = ""; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.52 : r; d += `${i ? "L" : "M"}${f(Math.cos(a) * q)},${f(Math.sin(a) * q)}`; } return `<path d="${d}Z" fill="${c}" stroke="${c}" stroke-width="${r * 0.25}" stroke-linejoin="round"/>`; };
const shoe = (c) => shape("M-20,-26Q-22,2 -18,4H34Q44,2 40,-10Q30,-20 16,-22Q10,-32 -20,-26Z", c, { k: 9 }) + shape(rr(-21, -3, 63, 11, 5), P.white, { k: 5, sh: 0.3 }) + line("M8,-17L16,-9M1,-20L8,-11", "#fff", 3.5, 0.9);

export function person(o) {
  const kid = o.kid, H = kid ? 0.9 : 1, w = o.wear, skin = o.skin, hair = HAIR[o.hair](o.hairColor);
  const leg = o.legs ?? (kid ? 72 : 144), t = kid ? 104 : 154, s = kid ? 49 : 62, m = kid ? 52 : 60, aw = kid ? 32 : 40;
  const sit = o.sit, hip = sit ? -34 : -leg - 10;
  const L = o.left ?? [-s - 26, -14, -s - 40, -t * 0.55], R = o.right ?? [s + 26, -14, s + 40, -t * 0.55];
  const dress = w.kind === "dress";
  const top = dress ? `M${-m - 26},${kid ? 26 : 46}C${-m - 6},${-t * 0.3} ${-s},${-t * 0.5} ${-s},${-t * 0.72}Q${-s},${-t} ${-s * 0.42},${-t}H${s * 0.42}Q${s},${-t} ${s},${-t * 0.72}C${s},${-t * 0.5} ${m + 6},${-t * 0.3} ${m + 26},${kid ? 26 : 46}Q0,${kid ? 42 : 64} ${-m - 26},${kid ? 26 : 46}Z`
    : `M${-m},2C${-m - 5},${-t * 0.35} ${-s},${-t * 0.5} ${-s},${-t * 0.72}Q${-s},${-t} ${-s * 0.42},${-t}H${s * 0.42}Q${s},${-t} ${s},${-t * 0.72}C${s},${-t * 0.5} ${m + 5},${-t * 0.35} ${m},2Q0,16 ${-m},2Z`;
  const sleeve = w.sleeve ?? w.top;
  const arm = (a, side) => {
    const p0 = [side * (s - aw * 0.42), -t + aw * 0.62], c = [a[2], a[3]], p2 = [a[0], a[1]], ang = (Math.atan2(p2[1] - c[1], p2[0] - c[0]) * 180) / Math.PI;
    const hand = at(p2[0], p2[1], flat(limb([0, -6], [5, -17], [10, -21], 12, 10), dark(skin, 0.07)) + shape("M-15,-12C-2,-17 16,-16 23,-7C28,2 22,13 8,15C-4,17 -16,14 -15,-12Z", skin, { k: 6, sh: 0.28, hl: 0.2 }) + line("M14,-3L22,-1M13,4L20,5", dark(skin, 0.3), 2.2, 0.5), kid ? 0.84 : 1, ang + (side < 0 ? 0 : 0), false);
    return hand + shape(limb(p0, c, p2, aw * 0.7, aw * 0.6, 0.6, 0.96), skin, { k: 8 }) + shape(limb(p0, c, p2, aw * 1.08, aw * 0.88, 0, w.short ? 0.42 : 0.84), sleeve, { k: 12, over: w.pattern === "stripes" && !w.sleeve ? "" : "" }) ;
  };
  const inner = [];
  if (w.pattern) inner.push(PATTERN[w.pattern](w.patternColor ?? P.cream, t));
  if (w.kind === "overall") inner.push(flat(`M-34,${-t * 0.66}Q0,${-t * 0.6} 34,${-t * 0.66}L40,${-t * 0.36}H${m + 12}V30H${-m - 12}V${-t * 0.36}H-40Z`, w.bottom) + line(`M-34,${-t * 0.64}L-38,${-t}M34,${-t * 0.64}L38,${-t}`, w.bottom, 13) + line(`M-20,${-t * 0.44}V${-t * 0.28}Q0,${-t * 0.18} 20,${-t * 0.28}V${-t * 0.44}Z`, dark(w.bottom, 0.25), 3, 0.7) + flat(ell(-33, -t * 0.61, 5) + ell(33, -t * 0.61, 5), P.sun));
  if (w.kind === "cardigan") inner.push(flat(`M-20,${-t - 4}Q-26,${-t * 0.4} -22,20H22Q26,${-t * 0.4} 20,${-t - 4}Z`, w.inner ?? P.cream) + line(`M-21,${-t}Q-27,${-t * 0.4} -23,20M21,${-t}Q27,${-t * 0.4} 23,20`, dark(w.top, 0.22), 5) + [0.58, 0.36, 0.14].map((q) => flat(ell(33, -t * q, 4.5), w.button ?? P.sun)).join(""));
  if (w.kind !== "overall" && !dress) inner.push(line(`M${-m - 6},-9Q0,6 ${m + 6},-9`, dark(w.top, 0.22), 3, 0.6));
  if (dress) inner.push(line(`M${-s},${-t * 0.36}Q0,${-t * 0.26} ${s},${-t * 0.36}`, dark(w.top, 0.3), 4, 0.55));
  const collar = shape(`M-27,${-t - 5}Q0,${-t + 20} 27,${-t - 5}Q22,${-t - 12} 0,${-t - 10}Q-22,${-t - 12} -27,${-t - 5}Z`, w.collar ?? light(w.kind === "cardigan" ? w.inner ?? P.cream : w.top, 0.35), { k: 5 });
  const neck = shape(rr(-16, -t - 22, 32, 36, 14), dark(skin, 0.1), { k: 8 });
  const badge = o.badge ? line(`M-24,${-t + 4}L0,${-t * 0.52}L24,${-t + 4}`, o.badge, 5) + shape(rr(-15, -t * 0.54, 30, 38, 6), P.white, { k: 5 }) + flat(ell(0, -t * 0.54 + 13, 6), o.badge) + line(`M-7,${-t * 0.54 + 27}H7`, o.badge, 4) : "";
  const pants = w.bottom ?? P.navy, legW = kid ? 38 : 48;
  let legs = "";
  if (sit) {
    const l = (q) => shape(limb([q * 26, -4], [q * (kid ? 104 : 124), 2], [q * -14, 26], legW * 1.05, legW * 0.8), pants, { k: 12 });
    legs = at(0, hip, at(-26, 32, shoe(w.shoes ?? P.coral), 0.85, 8, true) + l(1) + l(-1) + at(30, 34, shoe(w.shoes ?? P.coral), 0.85, -4));
  } else {
    for (const q of [-1, 1]) legs += at(q * (kid ? 25 : 30), -8, shoe(w.shoes ?? P.coral), kid ? 0.84 : 1, 0, q < 0) + shape(limb([q * (kid ? 25 : 29), hip + 4], [q * (kid ? 25 : 31), -leg * 0.5], [q * (kid ? 25 : 29), kid ? -34 : -40], legW, legW * 0.78), pants, { k: 13, over: "" });
  }
  const headY = -t - (kid ? 66 : 76), tilt = o.tilt ?? 0, look = o.look ?? 0;
  const ear = (q) => shape(ell(q * 80 - look * 5, 8, 14, 17), skin, { k: 6 }) + line(`M${q * 80 - look * 5 - 4},4q${q * 7},4 0,10`, dark(skin, 0.4), 3, 0.5);
  const shown = o.hair !== "bob" && o.hair !== "long";
  const head = at(0, headY, (shown ? ear(-1) + ear(1) : "") + shape(HEAD, skin, { k: 15, sh: 0.34, hl: 0.35 }) + face({ ...o, hair: o.hairColor }) + `<g transform="translate(${f(look * 4)} 0)">${hair.front}</g>` + (o.hat ?? ""), H, tilt);
  const backHair = at(0, headY, hair.back, H, tilt);
  const layer = (a, side, front) => (Boolean(a[4]) === front ? arm(a, side) : "");
  return (o.noShadow ? "" : shadowOf(sit ? 118 : kid ? 78 : 96)) + at(0, 0, at(0, hip, backHair + layer(L, -1, false) + layer(R, 1, false)) + (sit ? "" : legs) + at(0, hip, neck + shape(top, w.top, { k: 18, over: inner.join("") }) + collar + badge) + (sit ? legs : "") + at(0, hip, head + (o.hold ?? "") + layer(L, -1, true) + layer(R, 1, true)));
}

export const svg = (w, h, inner, [x, y, vw, vh] = [0, 0, w, h], bg = "") => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${vw} ${vh}">${bg}${inner}</svg>`;
