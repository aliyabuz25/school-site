import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { svg } from "./kit.mjs";
import { figures, rooms } from "./scenes.mjs";

const out = new URL("../../public/images/", import.meta.url), sizes = new URL("../../src/lib/figures.json", import.meta.url);
sharp.concurrency(1);
async function draw(name) {
  if (rooms[name]) {
    const [w, h, make] = rooms[name];
    await sharp(Buffer.from(svg(w, h, make()))).webp({ quality: 84 }).toFile(fileURLToPath(new URL(`scenes/${name}.webp`, out)));
    return null;
  }
  const k = /^(p|flag)-/.test(name) ? 1 : 1.35, box = [-560, -860, 1120, 1020];
  const info = await sharp(Buffer.from(svg(Math.round(box[2] * k), Math.round(box[3] * k), figures[name](), box))).trim({ threshold: 4 }).webp({ quality: 86, alphaQuality: 92 }).toFile(fileURLToPath(new URL(`figures/${name}.webp`, out)));
  return [info.width, info.height];
}
if (process.argv[2] === "--one") {
  for (const n of process.argv.slice(3)) console.log(JSON.stringify([n, await draw(n)]));
} else {
  await mkdir(new URL("figures/", out), { recursive: true });
  await mkdir(new URL("scenes/", out), { recursive: true });
  const all = [...Object.keys(rooms), ...Object.keys(figures)], queue = process.argv.length > 2 ? process.argv.slice(2) : all, map = JSON.parse(await readFile(sizes, "utf8"));
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, async () => {
    for (let n; (n = queue.shift()); ) await new Promise((done) => {
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "--one", n], { stdio: ["ignore", "pipe", "inherit"] });
      p.stdout.on("data", (d) => { const [name, size] = JSON.parse(d); if (size) map[name] = size; });
      p.on("close", done);
    });
  }));
  await sharp(fileURLToPath(new URL("scenes/program.webp", out))).resize(1200, 630, { position: "bottom" }).jpeg({ quality: 86 }).toFile(fileURLToPath(new URL("og.jpg", out)));
  await writeFile(sizes, JSON.stringify(Object.fromEntries(Object.keys(figures).sort().map((n) => [n, map[n]]))));
}
