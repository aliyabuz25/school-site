import { P, person } from "./kit.mjs";
const who = (base) => (o = {}) => person({ ...base, ...o, wear: { ...base.wear, ...o.wear } });
export const cast = {
  aysel: who({ skin: P.s1, hair: "bun", hairColor: P.black, badge: P.sun, wear: { top: P.violet, bottom: P.navy, shoes: P.sun } }),
  lale: who({ skin: P.s4, hair: "long", hairColor: P.black, glasses: P.navy, wear: { kind: "cardigan", top: P.teal, inner: P.cream, bottom: P.navy, shoes: P.white } }),
  murad: who({ skin: P.s2, hair: "short", hairColor: P.black, glasses: P.brown, badge: P.coral, wear: { top: P.sky, pattern: "stripes", patternColor: "#d6ecfb", sleeve: P.sky, bottom: "#5c5470", shoes: P.coral } }),
  leyla: who({ skin: P.s1, hair: "long", hairColor: P.brown, wear: { kind: "dress", top: P.coral, pattern: "dots", patternColor: "#ffd9c4", bottom: "#fff1dc", shoes: P.navy, sleeve: P.coral } }),
  kamran: who({ skin: P.s3, hair: "curly", hairColor: P.black, wear: { kind: "cardigan", top: P.leaf, inner: P.cream, bottom: "#7a5a44", shoes: P.white } }),
  rauf: who({ skin: P.s2, hair: "short", hairColor: P.ash, beard: P.ash, badge: P.sun, wear: { top: P.navy, bottom: "#b98a5e", shoes: P.white } }),
  sevda: who({ skin: P.s4, hair: "bob", hairColor: P.ginger, badge: P.violet, wear: { top: P.sun, bottom: P.teal, shoes: P.coral } }),
  tural: who({ skin: P.s3, hair: "tuft", hairColor: P.black, wear: { top: P.rose, pattern: "heart", patternColor: P.cream, bottom: P.navy, shoes: P.sun } }),
  ali: who({ kid: true, skin: P.s2, hair: "tuft", hairColor: P.brown, wear: { kind: "overall", top: P.sun, bottom: P.blue, sleeve: P.sun, shoes: P.coral } }),
  mina: who({ kid: true, skin: P.s4, hair: "pigtails", hairColor: P.honey, wear: { kind: "dress", top: P.rose, pattern: "dots", patternColor: "#ffe3ec", bottom: P.white, shoes: P.violet } }),
  samir: who({ kid: true, skin: P.s3, hair: "curly", hairColor: P.black, wear: { top: P.mint, pattern: "star", patternColor: P.sun, bottom: P.teal, shoes: P.white } }),
  ela: who({ kid: true, skin: P.s1, hair: "puffs", hairColor: P.black, wear: { kind: "overall", top: P.cream, sleeve: P.cream, bottom: P.coral, shoes: P.sky } }),
  deniz: who({ kid: true, skin: P.s1, hair: "bob", hairColor: P.black, wear: { top: P.white, pattern: "stripes", patternColor: P.sky, sleeve: P.white, bottom: P.navy, shoes: P.sun } }),
};
