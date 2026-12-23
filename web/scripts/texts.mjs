import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const src = path.join(import.meta.dirname, "..", "src");
const files = (await readdir(src, { recursive: true })).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("panel") || f.startsWith("content"));
const code = (await Promise.all(files.filter((f) => /\.(tsx?|json)$/.test(f) && !f.includes("extra.ts")).map((f) => readFile(path.join(src, f), "utf8")))).join("\n").replaceAll('\\"', '"');
const ru = JSON.parse(await readFile(path.join(src, "i18n/ru.json"), "utf8"));
const used = Object.keys(ru).filter((k) => code.includes(k));
await writeFile(path.join(src, "i18n/used.json"), JSON.stringify(used, null, 1));
console.log(`${used.length} texts in use`);
