import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import subsetFont from "subset-font";

const ICONS = {
  Bold: ["arrow-left", "arrow-right", "caret-down", "caret-left", "caret-right", "check", "copy", "pause", "play", "x", "list", "plus", "arrow-up", "arrow-down"],
  Fill: ["backpack", "baby", "bell-ringing", "calendar-check", "chart-line-up", "chat-circle-dots", "chat-text", "clipboard-text",
    "clock", "device-mobile", "envelope-simple", "eye", "facebook-logo", "first-aid-kit", "fork-knife", "game-controller", "gift", "hand-heart", "hand-palm",
    "hand-waving", "heart", "heartbeat", "house", "image", "instagram-logo", "lock-key", "map-pin", "moon-stars", "newspaper", "paint-brush", "phone",
    "pill", "puzzle-piece", "quotes", "receipt", "share-network", "shield-check", "star", "sun-horizon", "target", "users-three", "waveform", "whatsapp-logo", "youtube-logo", "pencil-simple", "translate", "trash", "gear", "upload-simple", "download-simple", "sign-out", "magnifying-glass", "globe-hemisphere-east", "list-bullets", "cursor-click", "clock-counter-clockwise", "warning"],
};
const src = path.join(import.meta.dirname, "..", "node_modules", "@phosphor-icons", "web", "src");
const out = path.join(import.meta.dirname, "..", "src", "icons");
const table = {};
for (const [weight, names] of Object.entries(ICONS)) {
  const w = weight.toLowerCase();
  const css = await readFile(path.join(src, w, "style.css"), "utf8");
  for (const name of names) {
    const code = css.match(new RegExp(`\\.ph-${name}:before\\s*{\\s*content:\\s*"\\\\([0-9a-f]+)"`))?.[1];
    if (!code) throw new Error(`Phosphor has no ${w} icon "${name}"`);
    table[name] = { fill: w === "fill", char: String.fromCodePoint(parseInt(code, 16)) };
  }
  const font = await readFile(path.join(src, w, `Phosphor-${weight}.woff2`));
  const cut = await subsetFont(font, names.map((n) => table[n].char).join(""), { targetFormat: "woff2" });
  await writeFile(path.join(out, `${w}.woff2`), cut);
  console.log(`${w}: ${names.length} icons, ${(cut.length / 1024).toFixed(1)} KB`);
}
const rows = Object.entries(table).map(([n, { fill, char }]) => `  "${n}": [${fill}, "\\u${char.codePointAt(0).toString(16)}"],`);
await writeFile(path.join(out, "names.ts"), `// Written by scripts/icons.mjs. [filled, character]\nexport const ICONS = {\n${rows.join("\n")}\n} as const;\nexport type IconName = keyof typeof ICONS;\n`);
